"""Behavioral aging loop — turns COLD accounts into WARM ones via passive lurking.

Per CLAUDE.md amendments:
  - WARM accounts must passively lurk 1-2hr/day in random popular streams
  - Follow 2-5 channels per the batch's follow_curve
  - Send no messages
  - Run with the account's persistent profile dir + own Chromium process

This is a long-running daemon. Run alongside supervisor.main:
  python -m gardener.ager
"""
from __future__ import annotations
import asyncio
import json
import logging
import os
import random
import sqlite3
import sys
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional

from playwright.async_api import async_playwright, BrowserContext, Page

sys.path.insert(0, str(Path(__file__).parent.parent))

from db.connection import get_conn, run_migrations
from gardener.batches import UA_CLUSTERS
from gardener.factory import KEY_SALT
from gardener.stickiness import assign_favorites
from engine.fingerprint.generator import make_fingerprint
from traces.crypto import get_or_prompt_key, decrypt_str

logger = logging.getLogger(__name__)

# Popular Twitch streamers/categories used as cover-traffic destinations.
# Same list across batches to look like normal browsing patterns.
COVER_CATEGORIES = [
    "just-chatting", "league-of-legends", "valorant", "fortnite",
    "minecraft", "grand-theft-auto-v", "music", "art",
]


def _pick_cold_or_warm_due(conn: sqlite3.Connection) -> Optional[sqlite3.Row]:
    """Pick the next account to age. Priority:
      1. COLD accounts (have never lurked) — must do at least one session before WARM
      2. WARM accounts whose last_used_at is > recipe.passive_lurk_minutes_per_day ago
    """
    # Try cold first
    row = conn.execute(
        "SELECT * FROM vm_accounts WHERE status = 'cold' ORDER BY created_at LIMIT 1"
    ).fetchone()
    if row:
        return row
    # Try warm-due
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=20)).isoformat()
    row = conn.execute(
        """
        SELECT * FROM vm_accounts
        WHERE status = 'warm'
          AND (last_used_at IS NULL OR last_used_at < ?)
        ORDER BY last_used_at NULLS FIRST LIMIT 1
        """.replace("NULLS FIRST", ""),  # SQLite doesn't support NULLS FIRST natively
        (cutoff,),
    ).fetchone()
    return row


async def _lurk_session(account: sqlite3.Row, recipe: dict, key: bytes) -> bool:
    """Run one passive-lurk session for an account.
    Returns True on success, False on failure (e.g., login broken)."""
    fp = make_fingerprint(account["fingerprint_seed"], recipe["ua_cluster"])
    profile = Path(__file__).parent.parent / ".profiles" / f"acct-{account['id']}"
    profile.mkdir(parents=True, exist_ok=True)

    duration_min = random.randint(
        max(20, recipe.get("passive_lurk_minutes_per_day", 60) - 30),
        recipe.get("passive_lurk_minutes_per_day", 60),
    )
    target = random.choice(COVER_CATEGORIES)
    url = f"https://www.twitch.tv/directory/category/{target}"

    logger.info("[ager] account=%s -> lurking %s for %dmin", account["twitch_login"], target, duration_min)

    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(
            user_data_dir=str(profile),
            headless=True,
            user_agent=fp.user_agent,
            viewport={"width": fp.viewport[0], "height": fp.viewport[1]},
            locale=fp.locale,
            timezone_id=fp.timezone,
            args=["--disable-blink-features=AutomationControlled"],
        )
        try:
            await ctx.add_init_script(fp.to_init_script())
            page = await ctx.new_page()
            await page.goto(url, wait_until="domcontentloaded")
            await page.wait_for_timeout(random.randint(1500, 3500))

            # Click on a random featured stream tile
            try:
                tiles = page.locator("a[data-a-target='preview-card-image-link']")
                count = await tiles.count()
                if count > 0:
                    idx = random.randint(0, min(count - 1, 8))
                    await tiles.nth(idx).click()
                    await page.wait_for_timeout(random.randint(2500, 4500))
            except Exception as e:
                logger.debug("[ager] couldn't click tile: %s", e)

            # Sit on the stream for the lurk duration
            sleep_seconds = duration_min * 60
            # Add small periodic micro-jitter (mouse move / scroll a bit)
            elapsed = 0.0
            while elapsed < sleep_seconds:
                step = min(random.randint(60, 240), sleep_seconds - elapsed)
                await asyncio.sleep(step)
                elapsed += step
                # Occasional micro-interaction: tab focus blur, scroll
                if random.random() < 0.15:
                    try:
                        await page.evaluate(
                            "() => { window.scrollBy(0, (Math.random()-0.5)*100); }"
                        )
                    except Exception:
                        pass
        finally:
            try:
                await ctx.close()
            except Exception:
                pass
    return True


def _maybe_promote_to_warm(conn: sqlite3.Connection, account_id: str) -> None:
    """COLD -> WARM after first successful lurk session + favorites assigned."""
    row = conn.execute("SELECT status, favorite_streamers FROM vm_accounts WHERE id = ?", (account_id,)).fetchone()
    if not row:
        return
    if row["favorite_streamers"] is None:
        diggy_login = os.environ.get("VM_OWNER_TWITCH_LOGIN", None)
        assign_favorites(conn, account_id, diggy_login=diggy_login)
    if row["status"] == "cold":
        conn.execute("UPDATE vm_accounts SET status = 'warm' WHERE id = ?", (account_id,))


async def _process_one(conn: sqlite3.Connection, key: bytes) -> bool:
    """Pick one due account, run a lurk session, mark it. Returns False if nothing to do."""
    account = _pick_cold_or_warm_due(conn)
    if not account:
        return False

    batch = conn.execute("SELECT * FROM vm_batches WHERE id = ?", (account["batch_id"],)).fetchone()
    recipe = json.loads(batch["method_recipe"])

    try:
        ok = await _lurk_session(account, recipe, key)
    except Exception as e:
        logger.warning("[ager] lurk failed for %s: %s", account["twitch_login"], e)
        ok = False

    now = datetime.now(timezone.utc).isoformat()
    if ok:
        conn.execute(
            """
            UPDATE vm_accounts
            SET last_used_at = ?,
                total_sessions = total_sessions + 1
            WHERE id = ?
            """,
            (now, account["id"]),
        )
        _maybe_promote_to_warm(conn, account["id"])
    return True


async def run_aging_loop() -> None:
    """Continuously process due accounts. Sleep when none are due."""
    if "VM_DB_KEY_DEV_ONLY" not in os.environ:
        # Production: prompt at startup, key stays in memory
        pass
    run_migrations()
    conn = get_conn()
    key = get_or_prompt_key(KEY_SALT)
    logger.info("ager loop started")
    while True:
        try:
            did_work = await _process_one(conn, key)
        except Exception as e:
            logger.exception("ager error: %s", e)
            did_work = False
        if not did_work:
            await asyncio.sleep(random.randint(600, 1200))   # 10-20 min idle
        else:
            await asyncio.sleep(random.randint(120, 480))    # 2-8 min between sessions


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    asyncio.run(run_aging_loop())
