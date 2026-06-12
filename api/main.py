"""FastAPI app — REST surface for the dashboard.

Designed for maxxerhub merge: JWT-shaped auth, UUID identifiers, vm_*-prefixed tables.
For V1 the auth is a no-op (single-user localhost) but the JWT plumbing is in place
so V2 can plug into maxxerhub SSO with one swap.
"""
from __future__ import annotations
import os
import sys
from pathlib import Path
from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Make project root importable when uvicorn launches us
sys.path.insert(0, str(Path(__file__).parent.parent))

from db.connection import get_conn, run_migrations
from api.jobs import router as jobs_router

app = FastAPI(title="viewmaxxing", version="0.1.0")
app.include_router(jobs_router)

frontend_origin = os.environ.get("VM_FRONTEND_ORIGIN", "http://localhost:5173")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    run_migrations()


@app.get("/api/health")
def health() -> dict[str, Any]:
    conn = get_conn()
    try:
        by_status = {
            row["status"]: row["c"]
            for row in conn.execute(
                "SELECT status, COUNT(*) as c FROM vm_accounts GROUP BY status"
            ).fetchall()
        }
        total = sum(by_status.values())
        running = conn.execute(
            "SELECT COUNT(*) FROM vm_jobs WHERE status='running'"
        ).fetchone()[0]
        queued = conn.execute(
            "SELECT COUNT(*) FROM vm_jobs WHERE status='queued'"
        ).fetchone()[0]
    finally:
        conn.close()

    # OBS connectivity check is wired in Phase 1.5 — for now report disconnected
    return {
        "status": "ok",
        "ts": datetime.now(timezone.utc).isoformat(),
        "pool": {
            "total": total,
            "active": by_status.get("active", 0),
            "warm": by_status.get("warm", 0),
            "cold": by_status.get("cold", 0),
            "retired": by_status.get("retired", 0) + by_status.get("banned", 0),
        },
        "jobs": {"running": running, "queued": queued},
        "obs": {"connected": False, "live": False},
    }


@app.get("/api/pool/stats")
def pool_stats() -> dict[str, Any]:
    conn = get_conn()
    try:
        total = conn.execute("SELECT COUNT(*) FROM vm_accounts").fetchone()[0]
        by_status = {
            row["status"]: row["c"]
            for row in conn.execute(
                "SELECT status, COUNT(*) as c FROM vm_accounts GROUP BY status"
            ).fetchall()
        }
        by_age = [
            {"bucket": row["age_bucket"] or "unknown", "count": row["c"]}
            for row in conn.execute(
                """
                SELECT COALESCE(age_bucket, 'unknown') as age_bucket, COUNT(*) as c
                FROM vm_accounts GROUP BY age_bucket ORDER BY age_bucket
                """
            ).fetchall()
        ]
        by_batch = [
            dict(row)
            for row in conn.execute(
                """
                SELECT b.id as batch_id, b.created_at, b.retired_at, COUNT(a.id) as count
                FROM vm_batches b LEFT JOIN vm_accounts a ON a.batch_id = b.id
                GROUP BY b.id ORDER BY b.created_at DESC LIMIT 25
                """
            ).fetchall()
        ]
    finally:
        conn.close()
    return {
        "total": total,
        "by_status": by_status,
        "by_age_bucket": by_age,
        "by_batch": by_batch,
    }


def run() -> None:
    import uvicorn
    host = os.environ.get("VM_API_HOST", "127.0.0.1")
    port = int(os.environ.get("VM_API_PORT", "8765"))
    uvicorn.run("api.main:app", host=host, port=port, reload=True)


if __name__ == "__main__":
    run()
