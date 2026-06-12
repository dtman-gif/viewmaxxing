"""Composable behavior middlewares for ViewerSession.

Each behavior is an async context manager that hooks into the viewer lifecycle.
The viewer is a stack of behaviors over a base Playwright page+context.
"""
from .base import Behavior
from .hls_keep_alive import HLSKeepAlive
from .irc_presence import IRCPresence
from .watch_duration import WatchDurationFromSurvivalCurve
from .ratio_guard import RatioGuard
from .quality_tier import QualityTierDistribution
from .behavior_trace import BehaviorTraceLogger

__all__ = [
    "Behavior",
    "HLSKeepAlive",
    "IRCPresence",
    "WatchDurationFromSurvivalCurve",
    "RatioGuard",
    "QualityTierDistribution",
    "BehaviorTraceLogger",
]
