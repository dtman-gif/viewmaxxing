"""Warm-pool dispatcher — picks accounts × egresses for new viewers.

Per amendment #1: each egress IP gets accounts from MULTIPLE age buckets
(mixed-age 'household'). Per amendment #10: ~30-40% of viewers are 'returning'
(account.favorite_streamers includes the target streamer).

Amendment #11 V1: caps target_multiplier at 1.3× of real_viewer_baseline.
"""
from __future__ import annotations
import logging
import random
import sqlite3
from datetime import datetime, timezone, timedelta

logger = logging.getLogger(__name__)

AGE_BUCKETS = ["0-30", "30-90", "90-180", "180-365", "365+"]


def update_age_buckets(conn: sqlite3.Connection) -> None:
    """Refresh the age_bucket column for all accounts based on created_at.
    Buckets are by days since creation:
      0-30:    created_at within last 30 days
      30-90:   created 30-90 days ago
      90-180:  created 90-180 days ago
      180-365: created 180-365 days ago
      365+:    created over a year ago
    Called on supervisor start + nightly.
    """
    now = datetime.now(timezone.utc)
    cut_30 = (now - timedelta(days=30)).isoformat()
    cut_90 = (now - timedelta(days=90)).isoformat()
    cut_180 = (now - timedelta(days=180)).isoformat()
    cut_365 = (now - timedelta(days=365)).isoformat()

    # Order matters — most-aged first, so younger accounts get rebucketed correctly
    conn.execute("UPDATE vm_accounts SET age_bucket = '365+'    WHERE created_at <  ?", (cut_365,))
    conn.execute("UPDATE vm_accounts SET age_bucket = '180-365' WHERE created_at >= ? AND created_at < ?", (cut_365, cut_180))
    conn.execute("UPDATE vm_accounts SET age_bucket = '90-180'  WHERE created_at >= ? AND created_at < ?", (cut_180, cut_90))
    conn.execute("UPDATE vm_accounts SET age_bucket = '30-90'   WHERE created_at >= ? AND created_at < ?", (cut_90, cut_30))
    conn.execute("UPDATE vm_accounts SET age_bucket = '0-30'    WHERE created_at >= ?", (cut_30,))


def pick_accounts_for_job(
    conn: sqlite3.Connection,
    target_count: int,
    streamer_login: str,
) -> list[sqlite3.Row]:
    """Pick `target_count` accounts mixed across age buckets.
    ~35% of slots filled by 'returning' (favorite_streamers includes streamer_login).
    Remainder filled by random WARM/ACTIVE accounts across all buckets.
    """
    n_returning = max(1, int(round(target_count * 0.35)))
    n_random = target_count - n_returning

    returning = conn.execute(
        """
        SELECT * FROM vm_accounts
        WHERE status IN ('warm','active')
          AND favorite_streamers LIKE ?
        ORDER BY RANDOM() LIMIT ?
        """,
        (f'%"{streamer_login}"%', n_returning),
    ).fetchall()

    # If we got fewer returning than asked, ramp up random fill
    n_random += n_returning - len(returning)
    used_ids = {r["id"] for r in returning}

    random_fill: list[sqlite3.Row] = []
    # Try to draw evenly from each age bucket
    per_bucket = max(1, n_random // len(AGE_BUCKETS))
    for bucket in AGE_BUCKETS:
        rows = conn.execute(
            """
            SELECT * FROM vm_accounts
            WHERE status IN ('warm','active')
              AND age_bucket = ?
              AND id NOT IN ({})
            ORDER BY RANDOM() LIMIT ?
            """.format(",".join("?" * len(used_ids)) if used_ids else "''"),
            (bucket, *used_ids, per_bucket) if used_ids else (bucket, per_bucket),
        ).fetchall()
        for r in rows:
            random_fill.append(r)
            used_ids.add(r["id"])
        if len(random_fill) >= n_random:
            break

    # Shortfall: take whatever else is available
    if len(random_fill) < n_random:
        rows = conn.execute(
            """
            SELECT * FROM vm_accounts
            WHERE status IN ('warm','active')
              AND id NOT IN ({})
            ORDER BY RANDOM() LIMIT ?
            """.format(",".join("?" * len(used_ids)) if used_ids else "''"),
            (*used_ids, n_random - len(random_fill)) if used_ids else (n_random - len(random_fill),),
        ).fetchall()
        random_fill.extend(rows)

    selected = list(returning) + random_fill[:n_random]
    random.shuffle(selected)
    return selected
