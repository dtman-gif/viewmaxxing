# Viewmaxxing v0.1.8 checkpoint

## Scope

Implement the authorized v0.1.8 identity, optional Stremio-compatible addon, pinned provider-config, desktop local-library, contract-test, release, and installed-updater work in the isolated worktree only.

## Decisions

- The existing native `DirectPlayback` path remains the only player; addon streams are admitted as direct HTTP(S) media and never enter the Rust provider relay.
- Addon storage defaults to `[]`; manifests and streams are validated at runtime, with no bundled addon URL.
- Local files are selected through the Tauri dialog, registered by opaque UUID in Rust, and served only by exact UUID loopback routes with Range support.
- Provider config is disabled unless an explicit HTTPS URL is configured; malformed, unknown-provider, unsafe, or stale data falls back to the last valid cache/defaults.
- The signing key remains opaque. The build process may receive signing environment variables, but automation must not open, read, print, copy, or commit the key file.

## Changed

- Added external ID, provider config, addon, and local-library services.
- Added Settings navigation/panel and optional config startup load.
- Added local-file media identity and addon query admission into the existing player.
- Added local-only external attempt diagnostics.
- Added the Tauri dialog permission/plugin, UUID-only local-file registration, exact loopback serving, and bounded Range handling.
- Added v0.1.8 contract tests, the empty provider example, version bumps, and the v0.1.8 continuity entry in `RESILIENCE.md`.

## Verification

- Existing isolated-worktree status/history inspected before edits; pre-existing dirty files and audit artifacts remain unstaged and untouched.
- Official Tauri dialog and Tokio documentation checked through Context7.
- `npm install --package-lock-only --ignore-scripts` succeeded; npm reported four audit findings (two moderate, one high, one critical), and no audit-fix mutation was run.
- `npx tsc --noEmit` passed.
- `npm run audit:v018` passed.
- `npm run build` passed, including the existing catalog, relay, anime, provider-health, safeguard, canary, policy, API-boundary, watch-provider, updater, and v0.1.8 audits.
- `cargo check` passed with no warning.
- `cargo test local_library_tests` passed: one bounded Range/UUID test.
- `npm run desktop:build` produced an unsigned v0.1.8 executable and NSIS installer on the default C: target, then stopped at Tauri signing because `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PATH`, and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` were absent from the process environment. No signing key was accessed.

## Current state

- Source, TypeScript, Vite, Rust, contract, and local native tests are complete in the isolated worktree.
- An unsigned installer exists under the ignored Tauri target directory, but it is not a release artifact and must not be published or installed as the signed update.
- No v0.1.8 commit, push, web deployment, GitHub Release, updater manifest, signed bundle, or installed-app update has been made or claimed.
- The installed v0.1.7 app remains the last verified installed version.

## Blocker and exact next action

Make the already-authorized signing environment available to the Codex process without pasting the private key into chat. Then rerun `npm run desktop:build` with the default C: Cargo target. If signing succeeds, generate and inspect the four updater/release assets, commit only the intended v0.1.8 files, push, deploy the web surface, run live canaries, create the GitHub Release, and update the installed app through its updater. Record each source/build, publication, live, and installed-app gate separately.
