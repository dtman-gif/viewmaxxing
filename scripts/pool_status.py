"""Quick CLI dump of pool stats."""
from __future__ import annotations
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from db.connection import get_conn, run_migrations
from pool.dispatcher import update_age_buckets


def main() -> int:
    run_migrations()
    conn = get_conn()
    update_age_buckets(conn)

    total = conn.execute("SELECT COUNT(*) FROM vm_accounts").fetchone()[0]
    print(f"-> total accounts: {total}")

    print("\nBy status:")
    for row in conn.execute("SELECT status, COUNT(*) c FROM vm_accounts GROUP BY status").fetchall():
        print(f"   {row['status']:12s} {row['c']}")

    print("\nBy age bucket:")
    for row in conn.execute(
        "SELECT COALESCE(age_bucket,'unknown') b, COUNT(*) c FROM vm_accounts GROUP BY age_bucket"
    ).fetchall():
        print(f"   {row['b']:12s} {row['c']}")

    print("\nBy batch (recent):")
    for row in conn.execute(
        "SELECT id, account_count, created_at, retired_at FROM vm_batches ORDER BY created_at DESC LIMIT 10"
    ).fetchall():
        status = "retired" if row["retired_at"] else "active"
        print(f"   {row['id'][:8]} {row['account_count']:3d} accounts  created={row['created_at'][:10]}  {status}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
