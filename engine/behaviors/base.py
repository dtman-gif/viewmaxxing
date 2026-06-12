"""Base behavior contract.

A Behavior wraps a viewer session with one piece of realism. The viewer composes
N behaviors as middlewares — each gets `setup`, optional `tick(elapsed_seconds)`,
and `teardown`. Failures in one behavior do not abort the session.
"""
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Optional, Any

from playwright.async_api import Page, BrowserContext


class Behavior(ABC):
    """Override `setup`, `tick`, or `teardown` as needed."""

    name: str = "behavior"
    tick_interval_seconds: Optional[float] = None  # None = no periodic tick

    async def setup(self, ctx: BrowserContext, page: Page, viewer: Any) -> None:
        """Called once when the viewer joins."""
        return None

    async def tick(self, elapsed_seconds: float, ctx: BrowserContext, page: Page, viewer: Any) -> None:
        """Called on every tick_interval_seconds while the viewer is active."""
        return None

    async def teardown(self, ctx: BrowserContext, page: Page, viewer: Any, end_reason: str) -> None:
        """Called when the viewer leaves (planned, ban, intervention, error)."""
        return None
