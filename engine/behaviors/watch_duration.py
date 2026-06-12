"""Watch-duration distribution from a real-stream survival curve.

Real Twitch lurkers don't all stay full stream — survival curve is roughly:
  ~30% leave by 15 min
  ~50% leave by 1 hr
  ~80% leave by 3 hr
  ~100% by stream end

Each viewer samples a target duration from this curve at session start. When the
duration elapses, the viewer signals "planned exit" — the dispatcher then immediately
spawns a replacement from the warm pool (rotation/churn).
"""
from __future__ import annotations
import math
import random
import time
from .base import Behavior


def sample_duration_minutes() -> float:
    """Two-stage piecewise sample matching the survival curve above.

    30% are < 15 min (uniform 1..15)
    20% are 15-60 min (uniform)
    30% are 1-3 hr (uniform 60..180)
    20% are 3+ hr (exponential tail capped at 6 hr)
    """
    r = random.random()
    if r < 0.30:
        return random.uniform(1, 15)
    if r < 0.50:
        return random.uniform(15, 60)
    if r < 0.80:
        return random.uniform(60, 180)
    # Exponential tail
    return min(360, 180 + random.expovariate(1 / 60))


class WatchDurationFromSurvivalCurve(Behavior):
    name = "watch_duration"
    tick_interval_seconds = 30.0

    def __init__(self) -> None:
        self.target_minutes: float = 0.0
        self._started_at: float = 0.0

    async def setup(self, ctx, page, viewer) -> None:
        self.target_minutes = sample_duration_minutes()
        self._started_at = time.monotonic()
        viewer.target_duration_minutes = self.target_minutes

    async def tick(self, elapsed_seconds, ctx, page, viewer) -> None:
        if elapsed_seconds / 60.0 >= self.target_minutes:
            viewer.request_planned_exit()
