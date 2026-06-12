"""Intervention engine — slow-react, jittered, decoy-laden (amendment #7).

Per CLAUDE.md hard rule: "Never react to a ban faster than Uniform(4hr, 48hr)."

Why this matters: Twitch's adversarial-detection shadow-burns select accounts
to fingerprint your reaction algorithm. If your supervisor retires a batch within
30 min of 2 bans, that fast/consistent reaction IS your fingerprint. By delaying
randomly + retiring only some accounts + adding decoy retirements from unrelated
batches, your reaction looks human-operated and inconsistent.

When a sentinel posts an intervention to the queue, this module:
  1. Rolls a Uniform(SUPERVISOR_REACT_DELAY_MIN_HOURS, SUPERVISOR_REACT_DELAY_MAX_HOURS) delay
  2. Schedules the intervention to run after that delay
  3. When it runs: retires N(retire_fraction_mean, retire_fraction_std) of the
     affected batch + (1..decoy_max) random accounts from other batches as decoys
  4. Marks the affected batch's lifespan_signal so the dispatcher uses it at half
     throughput for ~7 days before fully retiring
"""
from __future__ import annotations
import asyncio
import json
import logging
import os
import random
import sqlite3
from datetime import datetime, timezone
from typing import Any
import uuid

logger = logging.getLogger(__name__)


def react_delay_seconds() -> float:
    lo = float(os.environ.get("SUPERVISOR_REACT_DELAY_MIN_HOURS", "4")) * 3600
    hi = float(os.environ.get("SUPERVISOR_REACT_DELAY_MAX_HOURS", "48")) * 3600
    return random.uniform(lo, hi)


def retire_fraction() -> float:
    mean = float(os.environ.get("SUPERVISOR_RETIRE_FRACTION_MEAN", "0.4"))
    std = float(os.environ.get("SUPERVISOR_RETIRE_FRACTION_STD", "0.15"))
    return max(0.05, min(1.0, random.gauss(mean, std)))


def decoy_count() -> int:
    rng = os.environ.get("SUPERVISOR_DECOY_RANGE", "1,4").split(",")
    return random.randint(int(rng[0]), int(rng[1]))


async def schedule_intervention(supervisor: Any, intervention: dict) -> None:
    """Take an intervention from the queue, sleep the slow-react delay, then apply."""
    delay = react_delay_seconds()
    logger.info(
        "[intervention] kind=%s delaying %.1fhr (slow-react amendment #7)",
        intervention["kind"], delay / 3600,
    )
    await asyncio.sleep(delay)
    await apply_intervention(supervisor, intervention)


async def apply_intervention(supervisor: Any, intervention: dict) -> None:
    if intervention["kind"] == "hard_ban":
        await _react_to_hard_ban(supervisor, intervention["account_id"])
    elif intervention["kind"] == "ip_cluster_flag":
        await _react_to_ip_cluster(supervisor, intervention["egress_id"])
    else:
        logger.warning("[intervention] unknown kind: %s", intervention["kind"])


async def _react_to_hard_ban(supervisor: Any, account_id: str) -> None:
    conn: sqlite3.Connection = supervisor.conn
    row = conn.execute("SELECT batch_id FROM vm_accounts WHERE id = ?", (account_id,)).fetchone()
    if not row:
        return
    batch_id = row["batch_id"]

    # Fraction of the affected batch to retire (NOT all)
    frac = retire_fraction()
    cohort = conn.execute(
        "SELECT id FROM vm_accounts WHERE batch_id = ? AND status IN ('warm','active')",
        (batch_id,),
    ).fetchall()
    n_retire = max(1, int(round(len(cohort) * frac)))
    targets = random.sample(cohort, k=min(n_retire, len(cohort)))

    # Plus decoy retirements from OTHER batches
    n_decoys = decoy_count()
    decoys = conn.execute(
        """
        SELECT id, batch_id FROM vm_accounts
        WHERE batch_id != ? AND status IN ('warm','active')
        ORDER BY RANDOM() LIMIT ?
        """,
        (batch_id, n_decoys),
    ).fetchall()

    now = datetime.now(timezone.utc).isoformat()
    for t in list(targets) + list(decoys):
        conn.execute("UPDATE vm_accounts SET status = 'retired' WHERE id = ?", (t["id"],))
        conn.execute(
            """
            INSERT INTO vm_retired (id, account_id, ban_signature, batch_id, retired_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                t["id"],
                json.dumps({"trigger_account": account_id, "is_decoy": t in decoys}),
                t["batch_id"] if "batch_id" in t.keys() else batch_id,
                now,
            ),
        )

    # Mark batch as half-throughput for 7 days; fully retire after that
    conn.execute(
        "UPDATE vm_batches SET lifespan_signal = ? WHERE id = ?",
        (frac, batch_id),
    )
    logger.info(
        "[intervention] hard_ban react: retired %d from batch %s + %d decoys from elsewhere",
        len(targets), batch_id[:8], len(decoys),
    )


async def _react_to_ip_cluster(supervisor: Any, egress_id: str) -> None:
    conn = supervisor.conn
    conn.execute(
        "UPDATE vm_egress_pools SET status = 'paused' WHERE id = ?",
        (egress_id,),
    )
    logger.info("[intervention] paused egress %s", egress_id[:8])
