"""Quality-tier distribution — real viewers don't all watch source.

Distribution roughly matches Twitch's published bandwidth-tier breakdown:
  - 30% auto (let player decide)
  - 25% source/1080p
  - 20% 720p
  - 15% 480p
  - 10% 360p / mobile

Each viewer picks a tier at session start and sticks with it (occasional flips
land in V1.1 player-interaction behavior).
"""
from __future__ import annotations
import random
import logging

from .base import Behavior

logger = logging.getLogger(__name__)

QUALITY_TIERS = [
    ("auto", 0.30),
    ("source", 0.25),
    ("720p60", 0.20),
    ("480p", 0.15),
    ("360p", 0.10),
]


def pick_tier() -> str:
    r = random.random()
    cum = 0.0
    for tier, p in QUALITY_TIERS:
        cum += p
        if r < cum:
            return tier
    return "auto"


class QualityTierDistribution(Behavior):
    name = "quality_tier"

    async def setup(self, ctx, page, viewer) -> None:
        tier = pick_tier()
        viewer.quality_tier = tier
        # Twitch player accepts quality via the settings menu — this can be set
        # directly via the player's localStorage key. Best-effort.
        try:
            await page.evaluate(
                "(tier) => localStorage.setItem('video-quality', JSON.stringify({default: tier}))",
                tier,
            )
            logger.debug("[quality] set to %s", tier)
        except Exception:
            pass
