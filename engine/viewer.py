"""ViewerSession — base unit of the engine.

A ViewerSession is a real Twitch lurker: independent Chromium process (own
--user-data-dir per amendment #4), per-viewer fingerprint, layered behaviors,
finite session length from a survival curve.

Lifecycle:
  1. Acquire account from warm pool + egress from egress pool
  2. Generate fingerprint from account.fingerprint_seed
  3. Launch independent Chromium with persistent user_data_dir, proxy = egress
  4. Install init script (fingerprint overrides + stealth)
  5. Run all behaviors' setup
  6. Tick loop — each behavior's tick fires at its tick_interval_seconds
  7. On planned exit / error / intervention: behaviors' teardown, close ctx
  8. Dispatcher spawns replacement (rotation/churn)
"""
from __future__ import annotations
import asyncio
import logging
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional, Sequence

from playwright.async_api import async_playwright, BrowserContext, Page

from engine.behaviors.base import Behavior
from engine.fingerprint.generator import Fingerprint

logger = logging.getLogger(__name__)


@dataclass
class AccountHandle:
    id: str
    twitch_login: str
    fingerprint_seed: str
    oauth_token: Optional[str]
    favorite_streamers: list[str] = field(default_factory=list)


@dataclass
class EgressHandle:
    id: str
    kind: str
    proxy_url: Optional[str] = None  # http://user:pass@host:port  OR  None for direct


class ViewerSession:
    def __init__(
        self,
        account: AccountHandle,
        egress: EgressHandle,
        fingerprint: Fingerprint,
        channel: str,
        behaviors: Sequence[Behavior],
        job_id: str,
    ) -> None:
        self.session_id = str(uuid.uuid4())
        self.account = account
        self.egress = egress
        self.fingerprint = fingerprint
        self.channel = channel.lstrip("#").lower()
        self.behaviors = list(behaviors)
        self.job_id = job_id

        # Set by behaviors during their setup
        self.target_duration_minutes: float = 0.0
        self.quality_tier: str = "auto"
        self._planned_exit = asyncio.Event()
        self._end_reason: str = "planned"
        self._started_at: float = 0.0

    def request_planned_exit(self, reason: str = "planned") -> None:
        self._end_reason = reason
        self._planned_exit.set()

    async def run(self) -> str:
        """Run the full session. Returns the end_reason."""
        profile_dir = Path(__file__).parent.parent / ".profiles" / f"viewer-{self.account.id}"
        profile_dir.mkdir(parents=True, exist_ok=True)

        async with async_playwright() as p:
            launch_args = ["--disable-blink-features=AutomationControlled"]
            ctx_kwargs: dict[str, Any] = dict(
                user_data_dir=str(profile_dir),
                headless=True,                                      # production: headless
                user_agent=self.fingerprint.user_agent,
                viewport={"width": self.fingerprint.viewport[0],
                          "height": self.fingerprint.viewport[1]},
                locale=self.fingerprint.locale,
                timezone_id=self.fingerprint.timezone,
                args=launch_args,
            )
            if self.egress.proxy_url:
                ctx_kwargs["proxy"] = {"server": self.egress.proxy_url}

            ctx = await p.chromium.launch_persistent_context(**ctx_kwargs)
            try:
                await ctx.add_init_script(self.fingerprint.to_init_script())
                page = await ctx.new_page()
                await page.goto(f"https://www.twitch.tv/{self.channel}", wait_until="domcontentloaded")

                # Behaviors: setup
                for b in self.behaviors:
                    try:
                        await b.setup(ctx, page, self)
                    except Exception as e:
                        logger.warning("[viewer] behavior %s setup failed: %s", b.name, e)

                # Tick loop
                self._started_at = time.monotonic()
                last_tick: dict[str, float] = {b.name: 0.0 for b in self.behaviors}
                while not self._planned_exit.is_set():
                    elapsed = time.monotonic() - self._started_at
                    for b in self.behaviors:
                        if not b.tick_interval_seconds:
                            continue
                        if elapsed - last_tick[b.name] >= b.tick_interval_seconds:
                            try:
                                await b.tick(elapsed, ctx, page, self)
                            except Exception as e:
                                logger.warning("[viewer] behavior %s tick failed: %s", b.name, e)
                            last_tick[b.name] = elapsed
                    try:
                        await asyncio.wait_for(self._planned_exit.wait(), timeout=5.0)
                    except asyncio.TimeoutError:
                        continue

                # Teardown
                for b in self.behaviors:
                    try:
                        await b.teardown(ctx, page, self, self._end_reason)
                    except Exception as e:
                        logger.warning("[viewer] behavior %s teardown failed: %s", b.name, e)
            finally:
                try:
                    await ctx.close()
                except Exception:
                    pass

        return self._end_reason
