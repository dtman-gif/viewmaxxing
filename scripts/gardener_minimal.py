"""Phase 0 entry point — run nightly to start the calendar clock.

Schedule via Windows Task Scheduler:
  Action:    python C:\\Users\\Diggy\\projects\\viewmaxxing\\scripts\\gardener_minimal.py
  Trigger:   Daily at e.g. 02:00 (or whenever your batch's time_window_utc says)
  Start in:  C:\\Users\\Diggy\\projects\\viewmaxxing

Or run manually tonight to verify:
  cd C:\\Users\\Diggy\\projects\\viewmaxxing
  python -m gardener.factory
"""
import sys
import asyncio
from pathlib import Path

# Make the project root importable
sys.path.insert(0, str(Path(__file__).parent.parent))

from gardener.factory import main

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
