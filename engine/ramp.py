"""Ramp scheduler — converts an OBS-live signal into a realistic viewer arrival schedule.

Per amendment #2: viewers do NOT all arrive when OBS goes live. Real audience patterns:
  - ~10% pre-arrive 5-30 min BEFORE go-live (real fans with notifications)
  - The rest arrive Poisson-distributed across the first 30 min
  - Slow trickle for the next hour
  - Decreasing arrival rate thereafter

Plus: the ramp itself is offset by Uniform(-2min, +15min) jitter from the actual
'Live' flag flip, so traffic doesn't time-correlate with broadcaster's stream-start.

Output: list[(arrival_time_seconds, viewer_index)] tuples that the supervisor
schedules viewer launches against. Time 0 = OBS Live event timestamp; negative
times mean "pre-arrival before go-live."
"""
from __future__ import annotations
import math
import random
from dataclasses import dataclass
from typing import Iterable


@dataclass
class RampPlan:
    """Generated arrival schedule. arrivals are sorted ascending in seconds-from-go-live."""
    arrivals: list[tuple[float, int]]
    target_count: int
    start_offset_seconds: float

    def __iter__(self) -> Iterable[tuple[float, int]]:
        return iter(self.arrivals)

    def summary(self) -> str:
        n_pre = sum(1 for t, _ in self.arrivals if t < 0)
        n_first30 = sum(1 for t, _ in self.arrivals if 0 <= t < 1800)
        n_late = len(self.arrivals) - n_pre - n_first30
        return (f"ramp: target={self.target_count} pre-live={n_pre} "
                f"first-30min={n_first30} later={n_late} "
                f"offset={self.start_offset_seconds/60:+.1f}min")


def generate_ramp(
    target_viewers: int,
    pre_arrival_fraction: float = 0.10,
    pre_arrival_window_min: tuple[float, float] = (5.0, 30.0),
    first_burst_minutes: float = 30.0,
    long_tail_minutes: float = 60.0,
    long_tail_fraction: float = 0.25,
    start_jitter_min: tuple[float, float] = (-2.0, 15.0),
) -> RampPlan:
    """
    Distribute target_viewers across:
      - pre_arrival_fraction arriving uniformly in pre_arrival_window_min minutes BEFORE 0
      - the bulk arriving Poisson within first_burst_minutes after 0
      - long_tail_fraction trickling Poisson over long_tail_minutes after the burst
    Then offset everything by start_jitter_min.
    """
    n_pre = int(round(target_viewers * pre_arrival_fraction))
    n_long_tail = int(round(target_viewers * long_tail_fraction))
    n_burst = target_viewers - n_pre - n_long_tail
    rng = random.Random()

    arrivals: list[float] = []

    # Pre-arrivals — uniform in (-window, 0) seconds
    for _ in range(n_pre):
        m = rng.uniform(pre_arrival_window_min[0], pre_arrival_window_min[1])
        arrivals.append(-m * 60.0)

    # First burst — Poisson process: inter-arrival times ~ Exponential(rate)
    # Rate set so expected count = n_burst across first_burst_minutes
    burst_seconds = first_burst_minutes * 60.0
    if n_burst > 0:
        rate = n_burst / burst_seconds
        t = 0.0
        while t < burst_seconds and len(arrivals) - n_pre < n_burst:
            t += rng.expovariate(rate)
            if t < burst_seconds:
                arrivals.append(t)

    # Long tail — Poisson but decreasing rate
    if n_long_tail > 0:
        tail_start = burst_seconds
        tail_seconds = long_tail_minutes * 60.0
        rate = n_long_tail / tail_seconds
        t = tail_start
        while t < tail_start + tail_seconds and len(arrivals) - n_pre - n_burst < n_long_tail:
            t += rng.expovariate(rate * (1.0 - 0.5 * (t - tail_start) / tail_seconds))
            if t < tail_start + tail_seconds:
                arrivals.append(t)

    # Apply start-time jitter (amendment #2 — decouple from OBS Live flip)
    offset = rng.uniform(start_jitter_min[0], start_jitter_min[1]) * 60.0
    arrivals = [a + offset for a in arrivals]
    arrivals.sort()

    return RampPlan(
        arrivals=[(a, i) for i, a in enumerate(arrivals)],
        target_count=target_viewers,
        start_offset_seconds=offset,
    )


def cap_target_to_multiplier(real_baseline: int, requested_target: int, max_multiplier: float) -> int:
    """Amendment #11 V1 — never inflate above real_baseline * max_multiplier (default 1.3)."""
    cap = int(round(real_baseline * max_multiplier))
    if requested_target > cap:
        return max(cap, real_baseline)  # at minimum, don't *reduce* below the real count
    return requested_target


if __name__ == "__main__":
    # Quick demo
    plan = generate_ramp(target_viewers=30)
    print(plan.summary())
    for t, i in plan.arrivals[:10]:
        sign = "+" if t >= 0 else ""
        print(f"   viewer #{i:02d}: {sign}{t/60:6.2f} min")
    print("   ...")
