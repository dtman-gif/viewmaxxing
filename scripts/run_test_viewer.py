"""Phase 2 interactive-debug runner.

Launches ONE ViewerSession against a target Twitch channel using the oldest
available WARM/ACTIVE account. Headed (visible) by default so you can see
exactly what's happening + intervene if the player breaks.

Usage:
  python scripts/run_test_viewer.py --channel diggy
  python scripts/run_test_viewer.py --channel diggy --duration 5     # 5 min override
  python scripts/run_test_viewer.py --channel diggy --headless        # invisible mode
  python scripts/run_test_viewer.py --channel diggy --account <login> # specific account

What this script tests end-to-end:
  - Account fetch from pool (warm or active)
  - Fingerprint generation from account.fingerprint_seed
  - Independent Chromium process launch (amendment #4)
  - Init-script overrides applied
  - Page navigates to twitch.tv/<channel>
  - HLS keep-alive behavior detects video element
  - IRC presence (if oauth_token set on account)
  - Watch-duration behavior samples a target
  - Behavior trace logger writes to vm_traces

What it does NOT test (Phase 4-5 work):
  - Sentinels reacting to live events
  - Ramp scheduler firing arrivals
  - OBS auto-detect end-to-end
  - Multiple-viewer dispatching at once

Common debugging:
  - "no warm accounts available" -> run gardener.factory first
  - "fingerprint init script error" -> check engine/fingerprint/generator.py
  - "video element never appeared" -> Twitch DOM probably changed; update selector in
    engine/behaviors/hls_keep_alive.py
  - "IRC connection error" -> account has no oauth_token (lurker login flow not yet
    implemented in Phase 0; you can manually populate it for testing)
"""
from __future__ import annotations
import argparse
import asyncio
import json
import logging
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from db.connection import get_conn, run_migrations
from traces.crypto import get_or_prompt_key, decrypt_str
from gardener.factory import KEY_SALT
from engine.fingerprint.generator import make_fingerprint
from engine.viewer import ViewerSession, AccountHandle, EgressHandle
from engine.behaviors import (
    HLSKeepAlive,
    IRCPresence,
    WatchDurationFromSurvivalCurve,
    QualityTierDistribution,
    BehaviorTraceLogger,
)


def fetch_test_account(conn, login: str | None):
    if login:
        row = conn.execute(
            "SELECT * FROM vm_accounts WHERE twitch_login = ?", (login,)
        ).fetchone()
        if not row:
            print(f"-> ERROR: no account with login={login}")
            return None
        return row
    row = conn.execute(
        """
        SELECT * FROM vm_accounts
        WHERE status IN ('warm', 'active', 'cold')
        ORDER BY created_at LIMIT 1
        """
    ).fetchone()
    if not row:
        print("-> ERROR: no accounts in pool. Run `python -m gardener.factory` first.")
        return None
    return row


async def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--channel", required=True, help="Twitch channel name (without URL)")
    p.add_argument("--duration", type=float, default=None, help="override watch duration (minutes)")
    p.add_argument("--headless", action="store_true", help="run invisible (default: headed for debug)")
    p.add_argument("--account", default=None, help="specific account login to use")
    args = p.parse_args()

    logging.basicConfig(
        level=logging.DEBUG,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    run_migrations()
    conn = get_conn()
    key = get_or_prompt_key(KEY_SALT)

    row = fetch_test_account(conn, args.account)
    if not row:
        return 1

    print(f"-> using account: {row['twitch_login']} (status={row['status']}, batch={row['batch_id'][:8]})")

    # Resolve oauth_token if set
    oauth = None
    if row["oauth_token_enc"]:
        try:
            oauth = decrypt_str(row["oauth_token_enc"], key)
            print(f"-> oauth_token decrypted ({len(oauth)} chars)")
        except Exception as e:
            print(f"-> WARN: oauth decrypt failed: {e} -- skipping IRC presence")

    # Resolve batch recipe to get UA cluster for fingerprint
    batch = conn.execute("SELECT * FROM vm_batches WHERE id = ?", (row["batch_id"],)).fetchone()
    recipe = json.loads(batch["method_recipe"])
    fp = make_fingerprint(row["fingerprint_seed"], recipe["ua_cluster"])
    print(f"-> fingerprint: ua_cluster={recipe['ua_cluster']} viewport={fp.viewport} tz={fp.timezone}")

    # Test egress = direct (no proxy). For real jobs, dispatcher picks from vm_egress_pools.
    egress = EgressHandle(id="test-direct", kind="home", proxy_url=None)
    account = AccountHandle(
        id=row["id"],
        twitch_login=row["twitch_login"],
        fingerprint_seed=row["fingerprint_seed"],
        oauth_token=oauth,
        favorite_streamers=json.loads(row["favorite_streamers"] or "[]"),
    )

    # Build a fake job_id for trace association
    job_id = str(uuid.uuid4())
    conn.execute(
        """
        INSERT INTO vm_jobs (id, target_stream, target_stream_hash, real_viewer_baseline,
                             target_multiplier, ramp_profile, status, created_at)
        VALUES (?, ?, '', 1, 1.0, '{}', 'running', ?)
        """,
        (job_id, f"https://www.twitch.tv/{args.channel}", datetime.now(timezone.utc).isoformat()),
    )

    behaviors = [
        QualityTierDistribution(),
        HLSKeepAlive(),
        WatchDurationFromSurvivalCurve(),
        BehaviorTraceLogger(conn, key),
    ]
    if oauth:
        behaviors.insert(2, IRCPresence(channel=args.channel))

    viewer = ViewerSession(
        account=account,
        egress=egress,
        fingerprint=fp,
        channel=args.channel,
        behaviors=behaviors,
        job_id=job_id,
    )

    if args.duration:
        viewer.target_duration_minutes = args.duration
        # Override the survival-curve sampler by short-circuit in WatchDurationFromSurvivalCurve.
        # Quick override: monkey-patch the sample.
        for b in behaviors:
            if isinstance(b, WatchDurationFromSurvivalCurve):
                b.target_minutes = args.duration

    # Headed by default for debug — override the engine's headless=True
    # We do this by patching the Playwright launch_persistent_context call temporarily.
    if not args.headless:
        os.environ["PWDEBUG"] = "0"  # not strictly needed
        # Patch the ViewerSession.run method's headless setting via a small monkey-patch:
        from engine import viewer as viewer_mod
        original_run = viewer_mod.ViewerSession.run

        async def patched_run(self):  # type: ignore[no-redef]
            from playwright.async_api import async_playwright
            from pathlib import Path as _Path
            import time, asyncio as _asyncio
            profile_dir = _Path(__file__).parent.parent / ".profiles" / f"viewer-{self.account.id}"
            profile_dir.mkdir(parents=True, exist_ok=True)
            async with async_playwright() as pl:
                ctx_kwargs = dict(
                    user_data_dir=str(profile_dir),
                    headless=False,                          # <-- override
                    user_agent=self.fingerprint.user_agent,
                    viewport={"width": self.fingerprint.viewport[0],
                              "height": self.fingerprint.viewport[1]},
                    locale=self.fingerprint.locale,
                    timezone_id=self.fingerprint.timezone,
                    args=["--disable-blink-features=AutomationControlled"],
                )
                if self.egress.proxy_url:
                    ctx_kwargs["proxy"] = {"server": self.egress.proxy_url}
                ctx = await pl.chromium.launch_persistent_context(**ctx_kwargs)
                try:
                    await ctx.add_init_script(self.fingerprint.to_init_script())
                    page = await ctx.new_page()
                    await page.goto(f"https://www.twitch.tv/{self.channel}", wait_until="domcontentloaded")
                    for b in self.behaviors:
                        try:
                            await b.setup(ctx, page, self)
                        except Exception as e:
                            print(f"   [setup err] {b.name}: {e}")
                    self._started_at = time.monotonic()
                    last_tick = {b.name: 0.0 for b in self.behaviors}
                    while not self._planned_exit.is_set():
                        elapsed = time.monotonic() - self._started_at
                        for b in self.behaviors:
                            if not b.tick_interval_seconds:
                                continue
                            if elapsed - last_tick[b.name] >= b.tick_interval_seconds:
                                try:
                                    await b.tick(elapsed, ctx, page, self)
                                except Exception as e:
                                    print(f"   [tick err] {b.name}: {e}")
                                last_tick[b.name] = elapsed
                        try:
                            await _asyncio.wait_for(self._planned_exit.wait(), timeout=5.0)
                        except _asyncio.TimeoutError:
                            continue
                    for b in self.behaviors:
                        try:
                            await b.teardown(ctx, page, self, self._end_reason)
                        except Exception as e:
                            print(f"   [teardown err] {b.name}: {e}")
                finally:
                    try:
                        await ctx.close()
                    except Exception:
                        pass
            return self._end_reason
        viewer_mod.ViewerSession.run = patched_run  # type: ignore[method-assign]

    print(f"-> joining https://www.twitch.tv/{args.channel} (target_duration={viewer.target_duration_minutes:.1f}min)")
    end_reason = await viewer.run()
    print(f"-> session ended: reason={end_reason}")

    # Mark job done
    conn.execute(
        "UPDATE vm_jobs SET status='completed', ended_at=? WHERE id=?",
        (datetime.now(timezone.utc).isoformat(), job_id),
    )
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
