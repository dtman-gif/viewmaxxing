"""Supervisor daemon — central runtime control plane.

Owns:
  - Sentinel polling
  - Intervention queue (slow-react, jittered, decoy-laden)
  - Dispatcher (matches viewers to accounts × egresses with age-bucket diversity)
  - OBS auto-detect (Phase 5)
  - Active job state

Usage:
  python -m supervisor.main
"""
from __future__ import annotations
import asyncio
import logging
import os
import sys
import uuid
from pathlib import Path
from datetime import datetime, timezone

sys.path.insert(0, str(Path(__file__).parent.parent))

from db.connection import get_conn, run_migrations
from traces.crypto import get_or_prompt_key, decrypt_str
from supervisor.sentinels import HardBanSentinel, RatioSentinel, IPClusterSentinel
from supervisor.interventions import schedule_intervention
from supervisor.job_runner import JobRunner
from gardener.factory import KEY_SALT


class Supervisor:
    def __init__(self) -> None:
        self.conn = get_conn()
        self.key = get_or_prompt_key(KEY_SALT)
        self.client_id = os.environ.get("VM_TWITCH_CLIENT_ID", "")
        self.intervention_queue: asyncio.Queue[dict] = asyncio.Queue()
        self.active_jobs: dict[str, dict] = {}
        self.sentinels = [
            HardBanSentinel(),
            RatioSentinel(),
            IPClusterSentinel(),
        ]
        self.job_runner = JobRunner(self)
        self._init_jitter_seed()

    def _init_jitter_seed(self) -> None:
        """Per-install jitter seed (amendment #7) — different reaction profile per Diggy install."""
        row = self.conn.execute("SELECT * FROM vm_supervisor_state WHERE id = 1").fetchone()
        if row is None:
            self.conn.execute(
                """
                INSERT INTO vm_supervisor_state (id, jitter_seed, initialized_at)
                VALUES (1, ?, ?)
                """,
                (uuid.uuid4().hex, datetime.now(timezone.utc).isoformat()),
            )

    def decrypt(self, blob: bytes) -> str:
        return decrypt_str(blob, self.key)

    async def sentinel_loop(self) -> None:
        while True:
            for s in self.sentinels:
                try:
                    await s.check(self)
                except Exception as e:
                    logging.warning("[supervisor] sentinel %s failed: %s", s.name, e)
                await asyncio.sleep(min(60.0, s.check_interval_seconds / len(self.sentinels)))

    async def intervention_loop(self) -> None:
        while True:
            intervention = await self.intervention_queue.get()
            # Each intervention runs on its own jittered timer in parallel
            asyncio.create_task(schedule_intervention(self, intervention))

    async def run(self) -> None:
        await asyncio.gather(
            self.sentinel_loop(),
            self.intervention_loop(),
            self.job_runner.run(),
        )


async def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    run_migrations()
    sup = Supervisor()
    await sup.run()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n-> supervisor stopped")
