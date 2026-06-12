"""Manual panic-delete script.

Per amendment #9: irreversibly wipes traces, account secrets, and PFP library.
Run only on Twitch C&D, machine compromise, or hand-off scenarios.

Usage:
  python scripts/panic_delete.py --confirm "I MEAN IT"
"""
from __future__ import annotations
import sys
import shutil
import argparse
from pathlib import Path

ROOT = Path(__file__).parent.parent
TARGETS = [
    ROOT / "accounts.db",
    ROOT / "accounts.db-journal",
    ROOT / "accounts.db-wal",
    ROOT / "accounts.db-shm",
    ROOT / "gardener" / "pfp_library",
    ROOT / "fixtures",
    ROOT / "traces" / "data",
]


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--confirm", required=True, help='Must be exactly: I MEAN IT')
    args = p.parse_args()
    if args.confirm != "I MEAN IT":
        print("-> abort: confirm flag did not match exactly")
        return 1

    for t in TARGETS:
        if t.is_dir():
            shutil.rmtree(t, ignore_errors=True)
            print(f"-> rmdir {t}")
        elif t.is_file():
            try:
                t.unlink()
                print(f"-> rm {t}")
            except Exception as e:
                print(f"-> failed to rm {t}: {e}")

    print("-> panic-delete complete. accounts.db gone, secrets gone, traces gone.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
