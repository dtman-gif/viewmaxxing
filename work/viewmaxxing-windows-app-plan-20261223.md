# Viewmaxxing Windows App plan

Date: 2026-12-23
Status: local Tauri implementation, signed artifacts, and native canary complete; focused commit is local only; no release published

## Recommendation

A Windows client is the right third delivery path for Viewmaxxing if its purpose is
to give the user's own machine a first-party playback path for sources we are
authorized to use. It can remove the shared Cloudflare Pages egress problem for
that client. It cannot make an unavailable upstream healthy, defeat a provider's
access controls, or guarantee that every catalog title has a working source.

The app must be a real native-network client, not an EXE that only opens
`https://view.maxxtopia.com`. A wrapper would keep the same browser CORS and
Cloudflare route failure and would not solve the problem that motivated this
project.

No Gemini prompt is needed for the first implementation. The existing source,
allowlist, playback admission checks, and prior canary evidence are better
requirements than a generated greenfield prompt. A second opinion can be useful
after the first vertical slice exists, but it should review this boundary rather
than replace it.

## Current recovered state

- Web app: `C:\Users\Diggy\projects\viewmaxxing`, Vite/React/TypeScript.
- Public product page: `C:\Users\Diggy\projects\maxxtopia`.
- Web app has a strict shared media host/path policy, identity/language/duration
  gates, bounded retries, provider cooldowns, and a standalone Node relay.
- `relay-server/` exists, but the VPS, DNS, TLS, Pages environment variable, and
  production canary are not complete.
- `src-tauri/` now contains the Tauri 2 Windows target, a native Rust loopback
  relay, runtime commands, Windows metadata, and an NSIS bundle configuration.
- There is no Windows installer URL in the release registry.
- The Maxxtopia Viewmaxxing page now has a local third CTA, `Join the Windows App
  beta`, which points to the existing Discord invite and truthfully says the
  installer is pending native playback proof. It is not deployed by this task.
- Existing worktrees contain unrelated dirty and untracked work. Do not clean,
  reset, broad-stage, or reformat those changes.

## Implemented locally in this session

- Added `npm run desktop:dev` and `npm run desktop:build` without changing the
  existing web build command.
- Added `src/services/desktopBridge.ts`. Tauri uses runtime-provided
  `127.0.0.1` resolver and media-relay URLs; browser builds keep the existing
  `VITE_RELAY_BASE_URL` and `/api/vidnest` defaults.
- Added the Rust service in `src-tauri/src/lib.rs`. It binds only to
  `127.0.0.1:0`, mirrors the existing approved host/path policy, strips cookie
  and authorization headers, rejects unknown origins/sources, rewrites only
  approved HLS child URLs, and streams upstream bytes without buffering full
  segments. It exposes `/healthz`, resolver paths, and `/api/vidnest/stream`.
- Added native fullscreen synchronization. The web fullscreen behavior is
  unchanged; Tauri also synchronizes the native window when the player enters
  or exits fullscreen.
- Configured a dark 1280x800 Windows window with a 960x600 minimum, Viewmaxxing
  title, generated app icons, no desktop telemetry, and an NSIS installer.
- Added synchronous runtime-info cleanup on Tauri exit so the current relay
  diagnostic file is removed even if the async server task is not given time to
  finish its graceful shutdown.

## Verification evidence

- Preflight passed: Rust 1.99.0, Cargo 1.99.0, the
  `x86_64-pc-windows-msvc` target, Visual Studio Build Tools 2022/MSVC 14.44,
  and Windows SDK 10.0.26100.0 are installed.
- `npm run build` passed, including the existing catalog, relay, provider,
  security, native-canary, and TypeScript contract checks; Vite production
  output was generated successfully. The existing large-chunk warning remains
  informational.
- `cargo fmt --all -- --check` and `cargo check` passed.
- `npm run desktop:build` passed and produced:
  `src-tauri/target/release/viewmaxxing.exe` and
  `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.0_x64-setup.exe`.
- The rebuilt EXE launched cleanly. Its embedded health endpoint returned HTTP
  200 on an ephemeral `127.0.0.1` port and reported `ok: true`; the desktop UI
  loaded the full catalog in the native window.
- A real native canary played Black Clover S1E1: frames rendered, duration was
  23:51, and the media playhead advanced from about 47 seconds to beyond 117
  seconds. Native fullscreen entry and Escape-based exit were both observed.
  The player exposed the audio control and was in Sound-on state, but no audio
  recording was made, so audible-audio proof is still a release gate.
- Closing the rebuilt EXE removed its process and its current-PID runtime-info
  file. A diagnostic JSON from an earlier pre-cleanup run remains in `%TEMP%`
  (`viewmaxxing-relay-40348.json`); no process or relay uses it.

## Current release boundary

- The build and signed artifacts are local and unpublished. The focused source
  is committed locally; no push, Pages or Maxxtopia deployment was
  performed, and the beta CTA remains local only.
- The installer has not been tested on a clean Windows profile, signed, given a
  checksum/release URL, or promoted to a public download.
- The canary proves one title and native UI/relay behavior, not every title,
  every provider, a 30-second seek/buffer window, or audible audio on every
  machine. Desktop egress removes the shared Pages-IP failure mode but cannot
  repair a dead or unauthorized upstream.

## Proposed product shape

Use Tauri 2 for a Windows x64 client, with the current React UI reused as the
front end. The Rust side is a small first-party playback service; it is not a
general browser and does not accept arbitrary URLs.

### WebView/UI

- Reuse the current catalog, details, episode picker, player controls, language
  selection, account UI, and playback admission state machine.
- Add a desktop capability flag so the UI can request native resolution and a
  local media relay without changing the web deployment.
- Keep the website path unchanged for users who select `Launch PC Web Beta`.

### Native service

- Expose a minimal command surface: `runtime_info`, `resolve_playback`,
  `probe_manifest`, and `local_relay_url`.
- Resolve only the existing approved provider routes and approved host/path
  policy. Do not accept a user-supplied arbitrary URL or provider headers.
- Strip cookies and authorization headers. Forward only the narrow safe headers
  already allowed by `mediaRelayPolicy`.
- Stream with backpressure; never buffer a full segment or full episode.
- Rewrite only approved HLS child playlists and segment URLs to a loopback relay
  bound to `127.0.0.1` on a random local port.
- Keep the existing native duration, identity, audio-language, frame, audio,
  and advancing-playhead checks. A native response is not catalog admission just
  because it returned HTTP 200.
- Fail closed on an unapproved host, path, scheme, redirect, or media type.
- Do not embed provider secrets in the EXE. If an authorized resolver needs a
  secret, keep it on first-party infrastructure and return only a short-lived,
  title-bound result.

### Packaging and updates

- Build a signed Windows x64 NSIS installer once the native canary passes.
- Publish a versioned artifact with SHA-256 and a stable download URL such as
  `https://releases.maxxtopia.com/viewmaxxing/windows/...` only after the release
  is explicitly approved.
- Keep a visible version and support path in the app. The v0.1.0 shell now has
  an opt-in Tauri updater prompt backed by signed GitHub Releases metadata;
  `latest.json` is still unpublished until the installer and rollback path are
  explicitly accepted. The private signing key remains outside the repository.
- Do not add a public download CTA that points to a placeholder or nonexistent
  EXE.

## Implementation phases

1. **Desktop boundary and scaffold**
   - Add `src-tauri/` with Windows metadata, dev/build configuration, and a
     harmless `runtime_info` command.
   - Add a small frontend bridge that is a no-op in web mode and invokes native
     commands only in Tauri mode.
   - Confirm the existing web build remains unchanged.

2. **Native playback vertical slice**
   - Port or generate the existing allowlist into a single auditable Rust policy
     source; keep a contract test against the JS policy so the two cannot drift.
   - Implement the loopback relay and one approved manifest/segment route.
   - Wire one catalog title through native resolve, manifest, segment, duration,
     audio, frame, and playhead checks.

3. **Provider and failure handling**
   - Add bounded route failover with one route at a time, backoff, and local
     cooldowns so the desktop app does not fan out probes or amplify rate limits.
   - Preserve the existing red temporary-status behavior for genuinely failed
     titles; never turn a failed route into a fake playable card.
   - Add readable errors for upstream outage, decoder incompatibility, and
     authorization/policy rejection.

4. **Windows release candidate**
   - Build the NSIS installer on Windows.
   - Install on a clean Windows profile, launch without a terminal, play a movie
     and an episodic title, seek, pause/resume, switch audio/subtitles, and close
     cleanly.
   - Capture the exact route, manifest status, segment status, duration, rendered
     frames, audio state, currentTime delta, and buffered range.

5. **Public CTA and release**
   - Replace the beta CTA with the signed installer URL in the Maxxtopia release
     registry.
   - Add the checksum and release notes.
   - Deploy the Maxxtopia page only after the artifact exists and the canary is
     green. This step needs explicit publish approval.

## Release gates

The first installer is not ready until all of these are true:

- The app is a real Windows executable/installer, not a web shortcut.
- The resolver and media requests originate from the user's machine or an owned
  first-party endpoint, not the Pages Worker shared egress.
- A real browser/WebView canary gets a 200 manifest and 200 media segments.
- `duration` is finite, frames render, audio plays, and `currentTime` advances
  for at least 30 seconds through a seek and a buffer window.
- The app rejects an unapproved source and does not forward cookies or auth.
- No popup, redirect, ad-bearing iframe, or arbitrary navigation is introduced.
- The web app still builds and its existing contract/audit tests pass.
- The installer installs, launches, uninstalls, and leaves no running relay.
- The exact artifact URL and SHA-256 are known before the Maxxtopia CTA changes
  from beta to download.

## Known limits

This removes one specific failure mode: a shared Cloudflare Pages egress IP being
rate-limited or blocked. It does not solve an upstream provider returning 503/504
to every IP, an expired source, a missing authorized route, or a codec the local
machine cannot decode. Those cases still need a legitimate alternate route or a
catalog status change.

## Best next action

Run the longer release-candidate canary on this machine (including a seek,
buffer window, and an actual audio capture), then install the NSIS bundle in a
clean Windows profile. If those gates pass, code-sign the installer, compute
its SHA-256, and ask for explicit approval before publishing the artifact or
changing the Maxxtopia CTA from beta to download. Do not deploy or publish from
this local milestone.

## Desktop availability gate repair - 2026-12-23 Pacific

- Scope: remove false `Temporarily unavailable` catalog states in the Tauri
  build while preserving all existing security and media allowlists.
- Source cause: desktop provider health was fetched from the Tauri page origin
  instead of the embedded loopback relay. A missing or stale browser health
  snapshot could therefore activate the shared browse-only gate for unrelated
  titles. The catalog details and episode picker were only reflecting that
  shared boolean; their separate pending, offline, upcoming, and explicit
  unavailable metadata guards remain fail-closed.
- Implemented: loopback provider-health URL derivation/validation in
  `src/services/desktopBridge.ts`; desktop-only local health initialization and
  browser-cache isolation in `src/services/providerHealthService.ts`; a local
  advisory `/api/provider-health` response in `src-tauri/src/lib.rs`; and a
  Tauri-only bypass of the shared Pages health gate in `src/App.tsx`. Native
  selected-route admission and media/identity/duration/codec/playhead checks
  remain authoritative. The native resolver already scopes cooldowns by the
  exact title/season/episode route.
- Verification: TypeScript, Rust, full web build/audits, and the Tauri release
  build passed. The rebuilt EXE is
  `src-tauri/target/release/viewmaxxing.exe`; it launched cleanly and served
  HTTP 200 from its ephemeral loopback `/healthz` and `/api/provider-health`
  endpoints. In the running app, Snowfall showed Play controls for all Season 1
  episodes, proving the former global gate was removed.
- Remaining proof: Snowfall's actual VidNest route timed out; the approved Blue
  VOD fallback did not produce a stream during the local canary. There is no
  honest manifest/segment/currentTime/audio proof for that title from this
  run. This build fixes the desktop availability classification, not an
  upstream provider outage. No commit, push, Pages deploy, or public release
  was performed. The EXE is still open locally for Diggy to test.
