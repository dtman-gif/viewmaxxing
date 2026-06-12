"""OBS auto-detect — fire intent when streamer goes live.

Per amendment #2: do NOT immediately ramp. The supervisor receives an *intent*
event and applies a Uniform(-2min, +15min) jitter PLUS pre-arrival of ~10% of
viewers BEFORE the streamer actually goes live (real fans with notifications
do this). Only after the jitter window does the actual ramp begin.

Uses obsws-python to subscribe to OBS WebSocket port 4455 (built-in since OBS 28).
"""
from __future__ import annotations
import logging
import os
from typing import Callable

import obsws_python as obs

logger = logging.getLogger(__name__)


class OBSAutoDetect:
    def __init__(self, on_live: Callable[[], None], on_offline: Callable[[], None]) -> None:
        host = os.environ.get("OBS_WS_HOST", "localhost")
        port = int(os.environ.get("OBS_WS_PORT", "4455"))
        password = os.environ.get("OBS_WS_PASSWORD", "")
        self.on_live = on_live
        self.on_offline = on_offline

        self.client = obs.EventClient(host=host, port=port, password=password)
        self.client.callback.register(self._on_stream_state_changed)

    def _on_stream_state_changed(self, data) -> None:
        # OBS fires this on STARTING / STARTED / STOPPING / STOPPED
        state = getattr(data, "output_state", None)
        logger.info("[obs] stream state: %s", state)
        if state in ("OBS_WEBSOCKET_OUTPUT_STARTED",):
            self.on_live()
        elif state in ("OBS_WEBSOCKET_OUTPUT_STOPPED",):
            self.on_offline()
