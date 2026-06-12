"""IP-cluster sentinel — detect when Twitch has grouped multiple of our viewers
behind one egress IP.

Heuristic: if N+ accounts that share an egress get banned within a short window,
treat that as confirmation the egress IP is flagged. Posts an `ip_cluster_flag`
intervention which the slow-react engine pauses the egress in (interventions.py).

Tunables:
  VM_IP_CLUSTER_THRESHOLD (default 3)
  VM_IP_CLUSTER_WINDOW_MIN (default 30)
"""
from __future__ import annotations
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from .base import Sentinel

logger = logging.getLogger(__name__)


def _threshold() -> int:
    return int(os.environ.get("VM_IP_CLUSTER_THRESHOLD", "3"))


def _window_minutes() -> int:
    return int(os.environ.get("VM_IP_CLUSTER_WINDOW_MIN", "30"))


class IPClusterSentinel(Sentinel):
    name = "ip_cluster"
    check_interval_seconds = 300.0  # 5 min

    async def check(self, supervisor: Any) -> None:
        conn = supervisor.conn
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=_window_minutes())).isoformat()
        threshold = _threshold()

        # Group recent retirements by the egress used in their last session.
        # Correlated subquery picks each retired account's most-recent session.
        rows = conn.execute(
            """
            SELECT s.egress_id AS egress_id, COUNT(DISTINCT r.account_id) AS c
            FROM vm_retired r
            JOIN vm_sessions s ON s.account_id = r.account_id
            WHERE r.retired_at >= ?
              AND s.id = (
                SELECT id FROM vm_sessions
                WHERE account_id = r.account_id
                ORDER BY started_at DESC LIMIT 1
              )
            GROUP BY s.egress_id
            HAVING c >= ?
            """,
            (cutoff, threshold),
        ).fetchall()

        for r in rows:
            egress_id = r["egress_id"]
            cur = conn.execute(
                "SELECT status FROM vm_egress_pools WHERE id = ?", (egress_id,)
            ).fetchone()
            if not cur or cur["status"] != "available":
                continue  # already paused/retired — don't re-queue
            try:
                supervisor.intervention_queue.put_nowait({
                    "kind": "ip_cluster_flag",
                    "egress_id": egress_id,
                    "cluster_size": r["c"],
                    "detected_at": datetime.now(timezone.utc).isoformat(),
                })
            except Exception as e:
                logger.warning("[ip_cluster] queue put failed: %s", e)
                continue
            logger.info("[ip_cluster] egress %s flagged (size=%d) -> intervention queued",
                        egress_id[:8], r["c"])
