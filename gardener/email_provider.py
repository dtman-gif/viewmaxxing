"""Email verification providers for the gardener.

V1 supports two production paths:
  - catchall:  use a domain you own with catch-all forwarding, manual verify-link click
  - mailtm:    automated polling against the free mail.tm public API (no signup, no $)

mail.tm gives free disposable inboxes that last as long as you keep auth alive.
Each gardener signup gets its own mail.tm inbox; we pull the verify link
automatically and click it. Removes manual intervention from the nightly run.

Caveat: mail.tm domains are well-known disposable email domains and Twitch flags
many of them. Mitigation: the catchall path is the recommended primary in CLAUDE.md;
mail.tm is a fallback for nights when you can't be at the keyboard.
"""
from __future__ import annotations
import asyncio
import logging
import os
import random
import re
import string
from dataclasses import dataclass
from typing import Optional
import httpx

logger = logging.getLogger(__name__)

MAILTM_API = "https://api.mail.tm"


@dataclass
class TempInbox:
    address: str
    password: str
    token: str


class MailTmProvider:
    """Free disposable email via mail.tm."""

    def __init__(self) -> None:
        self._http: Optional[httpx.AsyncClient] = None

    async def _client(self) -> httpx.AsyncClient:
        if self._http is None:
            self._http = httpx.AsyncClient(base_url=MAILTM_API, timeout=20.0)
        return self._http

    async def list_domains(self) -> list[str]:
        c = await self._client()
        resp = await c.get("/domains")
        resp.raise_for_status()
        data = resp.json()
        return [d["domain"] for d in data.get("hydra:member", [])]

    async def create_inbox(self, local_hint: str) -> TempInbox:
        domains = await self.list_domains()
        if not domains:
            raise RuntimeError("mail.tm returned no domains")
        domain = random.choice(domains)
        # Sanitize hint to a valid local-part
        local = re.sub(r"[^a-z0-9._-]", "", local_hint.lower())[:18] or "user"
        local = local + "".join(random.choices(string.digits, k=4))
        address = f"{local}@{domain}"
        password = "".join(random.choices(string.ascii_letters + string.digits, k=20))

        c = await self._client()
        resp = await c.post("/accounts", json={"address": address, "password": password})
        resp.raise_for_status()

        # Auth
        tok_resp = await c.post("/token", json={"address": address, "password": password})
        tok_resp.raise_for_status()
        token = tok_resp.json()["token"]
        return TempInbox(address, password, token)

    async def wait_for_verify_link(
        self, inbox: TempInbox, sender_match: str = "twitch", timeout_seconds: int = 300
    ) -> Optional[str]:
        """Poll until a Twitch email arrives, return the verify URL.
        Returns None on timeout."""
        c = await self._client()
        deadline = asyncio.get_event_loop().time() + timeout_seconds
        seen_ids: set[str] = set()

        while asyncio.get_event_loop().time() < deadline:
            resp = await c.get(
                "/messages",
                headers={"Authorization": f"Bearer {inbox.token}"},
            )
            if resp.status_code == 200:
                messages = resp.json().get("hydra:member", [])
                for m in messages:
                    if m["id"] in seen_ids:
                        continue
                    seen_ids.add(m["id"])
                    from_addr = (m.get("from", {}).get("address") or "").lower()
                    subject = (m.get("subject") or "").lower()
                    if sender_match.lower() not in from_addr and sender_match.lower() not in subject:
                        continue
                    detail = await c.get(
                        f"/messages/{m['id']}",
                        headers={"Authorization": f"Bearer {inbox.token}"},
                    )
                    if detail.status_code != 200:
                        continue
                    body = detail.json()
                    full_text = (body.get("text") or "") + " " + " ".join(body.get("html") or [])
                    # Twitch verify URLs look like https://passport.twitch.tv/email/...
                    match = re.search(r"https?://[^\s\"'<>]*twitch\.tv[^\s\"'<>]*", full_text)
                    if match:
                        return match.group(0)
            await asyncio.sleep(5)
        return None

    async def close(self) -> None:
        if self._http:
            await self._http.aclose()


def get_provider() -> Optional[MailTmProvider]:
    """Factory based on EMAIL_PROVIDER env. Returns None for catchall/manual modes."""
    p = os.environ.get("EMAIL_PROVIDER", "catchall").lower()
    if p == "mailtm":
        return MailTmProvider()
    return None
