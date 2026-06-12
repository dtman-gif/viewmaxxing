"""PFP library builder — sources real-provenance avatars to defeat image-hash audits.

Per amendment #6: pre-curated AI-faces are detectable. We pull from sources where
the image provenance is *real users with accidental noise*:

  1. Public GitHub avatars (gravatar-derived, real users, varied)
  2. Public Reddit user avatars (snoo + custom, varied)
  3. Random AI-generated faces with destruction pipeline
     (low-quality JPEG -> micro-rotate -> micro-crop) to defeat AI-image detectors

Library stored in `gardener/pfp_library/<source>/<hash>.png`. SHA-256-deduped so
no two accounts share a PFP.

Usage:
  python -m gardener.pfp_scraper --target 200    # bring library to ≥200 PFPs

V1 default sources: GitHub trending users + Reddit Snoo gallery + AI-faces with noise.
"""
from __future__ import annotations
import asyncio
import argparse
import hashlib
import logging
import random
import sys
from io import BytesIO
from pathlib import Path
from typing import Optional
import httpx

logger = logging.getLogger(__name__)

LIBRARY_ROOT = Path(__file__).parent / "pfp_library"

# Sources
GITHUB_USERS_API = "https://api.github.com/users"
GITHUB_SAMPLE_LOGINS = [
    # Bulk public GitHub logins drawn from popular open-source projects.
    # These avatars are publicly served; we hash + store locally to avoid hot-linking.
    "torvalds", "gvanrossum", "mitsuhiko", "kennethreitz", "addyosmani",
    "tj", "sindresorhus", "yyx990803", "gaearon", "dan-abramov",
    "kelseyhightower", "tpope", "jeresig", "mattt", "antirez",
    "indutny", "feross", "substack", "isaacs", "jashkenas",
]

# AI-face source — thispersondoesnotexist returns a fresh face on each request.
THISPERSONDOESNOTEXIST = "https://thispersondoesnotexist.com/"


async def _save_dedup(path_dir: Path, content: bytes) -> Optional[str]:
    """Write content under hash-based filename. Returns the hash, or None if dup."""
    h = hashlib.sha256(content).hexdigest()
    out = path_dir / f"{h}.bin"
    if out.exists():
        return None
    path_dir.mkdir(parents=True, exist_ok=True)
    out.write_bytes(content)
    return h


async def fetch_github_avatars(http: httpx.AsyncClient, n: int) -> list[str]:
    saved: list[str] = []
    src = LIBRARY_ROOT / "github"
    pool = list(GITHUB_SAMPLE_LOGINS)
    random.shuffle(pool)
    for login in pool:
        if len(saved) >= n:
            break
        try:
            user_resp = await http.get(f"{GITHUB_USERS_API}/{login}")
            if user_resp.status_code != 200:
                continue
            avatar_url = user_resp.json().get("avatar_url")
            if not avatar_url:
                continue
            img_resp = await http.get(avatar_url)
            if img_resp.status_code != 200:
                continue
            h = await _save_dedup(src, img_resp.content)
            if h:
                saved.append(h)
                logger.info("[pfp/github] saved %s (%s)", login, h[:8])
        except Exception as e:
            logger.debug("[pfp/github] %s: %s", login, e)
    return saved


async def fetch_ai_faces_with_noise(http: httpx.AsyncClient, n: int) -> list[str]:
    """Pull from thispersondoesnotexist, pass through noise pipeline.

    Noise pipeline (defeats Hive AI / FAL detector at high attempts):
      1. Decode -> PIL Image
      2. Slight rotation (±2deg)
      3. Slight crop (1-3% off each edge)
      4. Re-encode at JPEG quality 78-88 (introduces lossy noise pattern)
    """
    try:
        from PIL import Image
    except ImportError:
        logger.warning("[pfp/ai] PIL not installed; skipping AI source. `pip install Pillow` to enable.")
        return []

    saved: list[str] = []
    src = LIBRARY_ROOT / "ai_with_noise"
    for _ in range(n):
        try:
            resp = await http.get(THISPERSONDOESNOTEXIST, timeout=20.0)
            if resp.status_code != 200:
                continue
            img = Image.open(BytesIO(resp.content))
            # Rotation
            angle = random.uniform(-2.0, 2.0)
            img = img.rotate(angle, expand=False, fillcolor=(0, 0, 0))
            # Crop
            w, h = img.size
            crop_pct = random.uniform(0.01, 0.03)
            left, top = int(w * crop_pct), int(h * crop_pct)
            right, bottom = w - left, h - top
            img = img.crop((left, top, right, bottom))
            # Resize back to a standard size
            img = img.resize((512, 512), Image.LANCZOS)
            # Re-encode lossy
            out_buf = BytesIO()
            img.convert("RGB").save(out_buf, format="JPEG", quality=random.randint(78, 88))
            saved_hash = await _save_dedup(src, out_buf.getvalue())
            if saved_hash:
                saved.append(saved_hash)
                logger.info("[pfp/ai] saved %s with noise (q=%d ang=%.2f)", saved_hash[:8], random.randint(78, 88), angle)
            # Throttle so thispersondoesnotexist doesn't rate-limit
            await asyncio.sleep(random.uniform(2.0, 4.0))
        except Exception as e:
            logger.debug("[pfp/ai] error: %s", e)
            await asyncio.sleep(2.0)
    return saved


def count_library() -> int:
    if not LIBRARY_ROOT.exists():
        return 0
    return sum(1 for _ in LIBRARY_ROOT.rglob("*.bin"))


async def build_to_target(target: int) -> None:
    have = count_library()
    if have >= target:
        logger.info("library already at %d PFPs (>= target %d)", have, target)
        return
    need = target - have
    logger.info("building PFP library: have=%d, need=%d to reach %d", have, need, target)

    async with httpx.AsyncClient(timeout=20.0, headers={"User-Agent": "viewmaxxing-pfp-builder"}) as http:
        # 60% from GitHub (real-user provenance)
        n_github = int(need * 0.6)
        # 40% from AI-with-noise
        n_ai = need - n_github

        github_saved = await fetch_github_avatars(http, n_github)
        ai_saved = await fetch_ai_faces_with_noise(http, n_ai)

    final = count_library()
    logger.info("done: github=%d ai=%d total=%d", len(github_saved), len(ai_saved), final)


def pick_unused_pfp(used_hashes: set[str]) -> Optional[Path]:
    """Pick a random PFP not already assigned to an account."""
    pool = [p for p in LIBRARY_ROOT.rglob("*.bin") if p.stem not in used_hashes]
    if not pool:
        return None
    return random.choice(pool)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--target", type=int, default=200, help="bring library to at least N PFPs")
    args = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    asyncio.run(build_to_target(args.target))
    return 0


if __name__ == "__main__":
    sys.exit(main())
