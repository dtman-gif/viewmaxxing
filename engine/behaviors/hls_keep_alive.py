"""HLS keep-alive behavior — fetch video segments at the live edge.

Real headless Chromium that's loaded twitch.tv/<channel> is doing this natively
via Twitch's player JS. So this Behavior is mostly a sanity check: confirm the
player started, occasionally observe quality metrics, intervene on stall.

Phase 2 placeholder — the meat is the player observation hooks added in Phase 4.
"""
from __future__ import annotations
import logging
from playwright.async_api import Page, BrowserContext
from .base import Behavior

logger = logging.getLogger(__name__)


class HLSKeepAlive(Behavior):
    name = "hls_keep_alive"
    tick_interval_seconds = 30.0

    async def setup(self, ctx: BrowserContext, page: Page, viewer) -> None:
        # Wait for player video element
        try:
            await page.wait_for_selector("video", timeout=20_000)
            logger.debug("[hls] video element ready")
        except Exception as e:
            logger.warning("[hls] video element never appeared: %s", e)

    async def tick(self, elapsed_seconds, ctx, page, viewer) -> None:
        # Probe for stall: video.currentTime should be advancing
        try:
            t = await page.evaluate("() => document.querySelector('video')?.currentTime ?? 0")
            logger.debug("[hls] video.currentTime=%.1f at elapsed=%.0f", t, elapsed_seconds)
        except Exception:
            pass
