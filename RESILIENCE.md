# Viewmaxxing web resilience

This file records the failure boundaries for the PC web player. It is a release
checklist, not a promise that third-party providers will remain available.

| Risk | Signal | Immediate response | Durable safeguard |
| --- | --- | --- | --- |
| EVERYONE: the primary stream provider changes, rate-limits, or goes down | The player frame does not load, stays on a loader, or has no duration after the normal load window | Keep VidFast as the first current PC choice and let the user retry VidLink as the fallback; remove a mirror from the picker when a repeatable failure is confirmed | Keep the provider list short and manually verified; never treat a provider label as proof of health |
| EVERYONE: a catalog ID or cover drifts to the wrong title | Poster request fails, or the resolved provider/TMDb title does not match the card title | Use the canonical runtime override and remove the bad entry from release | Audit poster HTTP status, title identity, duplicate IDs, and season/episode totals before a release |
| EVERYONE: a mirror injects an ad link or opens a new tab | A new browser tab appears, `window.open` fires, or the frame exposes a known ad destination | Do not offer that mirror; close the player and return to the in-app picker | Keep the single-window guard, neutralize popup APIs, and only expose mirrors that passed the current PC smoke test |
| EVERYONE: a provider refuses the browser frame policy | The frame reports a sandbox/referrer or embedding error | Retry the next verified mirror; do not silently claim playback | Provider-specific sandbox policy is optional and unset for providers that reject sandboxed frames |
| PC-only: a long-lived player changes behavior after startup | Playback begins but later stalls or loses controls | Retry the fallback mirror and capture the title/provider for diagnosis | Keep a human acceptance check for start, duration, controls, fullscreen, and a second episode |
| Release/build drift | The built app does not match the checked catalog or TypeScript fails | Stop the release and keep the last known-good deployment | Run `npm run build`; publish only after a human release decision |

## Recovery order

1. Retry the same title once in the current first-choice mirror.
2. Switch to the next verified mirror in the in-app picker.
3. Remove the failing mirror from the picker and record the evidence.
4. If all mirrors fail, leave an explicit unavailable state and wait for a
   provider or code repair. Do not redirect the user to an arbitrary site.

There is no automatic deploy, push, credential rotation, or remote kill switch
in this local repair. A provider-wide failure requires a new reviewed release.
The catalog runtime layer intentionally preserves the existing generator files
and applies canonical corrections at the app boundary.

## Current verification boundary

The local PC app has been smoke-tested with movie, series, and anime playback,
including a movie fallback, a current Solo Leveling season-two episode, and a
current Rick and Morty episode. This does not prove every future upstream title
or provider will remain healthy after deployment; repeat the smoke test after a
real release.

## Website publish checkpoint (2026-08-03)

- The intended website/catalog/player changes are committed on `main` as `6c67c2b` and pushed to the private `dtman-gif/viewmaxxing` backup repository. Generator scripts and runtime data remain local and uncommitted.
- `npm run build` passed (`tsc` plus Vite production build). The verified bundle was deployed manually to the Cloudflare Pages project `viewmaxxing`.
- The stable [viewmaxxing.pages.dev](https://viewmaxxing.pages.dev) alias now serves the new `index-CYJM3rc9.js` bundle. The deployment-specific URL is [62f17cb0.viewmaxxing.pages.dev](https://62f17cb0.viewmaxxing.pages.dev).
- `viewmaxxing.maxxtopia.com` is now the live custom alias. Cloudflare Pages reports the domain, certificate verification, and HTTP validation as active.
- Static deployment verification confirms the new catalog, VidFast-first/VidLink-fallback routing, and single-window UI markers. A real browser playback smoke test remains the final check for each upstream provider.

## Custom-domain repair checkpoint (2026-08-03)

- Root cause: the Cloudflare Pages project had only its default `viewmaxxing.pages.dev` hostname; the `maxxtopia.com` zone had no `viewmaxxing` DNS record and no Pages custom-domain association.
- Repair: associated `viewmaxxing.maxxtopia.com` with the Pages project and created the proxied CNAME `viewmaxxing.maxxtopia.com` -> `viewmaxxing.pages.dev`, matching the working suite aliases.
- Live verification: Pages domain status `active`; verification and HTTP validation `active`; HTTPS returned 200 and served the expected `index-CYJM3rc9.js` bundle with the current catalog, playback, and single-window markers.
- Recovery: if the alias ever returns a 522 while `pages.dev` works, confirm the Pages custom-domain association first, then confirm the CNAME target before changing proxy state. Do not treat a DNS record alone as sufficient.
