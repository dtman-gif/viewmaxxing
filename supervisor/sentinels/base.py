"""Base Sentinel contract."""
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Any


class Sentinel(ABC):
    name: str = "sentinel"
    check_interval_seconds: float = 300.0  # 5 min default

    @abstractmethod
    async def check(self, supervisor: Any) -> None:
        """Run one check. Emit traces and post interventions to supervisor.intervention_queue."""
