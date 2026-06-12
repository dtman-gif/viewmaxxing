"""Hard-ban sentinel — probe each account's OAuth token on a randomized cadence.

Per Q8.5 + amendment #7:
  - Per-account next_probe_at is set with a Uniform(24hr, 72hr) jitter so probes
    don't form a cron-pattern signal
  - Probe = GET /helix/users with the account's bearer token; 401/403 = banned
  - On detected ban: do NOT immediately retire — post an intervention request
    to the supervisor's slow-react queue (amendment #7)
"""
from __future__ import annotations
import logging
import random
from datetime import datetime, timezone, timedelta
from typing import Any
import httpx

from .base import Sentinel

logger = logging.getLogger(__name__)
HELIX = "https://api.twitch.tv/helix/users"


class HardBanSentinel(Sentinel):
    name = "hard_ban"
    check_interval_seconds = 600.0  # check every 10 min for due accounts

    async def check(self, supervisor: Any) -> None:
        conn = supervisor.conn
        now = datetime.now(timezone.utc).isoformat()
        rows = conn.execute(
            """
            SELECT id, twitch_login, oauth_token_enc FROM vm_accounts
            WHERE status IN ('warm', 'active')
              AND oauth_token_enc IS NOT NULL
              AND (next_probe_at IS NULL OR next_probe_at <= ?)
            LIMIT 5
            """,
            (now,),
        ).fetchall()

        if not rows:
            return

        async with httpx.AsyncClient(timeout=10.0) as http:
            for r in rows:
                try:
                    token = supervisor.decrypt(r["oauth_token_enc"])
                except Exception:
                    continue
                try:
                    resp = await http.get(
                        HELIX,
                        headers={
                            "Authorization": f"Bearer {token}",
                            "Client-Id": supervisor.client_id,
                        },
                    )
                    if resp.status_code in (401, 403):
                        supervisor.intervention_queue.put_nowait({
                            "kind": "hard_ban",
                            "account_id": r["id"],
                            "detected_at": datetime.now(timezone.utc).isoformat(),
                        })
                        logger.info("[hard_ban] account %s appears banned", r["twitch_login"])
                except Exception as e:
                    logger.debug("[hard_ban] probe error for %s: %s", r["twitch_login"], e)

                # Schedule next probe with Uniform(24-72hr) jitter
                next_at = datetime.now(timezone.utc) + timedelta(
                    seconds=random.uniform(24 * 3600, 72 * 3600)
                )
                conn.execute(
                    "UPDATE vm_accounts SET last_probed_at = ?, next_probe_at = ? WHERE id = ?",
                    (datetime.now(timezone.utc).isoformat(), next_at.isoformat(), r["id"]),
                )
