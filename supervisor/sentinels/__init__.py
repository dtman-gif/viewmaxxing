"""Runtime sentinels — detect problems in flight.

Each sentinel runs as a periodic check, emits signal events to vm_traces, and posts
an intervention request to the supervisor's slow-react queue (NOT direct action —
amendment #7 says reactions must be jittered + decoyed).
"""
from .base import Sentinel
from .hard_ban import HardBanSentinel
from .ratio import RatioSentinel
from .ip_cluster import IPClusterSentinel

__all__ = ["Sentinel", "HardBanSentinel", "RatioSentinel", "IPClusterSentinel"]
