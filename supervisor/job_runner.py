"""Job runner — converts queued vm_jobs into orchestrated viewer launches.

Pipeline per job:
  1. Cap target_count by amendment #11 (1.3x baseline)
  2. Pick accounts via dispatcher (age-bucket diversity + ~35% returning fans)
  3. Generate ramp plan (pre-arrivals + Poisson burst + tail; jittered start)
  4. Spawn one task per arrival; each task picks an egress (LRU) and runs ViewerSession
  5. Persist vm_sessions row at start; update on end
  6. When all viewer tasks finish: mark vm_jobs row 'completed'

Failure modes (don't crash the supervisor):
  - Insufficient warm accounts (< target/2) → status='aborted'
  - No egress available → record vm_sessions with end_reason='abort:no_egress'
  - Per-viewer crashes → captured in vm_sessions.end_reason

Concurrency:
  - Each viewer task opens its OWN sqlite connection (sqlite3 is not threadsafe-
    by-default and per-task autocommit + WAL is the cleanest pattern).
  - JobRunner.run() polls vm_jobs every POLL_SECONDS for newly queued jobs.
"""
from __future__ import annotations
import asyncio
import json
import logging
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from db.connection import get_conn
from traces.crypto import decrypt_str
from engine.ramp import generate_ramp, cap_target_to_multiplier
from engine.fingerprint.generator import make_fingerprint
from engine.viewer import ViewerSession, AccountHandle, EgressHandle
from engine.behaviors import (
    HLSKeepAlive,
    IRCPresence,
    WatchDurationFromSurvivalCurve,
    QualityTierDistribution,
    BehaviorTraceLogger,
)
from pool.dispatcher import update_age_buckets, pick_accounts_for_job
from egress.manager import pick_least_recently_used

logger = logging.getLogger(__name__)

POLL_SECONDS = 5.0
DEFAULT_MAX_MULTIPLIER = 1.3


class JobRunner:
    def __init__(self, supervisor: Any) -> None:
        self.supervisor = supervisor
        self._running: dict[str, asyncio.Task] = {}

    async def run(self) -> None:
        update_age_buckets(self.supervisor.conn)
        while True:
            try:
                await self._poll()
            except Exception as e:
                logger.warning("[job_runner] poll error: %s", e)
            await asyncio.sleep(POLL_SECONDS)

    async def _poll(self) -> None:
        conn = self.supervisor.conn
        queued = conn.execute(
            "SELECT id FROM vm_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 5"
        ).fetchall()
        for r in queued:
            jid = r["id"]
            if jid in self._running:
                continue
            self._running[jid] = asyncio.create_task(self._run_job(jid))

    async def _run_job(self, job_id: str) -> None:
        try:
            await self._run_job_inner(job_id)
        except Exception as e:
            logger.exception("[job_runner] job %s crashed: %s", job_id[:8], e)
            self._abort(job_id, f"runner_error:{type(e).__name__}")
        finally:
            self._running.pop(job_id, None)

    async def _run_job_inner(self, job_id: str) -> None:
        conn = self.supervisor.conn
        job = conn.execute("SELECT * FROM vm_jobs WHERE id = ?", (job_id,)).fetchone()
        if not job or job["status"] != "queued":
            return

        baseline = int(job["real_viewer_baseline"])
        target_raw = int(round(baseline * float(job["target_multiplier"])))
        target = cap_target_to_multiplier(baseline, target_raw, max_multiplier=DEFAULT_MAX_MULTIPLIER)

        streamer = self._extract_streamer_login(job["target_stream"])
        accounts = pick_accounts_for_job(conn, target, streamer)
        if len(accounts) < max(1, target // 2):
            self._abort(job_id, f"insufficient_accounts:{len(accounts)}<{target}")
            return

        ramp = generate_ramp(target_viewers=len(accounts))
        logger.info(
            "[job_runner] job %s starting: %s (baseline=%d target=%d picked=%d streamer=%s)",
            job_id[:8], ramp.summary(), baseline, target, len(accounts), streamer,
        )

        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE vm_jobs SET status='running', started_at=?, ramp_profile=? WHERE id=?",
            (
                now,
                json.dumps({
                    "summary": ramp.summary(),
                    "n_arrivals": len(ramp.arrivals),
                    "start_offset_seconds": ramp.start_offset_seconds,
                }),
                job_id,
            ),
        )

        t0 = time.monotonic()
        viewer_tasks: list[asyncio.Task] = []
        for arrival_seconds, idx in ramp.arrivals:
            if idx >= len(accounts):
                continue
            account_row = accounts[idx]
            viewer_tasks.append(
                asyncio.create_task(
                    self._launch_viewer_at(t0, arrival_seconds, account_row, dict(job), streamer)
                )
            )

        if not viewer_tasks:
            self._abort(job_id, "no_arrivals_scheduled")
            return

        await asyncio.gather(*viewer_tasks, return_exceptions=True)

        conn.execute(
            "UPDATE vm_jobs SET status='completed', ended_at=? WHERE id=?",
            (datetime.now(timezone.utc).isoformat(), job_id),
        )
        logger.info("[job_runner] job %s completed (%d viewers)", job_id[:8], len(viewer_tasks))

    async def _launch_viewer_at(
        self,
        t0: float,
        arrival_s: float,
        account_row: sqlite3.Row,
        job: dict,
        streamer: str,
    ) -> None:
        # Negative arrivals (pre-live notifications) clamp to 0 for V1 — OBS auto-detect
        # at the streaming side fires the job at the moment OBS goes live, so we can't
        # actually arrive before that. Pre-arrivals are a V1.x feature once the signal
        # fires from a prediction (e.g. schedule + nightly notification model).
        delay = max(0.0, arrival_s - (time.monotonic() - t0))
        if delay > 0:
            await asyncio.sleep(delay)

        conn = get_conn()
        try:
            await self._launch_one(conn, account_row, job, streamer)
        finally:
            conn.close()

    async def _launch_one(
        self,
        conn: sqlite3.Connection,
        account_row: sqlite3.Row,
        job: dict,
        streamer: str,
    ) -> None:
        egress_row = pick_least_recently_used(conn)
        if not egress_row:
            self._record_aborted_session(conn, job["id"], account_row["id"], "no_egress")
            return

        oauth = None
        if account_row["oauth_token_enc"]:
            try:
                oauth = decrypt_str(account_row["oauth_token_enc"], self.supervisor.key)
            except Exception as e:
                logger.debug("[job_runner] oauth decrypt failed for %s: %s",
                             account_row["twitch_login"], e)

        batch = conn.execute(
            "SELECT method_recipe FROM vm_batches WHERE id = ?", (account_row["batch_id"],)
        ).fetchone()
        try:
            recipe = json.loads(batch["method_recipe"]) if batch else {}
        except Exception:
            recipe = {}
        ua_cluster = recipe.get("ua_cluster", "windows_chrome")
        fp = make_fingerprint(account_row["fingerprint_seed"], ua_cluster)

        egress = EgressHandle(
            id=egress_row["id"],
            kind=egress_row["kind"],
            proxy_url=None,  # V1 uses host-level egress (mobile hotspot / VPN at OS level)
        )
        account = AccountHandle(
            id=account_row["id"],
            twitch_login=account_row["twitch_login"],
            fingerprint_seed=account_row["fingerprint_seed"],
            oauth_token=oauth,
            favorite_streamers=json.loads(account_row["favorite_streamers"] or "[]"),
        )

        behaviors = [
            QualityTierDistribution(),
            HLSKeepAlive(),
            WatchDurationFromSurvivalCurve(),
            BehaviorTraceLogger(conn, self.supervisor.key),
        ]
        if oauth:
            behaviors.insert(2, IRCPresence(channel=streamer))

        viewer = ViewerSession(
            account=account,
            egress=egress,
            fingerprint=fp,
            channel=streamer,
            behaviors=behaviors,
            job_id=job["id"],
        )

        session_id = str(uuid.uuid4())
        started_at = datetime.now(timezone.utc).isoformat()
        conn.execute(
            """
            INSERT INTO vm_sessions (id, job_id, account_id, egress_id, started_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (session_id, job["id"], account.id, egress.id, started_at),
        )

        end_reason = "error"
        try:
            end_reason = await viewer.run()
        except Exception as e:
            logger.warning("[job_runner] viewer %s crashed: %s", account.twitch_login, e)
            end_reason = f"error:{type(e).__name__}"
        finally:
            ended_at = datetime.now(timezone.utc).isoformat()
            conn.execute(
                "UPDATE vm_sessions SET ended_at = ?, end_reason = ? WHERE id = ?",
                (ended_at, end_reason, session_id),
            )
            conn.execute(
                "UPDATE vm_accounts SET last_used_at = ?, "
                "total_sessions = total_sessions + 1 WHERE id = ?",
                (ended_at, account.id),
            )

    def _record_aborted_session(
        self,
        conn: sqlite3.Connection,
        job_id: str,
        account_id: str,
        reason: str,
    ) -> None:
        eg = conn.execute("SELECT id FROM vm_egress_pools LIMIT 1").fetchone()
        if not eg:
            logger.warning("[job_runner] cannot record aborted session: no egress rows exist")
            return
        sid = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        conn.execute(
            """
            INSERT INTO vm_sessions (id, job_id, account_id, egress_id, started_at, ended_at, end_reason)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (sid, job_id, account_id, eg["id"], now, now, f"abort:{reason}"),
        )

    def _abort(self, job_id: str, reason: str) -> None:
        now = datetime.now(timezone.utc).isoformat()
        self.supervisor.conn.execute(
            "UPDATE vm_jobs SET status='aborted', ended_at=? WHERE id=?",
            (now, job_id),
        )
        logger.warning("[job_runner] job %s aborted: %s", job_id[:8], reason)

    @staticmethod
    def _extract_streamer_login(target_stream: str) -> str:
        # api/jobs.py normalizes to https://www.twitch.tv/<login>
        return target_stream.rstrip("/").rsplit("/", 1)[-1].lower()
