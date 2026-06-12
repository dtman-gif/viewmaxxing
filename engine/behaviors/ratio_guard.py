"""Ratio-guard behavior — enforces chatter:viewer ratio matching organic baseline.

Both directions matter:
  - Too HIGH ratio (more chatters than typical) is suspicious
  - Too LOW ratio (no one talking) triggers Twitch's discovery-then-bounce penalty
    (real visitors land, see no chat, leave fast → algo down-prioritizes the stream)

V1 enforcement is a soft cap on chatter additions: when our ratio drifts above the
organic baseline (default 5-10%), the dispatcher stops adding new IRC-presence
viewers until the ratio normalizes.

The LOW direction in V1 is mitigated by the multiplier cap (1.3×) — fewer surfaces-
to-discovery means fewer real viewers landing on a chat-empty stream. V2 adds the
speaker sub-pool to actively maintain the lower bound.
"""
from __future__ import annotations
from .base import Behavior


class RatioGuard(Behavior):
    """No-op at the per-viewer level — the dispatcher enforces ratio at fleet level.

    Per-viewer responsibility is just to be honest about what role it plays
    (lurker vs HLS-only) so the dispatcher can count correctly.
    """
    name = "ratio_guard"
