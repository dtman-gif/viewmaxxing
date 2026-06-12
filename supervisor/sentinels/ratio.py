"""Ratio sentinel — keep chatter:viewer in the organic band.

Real Twitch streams sit at ~5-10% chatters-to-viewers. We compute live ratio per
running job and record a 'ratio_breach' trace when outside the band:
  - Too HIGH (>30%) → in-engine RatioGuard throttles new chatter
  - Too LOW (<2%) → V1 has no speakers sub-pool to fix this; observatory only
                    until V2 ($5 SMS-PVA budget). Cap-1.3x multiplier mitigates.

Bands are env-tunable via VM_RATIO_LOW / VM_RATIO_HIGH. Lookback is 10 min.
"""
from __future__ import annotations
import json
import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from .base import Sentinel
from traces.crypto import encrypt

logger = logging.getLogger(__name__)


def _band() -> tuple[float, float]:
    return (
        float(os.environ.get("VM_RATIO_LOW", "0.02")),
        float(os.environ.get("VM_RATIO_HIGH", "0.30")),
    )


class RatioSentinel(Sentinel):
    name = "ratio"
    check_interval_seconds = 60.0
    WINDOW_SECONDS = 600  # 10-min chatter lookback

    async def check(self, supervisor: Any) -> None:
        conn = supervisor.conn
        lo, hi = _band()
        since = (datetime.now(timezone.utc) - timedelta(seconds=self.WINDOW_SECONDS)).isoformat()

        running = conn.execute(
            "SELECT id, target_stream FROM vm_jobs WHERE status = 'running'"
        ).fetchall()
        if not running:
            return

        for job in running:
            viewers = conn.execute(
                "SELECT COUNT(*) AS c FROM vm_sessions WHERE job_id = ? AND ended_at IS NULL",
                (job["id"],),
            ).fetchone()["c"]
            if viewers <= 0:
                continue
            chatters = conn.execute(
                """
                SELECT COUNT(DISTINCT s.account_id) AS c
                FROM vm_traces t
                JOIN vm_sessions s ON t.session_id = s.id
                WHERE s.job_id = ?
                  AND t.signal_type = 'irc_msg'
                  AND t.ts >= ?
                """,
                (job["id"], since),
            ).fetchone()["c"]
            ratio = chatters / viewers
            if ratio < lo or ratio > hi:
                self._record_breach(supervisor, job["id"], ratio, viewers, chatters, lo, hi)

    def _record_breach(self, supervisor: Any, job_id: str, ratio: float,
                       viewers: int, chatters: int, lo: float, hi: float) -> None:
        conn = supervisor.conn
        # Anchor to a session FK (schema requires non-null session_id/account_id)
        anchor = conn.execute(
            "SELECT id, account_id FROM vm_sessions WHERE job_id = ? "
            "ORDER BY started_at DESC LIMIT 1",
            (job_id,),
        ).fetchone()
        direction = "high" if ratio > hi else "low"
        if not anchor:
            logger.warning("[ratio] job %s breach %s ratio=%.3f v=%d c=%d (no session anchor)",
                           job_id[:8], direction, ratio, viewers, chatters)
            return
        payload = json.dumps({
            "job_id": job_id, "ratio": ratio, "direction": direction,
            "viewers": viewers, "chatters": chatters, "low": lo, "high": hi,
        }).encode("utf-8")
        try:
            blob = encrypt(payload, supervisor.key)
        except Exception as e:
            logger.warning("[ratio] encrypt failed: %s", e)
            return
        conn.execute(
            """
            INSERT INTO vm_traces (id, session_id, account_id, signal_type, signal_data, ts)
            VALUES (?, ?, ?, 'ratio_breach', ?, ?)
            """,
            (
                str(uuid.uuid4()),
                anchor["id"],
                anchor["account_id"],
                blob,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        logger.info("[ratio] job %s %s ratio=%.3f v=%d c=%d -> trace recorded",
                    job_id[:8], direction, ratio, viewers, chatters)
