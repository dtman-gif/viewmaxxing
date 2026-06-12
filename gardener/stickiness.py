"""Account stickiness — favorite-streamers assignment per amendment #10.

Each account is assigned 3-5 'favorite streamers' at warm-time. When you go live,
the supervisor preferentially pulls accounts whose favorites include your channel,
so consecutive streams have ~30-40% returning accounts (matches Twitch's audience-
retention metric).

V1: simple random assignment from a curated pool of plausible streamers. Phase 3.
"""
from __future__ import annotations
import json
import random
import sqlite3
from typing import Iterable

# Curated list of plausibly-followed streamers across categories — keeps the warm pool
# from looking like everyone follows the exact same accounts (which would itself be a flag).
DEFAULT_STREAMER_POOL: list[str] = [
    # Variety / IRL
    "shroud", "summit1g", "ninja", "pokimane", "valkyrae", "sykkuno",
    # Fortnite
    "clix", "bugha", "mongraal", "savage", "ronaldo", "sypherpk",
    # Valorant
    "tarik", "tenz", "shahzam", "kyedae", "yay", "zekken",
    # League / DOTA
    "tyler1", "imaqtpie", "yassuo", "bjergsen",
    # CSGO / FPS
    "stewie2k", "scump", "huskerrs", "nadeshot",
    # Music / chill
    "lofigirl", "djsoda",
    # Just Chatting heavy hitters
    "xqc", "asmongold", "kai_cenat", "amouranth", "hasanabi",
]


def assign_favorites(
    conn: sqlite3.Connection,
    account_id: str,
    pool: Iterable[str] = DEFAULT_STREAMER_POOL,
    min_favs: int = 3,
    max_favs: int = 5,
    diggy_login: str | None = None,
) -> list[str]:
    """Pick min..max streamers from the pool, store as JSON on the account.

    If `diggy_login` is provided, ~30-40% of accounts get Diggy added to their favorites
    so future streams of his see the audience-retention signal we want.
    """
    pool_list = list(pool)
    n = random.randint(min_favs, max_favs)
    favs = random.sample(pool_list, k=min(n, len(pool_list)))

    if diggy_login and random.random() < 0.35:
        if diggy_login not in favs:
            favs[random.randrange(len(favs))] = diggy_login

    conn.execute(
        "UPDATE vm_accounts SET favorite_streamers = ? WHERE id = ?",
        (json.dumps(favs), account_id),
    )
    return favs


def fetch_returning_for_streamer(
    conn: sqlite3.Connection, streamer_login: str, status: str = "warm"
) -> list[sqlite3.Row]:
    """Return WARM/ACTIVE accounts whose favorites include this streamer.

    The dispatcher uses this to prefer 'returning' accounts when a job starts —
    ~30-40% of session slots get filled from this pool first.
    """
    rows = conn.execute(
        "SELECT * FROM vm_accounts WHERE status = ? AND favorite_streamers LIKE ?",
        (status, f'%"{streamer_login}"%'),
    ).fetchall()
    return rows
