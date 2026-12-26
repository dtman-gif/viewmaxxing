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

## Still to do

- Review the staged file list and commit only the intended Viewmaxxing files.
- Commit and push Viewmaxxing main, then publish the web `dist` through the
  existing Wrangler Pages path.
- Commit and push only the Maxxtopia release-registry/banner changes and verify
  its main-branch deployment.
- Create standard GitHub Release `v0.1.1` with the NSIS installer, `.sig`, and
  `latest.json`; verify the public latest manifest and installer URL.
- Run the installed v0.1.0 -> v0.1.1 updater canary if the installed v0.1.0
  executable can be located without disturbing another running build.
- Append final live URLs, commit IDs, deployment evidence, and any remaining
  user-owned playback/audio gate to `RESILIENCE.md`.

## Security boundary

Do not touch, print, copy, hash, or commit
`C:\Users\Diggy\.tauri\viewmaxxing.key`. Keep relay allowlists, auth/cookie
stripping, identity checks, bounded retries, fail-closed behavior, and zero
telemetry unchanged.
