# ViewMaxxing desktop playback and updater checkpoint

Date: 2026-12-24
Scope: desktop playback failover, dynamic TV route coverage, local route-attempt diagnostics, and the Tauri v2 updater. The desktop shell, UI polish, persistence, single-instance focus, and catalog-card behavior were not redesigned in this pass.

## Recovered state

- Canonical repository: `C:\Users\Diggy\projects\viewmaxxing`.
- At the time this checkpoint was first written, the checkout remained intentionally very dirty with substantial pre-existing work. No reset, clean, broad staging, unrelated overwrite, push, deployment, or telemetry had been performed. The focused work was then committed locally before the later authorized publication.
- The prior desktop failover/polish work was built locally but had two playback gaps: Bad Boys was intermittent, and the TV server list did not expose a FlixHQ route for Snowfall.

## Changes made

- `src/services/directPlaybackService.ts`
  - Kept slow/unhealthy VidNest/Catflix-style routes at a 5.5-second route budget.
  - Gave FlixHQ and anime routes a 14-second per-route resolution budget, with one automatic retry for transient timeout/upstream/HLS failures. The overall bounded resolution deadline and fail-closed identity checks remain in place.
  - Added local-only per-attempt diagnostics and console debug traces with provider, route, kind, season/episode, elapsed milliseconds, outcome, and the exact failure categories `timeout`, `relay_allowlist_blocked`, `episode_not_found`, `upstream_http_error`, and `hls_manifest_error`.
- `src/services/mediaService.ts`
  - Added a generic `appendTvProviderFallbacks` helper used by the normal TV route path and the Sakamoto-specific path. Snowfall is no longer special-cased: S01E01, S01E02, and other TV series/seasons/episodes generate the same dynamic FlixHQ route shape, e.g. `https://vidnest.fun/tv/71694/1/2?server=flixhq`.
  - Bad Boys still generates `https://vidnest.fun/movie/573435?server=flixhq`.
- `functions/_shared/mediaRelayPolicy.mjs` and `src-tauri/src/lib.rs`
  - Added narrowly scoped FlixHQ rotating CDN admission for `sunN`/`moon` hosts and the signed media path, including FlixHQ's obfuscated HLS segment suffixes. Cookies and authorization headers remain stripped.
  - Added a scoped public-DNS-over-HTTPS fallback for legitimate FlixHQ media hosts when Windows DNS returns a sinkhole address. It rejects private/loopback/link-local addresses and preserves hostname/SNI; it does not weaken the allowlist or auth boundary.
- `scripts/playback_safeguard_contract_test.mjs`
  - Added dynamic assertions for Snowfall S01E01, Snowfall S01E02, and The Originals S02E07 rather than a Snowfall-only route check.
- `src/services/desktopUpdater.ts`, `src/components/DesktopUpdatePrompt.tsx`, `src/App.tsx`
  - Added a native-only signed updater check and an in-app install/relaunch prompt. A missing GitHub `latest.json` is a quiet local debug breadcrumb, not a player error.
- `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`, and `src-tauri/capabilities/default.json`
  - Added `tauri-plugin-updater` and `tauri-plugin-process`, the public signing key, the GitHub Releases endpoint, signed NSIS artifact generation, and `process:allow-restart` for relaunch.

## Root-cause trace

- The TV execution path is now proven as catalog click -> `getServersForItem` -> `vidnest-flixhq` -> `/tv/71694/1/1?server=flixhq` -> FlixHQ adapter -> `ss-cf.*.workers.dev` HLS master -> local Rust relay -> signed CDN child playlists/segments.
- The Snowfall omission was in server-list generation: the TV list contained VidNest and Blue VOD but no FlixHQ entry, so the desktop route could never select it. That is fixed and covered by the contract test.
- A separate relay probe showed the FlixHQ allowlist was not rejecting the admitted signed path; Windows DNS was resolving `sun1.warmsquare.top` to `0.0.0.0`. The scoped DNS fallback fixed that transport failure without broadening media admission.

## Verification

- Passed: `node scripts/playback_safeguard_contract_test.mjs`, `npm run build`, `npx tsc --noEmit`, `cargo check`, and `npm run desktop:build`.
- `npm install` reported 8 audit findings in the existing dependency graph (4 moderate, 3 high, 1 critical); no automatic audit fix was run.
- Release artifacts:
  - `C:\Users\Diggy\projects\viewmaxxing\src-tauri\target\release\viewmaxxing.exe`
  - `C:\Users\Diggy\projects\viewmaxxing\src-tauri\target\release\bundle\nsis\Viewmaxxing_0.1.0_x64-setup.exe`
  - `C:\Users\Diggy\projects\viewmaxxing\src-tauri\target\release\bundle\nsis\Viewmaxxing_0.1.0_x64-setup.exe.sig`
  - `C:\Users\Diggy\projects\viewmaxxing\work\viewmaxxing-latest-v0.1.0.json` is the local `latest.json` upload template; it is not a published release.
- The updater private key is outside the repository at `C:\Users\Diggy\.tauri\viewmaxxing.key`; its public key is at `C:\Users\Diggy\.tauri\viewmaxxing.key.pub`. Neither the private key nor a password is in the repository.
- At the time this pre-publication section was written, no production deployment, GitHub Release, or push had been performed; see `Publication completed` below for the current state.

## Native canary evidence from the rebuilt EXE

- Bad Boys: Ride or Die: the final packaged EXE passed two consecutive fresh player sessions on active `FlixHQ · English audio` with real frames. The first session showed about 1:29:30 / 1:55:59, sought to 1:00:00, and advanced to about 1:00:02 on a different frame. The second session also rendered a real frame at about 1:01:58 / 1:55:59. Existing local watch history explains why fresh sessions resumed away from zero.
- Snowfall S01E01: the rebuilt player exposed `FlixHQ · English audio`, selected it, rendered an actual frame at about 3:10 / 57:49, and showed a different frame five seconds later while the active route remained FlixHQ. This is native frame and advancing-playhead proof; no route failure was surfaced.
- Black Clover S01E01: the anime details view identified English Dub, the player resolved active `Gogoanime · English audio`, rendered frames, and showed a different frame five seconds later. No regression was observed.
- The machine audio recorder is unsupported in this CUA environment. The player start-volume setting was 50%, but independent audible-output capture remains a user-owned acceptance check and is not claimed as tool-proven here.

## Dynamic TV and updater canary rerun

- The exact rebuilt `viewmaxxing.exe` loaded the catalog with 473 titles (268 movies, 125 TV, 82 anime). Its embedded relay passed `GET http://127.0.0.1:<port>/healthz` with `ok: true`.
- Snowfall S01E02 exposed `VidNest · Original Audio`, `Blue VOD · Clean 1080p`, and `FlixHQ · English Original`; selecting FlixHQ reached the active FlixHQ route, then failed closed after the bounded approved-route checks. This is a runtime/provider failure, not a missing TV route. The UI reported that no playable verified media route remained.
- The Originals S02E07 exposed the same generic FlixHQ route and selected it successfully; it also failed closed after the bounded route checks. This confirms the route logic is dynamic across a second series, but does not pass playback for that title in this environment.
- Fate/stay night (Original 2006) S01E01 recovered from the initial VidNest English-Dub failure to `Gogoanime · English audio`; the rebuilt player showed advancing frames from about `0:52 / 24:13` to `1:02 / 24:13`. The player was muted, so audio remains unproven.
- The local diagnostic object is `window.__VIEWMAXXING_PLAYBACK_DIAGNOSTICS__`; each attempt records provider, elapsed milliseconds, outcome, detail, and one of `timeout`, `relay_allowlist_blocked`, `episode_not_found`, `upstream_http_error`, or `hls_manifest_error`, with a matching `console.debug` trace. The native accessibility surface did not expose that object for the failed Snowfall/Originals runs, so their exact final category is not claimed from UI alone.
- Before publication, with no GitHub Release/latest.json published, the exact EXE showed no visible updater prompt or user-facing updater error. The check is caught and logged locally by source design; the published-release update-install canary remains future work.

## Pre-publication state (superseded by the publication section below)

- Implementation and required build gates are complete. Dynamic TV route presence is contract-tested and native-tested on Snowfall S01E02 plus The Originals S02E07; the two TV playback attempts remain runtime failures in this environment.
- Remaining user-owned checks: listen briefly to a successful anime/movie route, and back up `C:\Users\Diggy\.tauri\viewmaxxing.key` securely. A published-release updater canary remains intentionally blocked until a GitHub Release is authorized.
- The requested focused local commit is complete (`Add Tauri v2 desktop app with local relay and multi-route failover`). All unrelated dirty work remains outside that commit. The next acceptance gates are the user-owned audio check, secure backup of the private signing key, and—only after release authorization—a published-update canary.

## Publication completed

- The isolated release commit `7daf5f3` (`Prepare Viewmaxxing Windows desktop beta release`) was pushed to the now-public `dtman-gif/viewmaxxing` `main` branch: `https://github.com/dtman-gif/viewmaxxing`.
- GitHub Release `v0.1.0` is published at `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.0` with the NSIS installer, updater signature, and `latest.json`. All three public asset URLs returned HTTP 200. The published manifest points to the installer and its signature matches the local build.
- The release worktree passed `npm run build`, `npx tsc --noEmit`, `cargo check`, and `npm run desktop:build` before publication. The final installer SHA-256 is `5FECF96509C51F0B9C62807583E641C2C03631A9BC9F6069996C110B3BC8206A`.
- The exact final `viewmaxxing.exe` loaded the native catalog, passed the embedded relay `/healthz` check, and a second launch focused the existing instance so only one release process remained. At version `0.1.0`, no updater prompt or user-facing updater error appeared; a future higher-version release is still needed for a full update-install canary.
- The canonical dirty checkout was not cleaned, reset, broadly staged, or changed by publication. The source continuity update is confined to this isolated release worktree; temporary release-upload helpers remain untracked there and are not part of the public source commit.
- The private updater key remains outside Git at `C:\Users\Diggy\.tauri\viewmaxxing.key`; its local backup is `C:\Users\Diggy\.tauri\backups\viewmaxxing\viewmaxxing.key`. Never publish either file or its password.
- Remaining beta gates are user-owned audio/output confirmation, installation from the public NSIS link, and a future `v0.1.1` updater canary. Snowfall S01E02 and The Originals S02E07 expose the generic FlixHQ route but still failed closed at runtime in the observed canary; this is a provider/runtime limitation, not a title-specific route omission. Separate Authenticode signing remains optional future work to remove the Windows SmartScreen “Unknown publisher” warning.
