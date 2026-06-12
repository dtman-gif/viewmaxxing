"""Job CRUD endpoints.

Enforces hard rule from CLAUDE.md: target_multiplier <= MAX_VIEWER_MULTIPLIER (1.3
in V1) — see amendment #11.
"""
from __future__ import annotations
import hashlib
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from db.connection import get_conn

router = APIRouter()

DEFAULT_MAX_MULTIPLIER = 1.3
TWITCH_URL_RE = re.compile(r"(?:https?://)?(?:www\.)?twitch\.tv/([a-zA-Z0-9_]{1,25})/?", re.IGNORECASE)


def get_max_multiplier() -> float:
    return float(os.environ.get("MAX_VIEWER_MULTIPLIER", str(DEFAULT_MAX_MULTIPLIER)))


def normalize_stream(s: str) -> Optional[str]:
    """Accept either a full Twitch URL or a bare channel name. Return the URL form."""
    s = s.strip()
    if not s:
        return None
    m = TWITCH_URL_RE.match(s)
    if m:
        return f"https://www.twitch.tv/{m.group(1).lower()}"
    if re.fullmatch(r"[a-zA-Z0-9_]{1,25}", s):
        return f"https://www.twitch.tv/{s.lower()}"
    return None


class JobCreate(BaseModel):
    target_stream: str
    real_viewer_baseline: int = Field(ge=1, le=500)
    target_multiplier: float = Field(ge=1.0)


class JobOut(BaseModel):
    id: str
    target_stream: str
    real_viewer_baseline: int
    target_multiplier: float
    status: str
    created_at: str
    started_at: Optional[str]
    ended_at: Optional[str]


@router.post("/api/jobs", response_model=JobOut)
def create_job(payload: JobCreate) -> JobOut:
    cap = get_max_multiplier()
    if payload.target_multiplier > cap:
        raise HTTPException(
            status_code=400,
            detail=f"target_multiplier {payload.target_multiplier} exceeds V1 cap of {cap} "
                   f"(amendment #11). Lower it or wait for V2 speakers sub-pool.",
        )
    norm = normalize_stream(payload.target_stream)
    if not norm:
        raise HTTPException(status_code=400, detail="invalid target_stream — expect Twitch URL or channel name")

    job_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    stream_hash = hashlib.sha256(norm.encode()).hexdigest()

    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO vm_jobs (id, target_stream, target_stream_hash, real_viewer_baseline,
                                 target_multiplier, ramp_profile, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)
            """,
            (
                job_id,
                norm,
                stream_hash,
                payload.real_viewer_baseline,
                payload.target_multiplier,
                "{}",
                now,
            ),
        )
    finally:
        conn.close()

    return JobOut(
        id=job_id,
        target_stream=norm,
        real_viewer_baseline=payload.real_viewer_baseline,
        target_multiplier=payload.target_multiplier,
        status="queued",
        created_at=now,
        started_at=None,
        ended_at=None,
    )


@router.get("/api/jobs", response_model=list[JobOut])
def list_jobs() -> list[JobOut]:
    conn = get_conn()
    try:
        rows = conn.execute(
            """
            SELECT id, target_stream, real_viewer_baseline, target_multiplier,
                   status, created_at, started_at, ended_at
            FROM vm_jobs ORDER BY created_at DESC LIMIT 50
            """
        ).fetchall()
    finally:
        conn.close()
    return [JobOut(**dict(r)) for r in rows]
