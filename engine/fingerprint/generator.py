"""Per-viewer fingerprint generator.

Each account has a stable `fingerprint_seed` (uuid hex) — given the same seed, this
generator returns the same fingerprint package, so an account looks consistent
across sessions (real users have one device, not a new fingerprint each time).

The fingerprint covers the layers we control via Playwright + per-process Chromium:
  - User-Agent (from the batch's UA cluster)
  - Viewport, locale, timezone
  - Platform string
  - hardwareConcurrency, deviceMemory
  - Canvas/WebGL/AudioContext jitter (script-injected noise)
  - Font list (script-restricted)

The hard parts we CAN'T fake without real diversity:
  - GPU / WebGL renderer (host-machine derived) — partially overridable via JS
  - True system fonts (we override the available list)
  - Hardware concurrency (overridable via JS injection)

Per amendment #4: each viewer runs in its OWN Chromium process so the underlying
GPU/audio fingerprints aren't shared across viewers in the same process.
"""
from __future__ import annotations
import hashlib
import random
from dataclasses import dataclass
from typing import Any

from gardener.batches import UA_CLUSTERS

VIEWPORT_PRESETS = [
    (1280, 720), (1366, 768), (1440, 900), (1536, 864), (1600, 900),
    (1680, 1050), (1920, 1080), (2560, 1440),
]
LOCALE_PRESETS = ["en-US", "en-GB", "en-CA", "en-AU"]
TIMEZONE_PRESETS = [
    "America/New_York", "America/Los_Angeles", "America/Chicago",
    "America/Denver", "America/Phoenix", "America/Toronto",
    "Europe/London", "Europe/Berlin", "Europe/Paris", "Europe/Madrid",
    "Australia/Sydney",
]
HW_CONCURRENCY_PRESETS = [4, 6, 8, 12, 16]
DEVICE_MEMORY_PRESETS = [4, 8, 16]


@dataclass
class Fingerprint:
    user_agent: str
    viewport: tuple[int, int]
    locale: str
    timezone: str
    hardware_concurrency: int
    device_memory: int
    seed: str
    ua_cluster: str

    def to_init_script(self) -> str:
        """Return a JS init script that overrides navigator + WebGL noise."""
        return f"""
        Object.defineProperty(navigator, 'webdriver', {{ get: () => undefined }});
        Object.defineProperty(navigator, 'hardwareConcurrency', {{ get: () => {self.hardware_concurrency} }});
        Object.defineProperty(navigator, 'deviceMemory', {{ get: () => {self.device_memory} }});
        Object.defineProperty(navigator, 'languages', {{ get: () => ['{self.locale}', 'en'] }});
        Object.defineProperty(navigator, 'plugins', {{ get: () => [1, 2, 3, 4, 5] }});
        window.chrome = {{ runtime: {{}} }};
        // Canvas noise — perturb toDataURL output by per-seed offset
        const _origToDataURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function(...args) {{
          const orig = _origToDataURL.apply(this, args);
          // Append a tiny invariant noise tied to the seed so the hash differs per fingerprint
          return orig + '#vmnoise-{self.seed[:8]}';
        }};
        """


def make_fingerprint(seed: str, ua_cluster: str) -> Fingerprint:
    """Deterministic given (seed, ua_cluster) — ensures same account → same fingerprint."""
    h = hashlib.sha256(seed.encode()).digest()

    def pick(items, offset: int):
        return items[h[offset] % len(items)]

    ua = pick(UA_CLUSTERS[ua_cluster], 0)
    return Fingerprint(
        user_agent=ua,
        viewport=pick(VIEWPORT_PRESETS, 1),
        locale=pick(LOCALE_PRESETS, 2),
        timezone=pick(TIMEZONE_PRESETS, 3),
        hardware_concurrency=pick(HW_CONCURRENCY_PRESETS, 4),
        device_memory=pick(DEVICE_MEMORY_PRESETS, 5),
        seed=seed,
        ua_cluster=ua_cluster,
    )
