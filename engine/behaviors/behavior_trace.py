"""Behavior-trace logger — fuels (d) adversarial-learning loop in V1.2.

Every meaningful action a viewer takes is recorded to vm_traces (encrypted at rest
per amendment #9). When an account is later retired/banned, its trace becomes a
training signal for which fingerprint patterns correlate with bans.

V1: just write the events. V1.2: feedback loop reads them and adjusts future viewer
behavior to avoid signals that correlated with retirement.
"""
from __future__ import annotations
import json
import logging
import sqlite3
import uuid
from datetime import datetime, timezone

from .base import Behavior
from traces.crypto import encrypt_str

logger = logging.getLogger(__name__)


class BehaviorTraceLogger(Behavior):
    name = "behavior_trace"

    def __init__(self, conn: sqlite3.Connection, key: bytes) -> None:
        self.conn = conn
        self.key = key

    def log(self, viewer, signal_type: str, data: dict) -> None:
        try:
            now = datetime.now(timezone.utc).isoformat()
            blob = encrypt_str(json.dumps(data), self.key)
            self.conn.execute(
                """
                INSERT INTO vm_traces (id, session_id, account_id, signal_type, signal_data, ts)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    viewer.session_id,
                    viewer.account.id,
                    signal_type,
                    blob,
                    now,
                ),
            )
        except Exception as e:
            logger.warning("[trace] failed to write %s: %s", signal_type, e)

    async def setup(self, ctx, page, viewer) -> None:
        self.log(viewer, "session_start", {
            "channel": viewer.channel,
            "fingerprint_seed": viewer.account.fingerprint_seed,
        })

    async def teardown(self, ctx, page, viewer, end_reason: str) -> None:
        self.log(viewer, "session_end", {
            "end_reason": end_reason,
            "duration_target_min": getattr(viewer, "target_duration_minutes", None),
        })
