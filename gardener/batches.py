"""Batch isolation: rotate signup recipe every N accounts.

Per amendment plan: each batch has its own method-fingerprint so a Twitch ban-wave
on one batch's signature doesn't cascade across the whole pool.

Method-recipe components (all randomized per batch):
  - signup time-of-day window
  - UA cluster (which subset of UA strings to draw from)
  - email pattern (catchall alias scheme)
  - display-name pattern
  - follow-curve (how many channels to follow during aging, on what schedule)
"""
from __future__ import annotations
import json
import uuid
import random
from datetime import datetime, timezone
from typing import Any
import sqlite3

UA_CLUSTERS = {
    "win_chrome_recent": [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    ],
    "mac_chrome_recent": [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    ],
    "win_firefox_recent": [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:129.0) Gecko/20100101 Firefox/129.0",
    ],
    "mac_safari_recent": [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    ],
}

NAMING_PATTERNS = [
    "adj_noun_3digit",   # CleverFox427
    "gamer_tag",          # xX_Sn1per_Xx
    "first_name_ish",     # mike_t82
    "lowercase_words",    # nightowlcoffee
]

EMAIL_PATTERNS = [
    "first.last",
    "firstlast",
    "first_last",
    "first.last.year",
]

# Time-of-day windows in UTC, hour pairs
TIME_WINDOWS = [
    (1, 5),      # late-night NA
    (8, 12),     # morning EU
    (13, 17),    # midday EU / morning NA
    (19, 23),    # evening NA
]


def make_recipe() -> dict[str, Any]:
    """Generate a random method-recipe for a new batch."""
    return {
        "ua_cluster": random.choice(list(UA_CLUSTERS.keys())),
        "naming_pattern": random.choice(NAMING_PATTERNS),
        "email_pattern": random.choice(EMAIL_PATTERNS),
        "time_window_utc": list(random.choice(TIME_WINDOWS)),
        "follow_curve": {
            "warm_follows_min": random.randint(2, 3),
            "warm_follows_max": random.randint(4, 6),
            "follow_interval_days_mean": random.uniform(2.0, 5.0),
        },
        "passive_lurk_minutes_per_day": random.randint(45, 90),
    }


def get_or_create_active_batch(conn: sqlite3.Connection, batch_size: int = 100) -> sqlite3.Row:
    """Return the current active batch. Create a new one if the active batch is full."""
    row = conn.execute(
        """
        SELECT * FROM vm_batches
        WHERE retired_at IS NULL AND account_count < ?
        ORDER BY created_at DESC
        LIMIT 1
        """,
        (batch_size,),
    ).fetchone()
    if row is not None:
        return row

    batch_id = str(uuid.uuid4())
    recipe = make_recipe()
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT INTO vm_batches (id, method_recipe, created_at, account_count)
        VALUES (?, ?, ?, 0)
        """,
        (batch_id, json.dumps(recipe), now),
    )
    return conn.execute("SELECT * FROM vm_batches WHERE id = ?", (batch_id,)).fetchone()


def increment_batch_count(conn: sqlite3.Connection, batch_id: str) -> None:
    conn.execute(
        "UPDATE vm_batches SET account_count = account_count + 1 WHERE id = ?",
        (batch_id,),
    )
