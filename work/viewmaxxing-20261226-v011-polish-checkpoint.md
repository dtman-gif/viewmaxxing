# Viewmaxxing v0.1.1 polish checkpoint - 2026-12-26

## Scope

Prepare the Windows beta polish release in the isolated worktree
`C:\Users\Diggy\projects\_release-viewmaxxing-v011` and the matching
Maxxtopia CTA worktree. The canonical repositories remain untouched and
dirty-state preservation is mandatory.

## Implemented

- Added a collapsed-by-default local playback diagnostics panel to the player
  error overlay. It reads the existing in-process diagnostics object, exposes
  only provider label, elapsed milliseconds, outcome, and one of the five
  allowlisted failure categories, and copies only that sanitized metadata.
- Added the playback-diagnostics custom event so the panel updates without
  DevTools while keeping the data local and telemetry-free.
- Added a native-only header version badge and manual Check for updates action.
  The existing signed startup updater prompt now accepts that manual result.
- Added a web-only dismissible Windows beta banner; Tauri runtime detection
  keeps it out of the packaged desktop app.
- Bumped the web, Rust package, and Tauri versions to 0.1.1.
- Added explicit current-user NSIS Start Menu/Desktop shortcut hooks using the
  packaged executable icon and cleanup hooks for uninstall.
- Updated the Maxxtopia desktop release registry and beta copy to v0.1.1.
- Added `scripts/tauri_updater_manifest.mjs` for reproducible public manifest
  generation from the generated `.sig` artifact.

## Verification so far

- `npm ci`: passed.
- `npx tsc --noEmit`: passed.
- `npm run build`: passed, including catalog, relay, safeguard, canary, API,
  provider, and policy contract tests.
- Explicit safeguard, relay, catalog, anime, canary, API-boundary, and
  watch-provider contracts: passed.
- `cargo check --manifest-path src-tauri/Cargo.toml`: passed.
- `npm run desktop:build`: passed with the updater key supplied to Tauri only
  through its path environment variable; no key contents were opened, printed,
  copied, hashed, or committed.
- Local artifacts:
  `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.1_x64-setup.exe`,
  matching `.sig`, and `latest.json`.
- Full playback audit intentionally paused on one provider-blocked title with
  32,630 rows pending; it is not being called a complete catalog pass.

## Completed and current state

- Viewmaxxing source commit `a2aed87` was pushed to `dtman-gif/viewmaxxing`
  `main`.
- The isolated web build was deployed through the existing Wrangler Pages path;
  `https://view.maxxtopia.com/` returned HTTP 200 and its live bundle contains
  the beta-banner marker, canonical download CTA, and v0.1.1 release version.
- Maxxtopia CTA commit `3314054` was pushed to `MaxxTopia/maxxtopia` `main`.
  GitHub Actions deployment run `51875625813` completed successfully, and the
  live `/viewmaxxing/` page points to the v0.1.1 installer without the old
  v0.1.0 URL.
- Standard, non-prerelease GitHub Release `v0.1.1` is live at
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.1` with exactly
  the NSIS installer, its `.sig`, and `latest.json` assets. The public manifest
  returned HTTP 200 with version `0.1.1`, a matching installer URL, and a
  non-empty updater signature; the installer URL returned HTTP 200.
- The installed v0.1.0 app was restarted, offered the signed v0.1.1 update, and
  completed the user-confirmed install. The relaunched installed executable
  reports ProductVersion/FileVersion `0.1.1`, loaded the catalog, and the
  manual updater check returned `Up to date`.
- `RESILIENCE.md` has the final publication and updater evidence, including the
  remaining playback acceptance boundary.

## Remaining acceptance boundary

- The full playback audit remains fail-closed on a provider-blocked Re:ZERO
  row with 32,630 rows pending. This is not a source or packaging failure, but
  it means the audit is not a complete catalog proof.
- Post-update native playback/audio proof for Bad Boys, Snowfall, and Black
  Clover remains a user-owned canary when desired. The prior v0.1.0 canary
  evidence is recorded in `RESILIENCE.md`; the updater test itself proved the
  installed-app release loop, not every media route.

## Security boundary

Do not touch, print, copy, hash, or commit
`C:\Users\Diggy\.tauri\viewmaxxing.key`. Keep relay allowlists, auth/cookie
stripping, identity checks, bounded retries, fail-closed behavior, and zero
telemetry unchanged.
