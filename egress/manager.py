"""Egress pool manager.

V1 free-tier egress mix:
  - mobile_hotspot: phone tethered to streaming PC (one IP, real carrier-residential)
  - vpn: cycled free trials (Mullvad burner, ProtonVPN free, PIA trial) — flagged-AS
  - home: ONLY for streams broadcast from elsewhere (NEVER for own broadcasts)

V2 unlock: paid_resi (residential proxy provider), tailscale_friend (paid friends'
home connections), new mobile carrier prepaid SIM.

Each egress is rotated: mobile via airplane-mode toggle, VPN via re-connecting to
a different exit. Rotation cadence is per-egress and not synchronized — avoids
correlated rotation patterns.
"""
from __future__ import annotations
import logging
import random
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Optional

logger = logging.getLogger(__name__)


def list_active(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT * FROM vm_egress_pools WHERE status = 'available' ORDER BY last_rotated_at"
    ).fetchall()


def pick_least_recently_used(conn: sqlite3.Connection) -> Optional[sqlite3.Row]:
    rows = list_active(conn)
    if not rows:
        return None
    # Lightly biased toward LRU — adds randomness so use pattern isn't deterministic
    weights = [1.0 / (i + 1) for i in range(len(rows))]
    return random.choices(rows, weights=weights, k=1)[0]


def register(conn: sqlite3.Connection, kind: str, label: str, notes: str = "") -> str:
    egress_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO vm_egress_pools (id, kind, label, status, notes)
        VALUES (?, ?, ?, 'available', ?)
        """,
        (egress_id, kind, label, notes),
    )
    return egress_id


def mark_rotated(conn: sqlite3.Connection, egress_id: str, new_ip: str) -> None:
    conn.execute(
        """
        UPDATE vm_egress_pools
        SET current_ip = ?, last_rotated_at = ?
        WHERE id = ?
        """,
        (new_ip, datetime.now(timezone.utc).isoformat(), egress_id),
    )
