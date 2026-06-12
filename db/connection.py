"""SQLite connection + migration runner.

Single shared accounts.db at project root. Encryption is applied at the *column* level
for sensitive fields (passwords, oauth tokens, behavior traces) via traces.crypto.
"""
from __future__ import annotations
import os
import sqlite3
from pathlib import Path
from typing import Optional

DB_PATH = Path(__file__).parent.parent / "accounts.db"
MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def get_conn(db_path: Optional[Path] = None) -> sqlite3.Connection:
    path = db_path or DB_PATH
    conn = sqlite3.connect(path, isolation_level=None)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.row_factory = sqlite3.Row
    return conn


def run_migrations(db_path: Optional[Path] = None) -> None:
    """Apply all .sql files in migrations/ in order. Idempotent (uses CREATE IF NOT EXISTS)."""
    conn = get_conn(db_path)
    try:
        files = sorted(MIGRATIONS_DIR.glob("*.sql"))
        for f in files:
            sql = f.read_text(encoding="utf-8")
            conn.executescript(sql)
            print(f"-> applied {f.name}")
    finally:
        conn.close()


if __name__ == "__main__":
    run_migrations()
    print(f"-> db ready at {DB_PATH}")
