"""Twitch signup automation via Playwright + stealth.

V1 manual-fallback policy:
  - Captchas (hCaptcha, FunCaptcha) are NOT auto-solved (V1 budget = $0)
  - When captcha appears, the script PAUSES with a visible browser, prompts you to
    solve it manually, and continues
  - Email verification: handled per EMAIL_PROVIDER
       catchall: prompt user to read inbox + paste verify link
       mailtm:   automated polling
       manual:   prompt user

This is fine for V1 (~5 accounts/night). When SMS-PVA budget unlocks in V2 we wire
in 2Captcha API for full automation.
"""
from __future__ import annotations
import asyncio
import json
import os
import random
import sqlite3
import sys
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from playwright.async_api import async_playwright, BrowserContext, Page

from gardener.batches import (
    UA_CLUSTERS,
    get_or_create_active_batch,
    increment_batch_count,
)
from gardener.name_gen import gen_username, gen_email, gen_password, gen_birthday
from db.connection import get_conn, run_migrations
from traces.crypto import get_or_prompt_key, encrypt_str

# Salt for key derivation. Stable so the same passphrase derives the same key.
# Stored unencrypted is fine — it's a salt, not a secret.
KEY_SALT = b"viewmaxxing-salt-v1-do-not-change-once-deployed"

TWITCH_SIGNUP = "https://www.twitch.tv/signup"


@dataclass
class NewAccount:
    id: str
    twitch_login: str
    twitch_email: str
    twitch_password: str
    fingerprint_seed: str
    batch_id: str


async def launch_for_recipe(p, recipe: dict) -> BrowserContext:
    """Launch a Chromium with a UA from this batch's UA cluster (per-process, NOT shared)."""
    ua_pool = UA_CLUSTERS[recipe["ua_cluster"]]
    ua = random.choice(ua_pool)

    # Independent profile dir per signup (amendment #4)
    profile = Path(__file__).parent.parent / ".profiles" / f"signup-{uuid.uuid4().hex[:8]}"
    profile.mkdir(parents=True, exist_ok=True)

    ctx = await p.chromium.launch_persistent_context(
        user_data_dir=str(profile),
        headless=False,                              # V1: keep visible for manual captcha solve
        user_agent=ua,
        viewport={"width": random.choice([1280, 1366, 1440, 1536, 1920]),
                  "height": random.choice([720, 768, 800, 864, 1080])},
        locale=random.choice(["en-US", "en-GB", "en-CA", "en-AU"]),
        timezone_id=random.choice([
            "America/New_York", "America/Los_Angeles", "America/Chicago",
            "Europe/London", "Europe/Berlin", "Australia/Sydney",
        ]),
        args=["--disable-blink-features=AutomationControlled"],
    )
    # Best-effort stealth init script — covers webdriver, chrome.runtime, etc.
    await ctx.add_init_script(
        """
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
        window.chrome = { runtime: {} };
        """
    )
    return ctx


async def fill_signup(page: Page, login: str, password: str, email: str,
                      year: int, month: int, day: int) -> None:
    """Fill the Twitch signup form. Twitch's DOM changes — this is a best-effort fit
    against the form as of 2026-04. Adjust selectors when it breaks."""
    await page.goto(TWITCH_SIGNUP, wait_until="domcontentloaded")

    # Username
    await page.wait_for_selector("input[name='username']", timeout=15_000)
    await page.fill("input[name='username']", login)
    await page.wait_for_timeout(random.randint(400, 900))

    # Password
    await page.fill("input[name='password']", password)
    await page.fill("input[name='password_confirmation']", password)
    await page.wait_for_timeout(random.randint(400, 900))

    # Birthday — Twitch usually has 3 selects or a date picker. Try selects first.
    try:
        await page.select_option("select[name='month']", value=str(month))
        await page.select_option("select[name='day']", value=str(day))
        await page.select_option("select[name='year']", value=str(year))
    except Exception:
        # fallback: combined date input
        await page.fill("input[type='date']", f"{year:04d}-{month:02d}-{day:02d}")

    await page.wait_for_timeout(random.randint(500, 1100))

    # Twitch sometimes requires clicking "use email instead" of phone
    try:
        use_email_btn = page.locator("button:has-text('email')")
        if await use_email_btn.count() > 0:
            await use_email_btn.first.click()
            await page.wait_for_timeout(700)
    except Exception:
        pass

    # Email
    await page.fill("input[name='email']", email)
    await page.wait_for_timeout(random.randint(400, 900))


async def wait_for_human(page: Page, message: str) -> None:
    """V1 manual-solve path. Prints to console + waits for the user to press Enter."""
    print()
    print("=" * 60)
    print(f"-> {message}")
    print("    Solve in the visible browser window, then return here and press Enter.")
    print("=" * 60)
    sys.stdin.readline()
    # Continue


async def submit_and_handle_captcha(page: Page) -> bool:
    """Click submit; if captcha appears, wait for human. Returns True on apparent success."""
    # Find submit
    try:
        await page.click("button[type='submit']", timeout=5_000)
    except Exception:
        # button text fallback
        await page.locator("button:has-text('Sign Up')").first.click()

    # Detect captcha (hCaptcha iframe is the common case)
    await page.wait_for_timeout(2_500)
    has_captcha = (
        await page.locator("iframe[src*='hcaptcha']").count() > 0
        or await page.locator("iframe[src*='funcaptcha']").count() > 0
        or await page.locator("text=/verify you are human/i").count() > 0
    )
    if has_captcha:
        await wait_for_human(page, "CAPTCHA detected. Solve it in the browser.")
        # After solving, signup may auto-submit, or we may need to click again
        try:
            submit = page.locator("button[type='submit']")
            if await submit.is_visible():
                await submit.click()
        except Exception:
            pass

    # Wait for either success redirect or visible error
    try:
        await page.wait_for_url(lambda u: "twitch.tv/signup" not in u, timeout=20_000)
        return True
    except Exception:
        # Might still be on signup page if email verify is inline; check for error
        err_count = await page.locator("[class*='error'], [data-test-selector*='error']").count()
        if err_count == 0:
            # No clear error, treat as success-ish; verification still needed
            return True
        return False


async def handle_email_verify(page: Page, mailtm_inbox=None) -> None:
    """Wait for and process the email verification step."""
    provider = os.environ.get("EMAIL_PROVIDER", "catchall")
    if provider in ("catchall", "manual"):
        await wait_for_human(
            page,
            "Email verification: open your catchall inbox, click the verify link "
            "from Twitch (or paste it into the signup browser), then press Enter.",
        )
        return
    if provider == "mailtm":
        if mailtm_inbox is None:
            await wait_for_human(page, "mailtm not initialized; verify manually then press Enter.")
            return
        from gardener.email_provider import MailTmProvider
        mp = MailTmProvider()
        try:
            print("-> waiting for Twitch verification email at", mailtm_inbox.address)
            link = await mp.wait_for_verify_link(mailtm_inbox, timeout_seconds=300)
            if not link:
                print("-> mail.tm timeout; falling back to manual")
                await wait_for_human(page, "Verify manually then press Enter.")
                return
            print(f"-> got verify link, opening: {link[:80]}...")
            verify_page = await page.context.new_page()
            await verify_page.goto(link, wait_until="domcontentloaded")
            await verify_page.wait_for_timeout(3_000)
            await verify_page.close()
            print("-> verification clicked")
        finally:
            await mp.close()
        return
    await wait_for_human(page, "Unknown EMAIL_PROVIDER. Verify manually.")


async def create_one(conn: sqlite3.Connection, key: bytes) -> Optional[NewAccount]:
    """End-to-end: create a single Twitch account using the active batch's recipe.

    Returns None on failure.
    """
    batch = get_or_create_active_batch(conn)
    recipe = json.loads(batch["method_recipe"])
    provider_kind = os.environ.get("EMAIL_PROVIDER", "catchall").lower()

    login = gen_username(recipe["naming_pattern"])
    password = gen_password()
    year, month, day = gen_birthday()

    # Resolve email per provider
    mailtm_inbox = None
    if provider_kind == "mailtm":
        from gardener.email_provider import MailTmProvider
        mp = MailTmProvider()
        try:
            mailtm_inbox = await mp.create_inbox(login)
            email = mailtm_inbox.address
        finally:
            await mp.close()
    else:
        domain = os.environ.get("EMAIL_DOMAIN")
        if not domain:
            print("-> ERROR: EMAIL_DOMAIN not set in .env. Set a catchall domain you control.")
            return None
        email = gen_email(login, recipe["email_pattern"], domain)

    print(f"-> attempting signup: login={login} email={email} batch={batch['id'][:8]} provider={provider_kind}")

    async with async_playwright() as p:
        ctx = await launch_for_recipe(p, recipe)
        try:
            page = await ctx.new_page()
            await fill_signup(page, login, password, email, year, month, day)
            ok = await submit_and_handle_captcha(page)
            if not ok:
                print("-> signup appears to have failed (form errors visible)")
                return None
            await handle_email_verify(page, mailtm_inbox=mailtm_inbox)
            await page.wait_for_timeout(2_000)
        finally:
            await ctx.close()

    # Persist
    account_id = str(uuid.uuid4())
    fingerprint_seed = uuid.uuid4().hex
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT INTO vm_accounts
        (id, twitch_login, twitch_password_enc, twitch_email, status, batch_id,
         fingerprint_seed, created_at, age_bucket)
        VALUES (?, ?, ?, ?, 'cold', ?, ?, ?, '0-30')
        """,
        (
            account_id,
            login,
            encrypt_str(password, key),
            email,
            batch["id"],
            fingerprint_seed,
            now,
        ),
    )
    increment_batch_count(conn, batch["id"])
    print(f"-> stored account {account_id[:8]} (login={login})")
    return NewAccount(account_id, login, email, password, fingerprint_seed, batch["id"])


async def main() -> int:
    # Load .env if present
    env_path = Path(__file__).parent.parent / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())

    target = int(os.environ.get("GARDENER_DAILY_TARGET", "5"))
    run_migrations()
    conn = get_conn()
    key = get_or_prompt_key(KEY_SALT)

    created = 0
    for i in range(target):
        print(f"\n=== gardener: account {i+1}/{target} ===")
        try:
            acct = await create_one(conn, key)
            if acct:
                created += 1
        except Exception as e:
            print(f"-> error on attempt {i+1}: {e}")
        # Inter-account jitter so signups don't burst
        if i < target - 1:
            wait = random.randint(60, 300)
            print(f"-> sleeping {wait}s before next signup")
            await asyncio.sleep(wait)

    conn.close()
    print(f"\n-> gardener finished: {created}/{target} accounts created")
    return 0 if created > 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
