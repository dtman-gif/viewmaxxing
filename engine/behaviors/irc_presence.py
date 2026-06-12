"""IRC presence behavior — JOIN the channel's chat as a logged-in user.

Per Q2 decision: lurkers do NOT need phone verification to JOIN a chat IRC channel,
but they DO need to JOIN to appear in the chatter-list / FrankerFaceZ user-list.
This is what defeats the chatter:viewer audit tools (Sully Gnome etc).

We open a persistent WebSocket to irc-ws.chat.twitch.tv with the account's OAuth
token (chat:read scope), send PASS + NICK + JOIN, and idle. No PRIVMSG.

Speakers (V2 phone-verified sub-pool) reuse this same connection but get the
PRIVMSG behavior layered on top occasionally.

Phase 2 placeholder.
"""
from __future__ import annotations
import asyncio
import logging
from typing import Optional
import websockets

from .base import Behavior

logger = logging.getLogger(__name__)


class IRCPresence(Behavior):
    name = "irc_presence"

    def __init__(self, channel: str) -> None:
        self.channel = channel.lstrip("#").lower()
        self._ws: Optional[websockets.WebSocketClientProtocol] = None
        self._task: Optional[asyncio.Task] = None

    async def setup(self, ctx, page, viewer) -> None:
        if not viewer.account.oauth_token:
            logger.warning("[irc] account has no oauth_token; skipping presence")
            return
        self._task = asyncio.create_task(self._connect_loop(viewer))

    async def teardown(self, ctx, page, viewer, end_reason: str) -> None:
        if self._task:
            self._task.cancel()
        if self._ws:
            try:
                await self._ws.close()
            except Exception:
                pass

    async def _connect_loop(self, viewer) -> None:
        url = "wss://irc-ws.chat.twitch.tv:443"
        token = viewer.account.oauth_token
        nick = viewer.account.twitch_login.lower()
        try:
            async with websockets.connect(url) as ws:
                self._ws = ws
                await ws.send(f"PASS oauth:{token}")
                await ws.send(f"NICK {nick}")
                await ws.send(f"JOIN #{self.channel}")
                logger.debug("[irc] joined #%s as %s", self.channel, nick)
                async for msg in ws:
                    if msg.startswith("PING"):
                        await ws.send(msg.replace("PING", "PONG", 1))
        except asyncio.CancelledError:
            return
        except Exception as e:
            logger.warning("[irc] connection error: %s", e)
