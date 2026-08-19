# Viewmaxxing web resilience

This file records the failure boundaries for the PC web player. It is a release
checklist, not a promise that third-party providers will remain available.

## Release audit checkpoint (2026-08-18)

- The catalog now contains 259 identity-bound titles: 141 movies, 78 series,
  and 40 anime. All 518 poster/backdrop URLs returned an image response in the
  release audit. Search normalizes punctuation and aliases, and an unknown
  query returns an honest empty state instead of fabricating a poster, season
  list, or playback route.
- The visible server pool is intentionally short. Current browser checks found
  playable media and duration on VidNest movie, TV, and AnimePahe routes. The
  old VidLink route returned an unavailable-content screen, VidSrc.pm returned
  no usable media, and 2Embed exposed a sandbox error, so those routes are no
  longer offered. Supah Ninjas exposes only its verified Internet Archive MP4;
  the remaining episodes are still not available from a verified source.
- Anime order is English Dub first and Japanese/Subtitles last when both routes
  are available. A title/season with no verified Dub route does not get a fake
  Dub button; Solo Leveling season 1 currently falls back to the verified
  subtitle route, while season 2 exposes both choices.
- The player now fails closed when a route is missing, blocks `window.open`
  without opening then closing a popup, removes a failed route for the current
  session, and offers reconnect/next-route controls. Iframes remain unsandboxed
  because the tested provider explicitly refuses sandboxed playback; the
  parent still keeps the single-window guard and does not silently redirect.

### Prioritized safeguard backlog

1. **P0:** Re-run the movie, TV, anime-Dub, anime-subtitle, and Supah smoke
   checks after each provider or catalog release. A cross-origin iframe load is
   not proof of playable duration.
2. **P1:** Add a small reviewed provider-status manifest if the static site ever
   needs to retire a provider without a full catalog edit. Until then, the
   release itself is the kill switch: removing a route from `getServersForItem`
   is deterministic and does not depend on a third-party control plane.
3. **P1:** Add a real-device/long-play check for fullscreen, audio-track choice,
   seeking, and next-episode handoff. Desktop browser media readiness does not
   prove Android TV or every network path.

The current release has no remote runtime kill switch or server-side proxy. That
is deliberate: a remote switch would add another dependency and could hide a
provider identity failure. If a provider-wide outage appears, ship a reviewed
static route removal and leave an explicit unavailable state.

| Risk | Signal | Immediate response | Durable safeguard |
| --- | --- | --- | --- |
| EVERYONE: the primary stream provider changes, rate-limits, or goes down | The player frame does not load, stays on a loader, or has no duration after the normal load window | Keep VidNest as the first current PC choice and use the in-player reconnect action; remove a mirror from the picker when a repeatable failure is confirmed | Keep the provider list short and manually verified; never treat a provider label as proof of health |
| EVERYONE: a catalog ID or cover drifts to the wrong title | Poster request fails, or the resolved provider/TMDb title does not match the card title | Use the canonical runtime override and remove the bad entry from release | Audit poster HTTP status, title identity, duplicate IDs, and season/episode totals before a release |
| EVERYONE: a mirror injects an ad link or opens a new tab | A new browser tab appears, `window.open` fires, or the frame exposes a known ad destination | Do not offer that mirror; close the player and return to the in-app picker | Keep the single-window guard, neutralize popup APIs, and only expose mirrors that passed the current PC smoke test |
| EVERYONE: a provider refuses the browser frame policy | The frame reports a sandbox/referrer or embedding error | Retry the next verified mirror; do not silently claim playback | Provider-specific sandbox policy is optional and unset for providers that reject sandboxed frames |
| PC-only: a long-lived player changes behavior after startup | Playback begins but later stalls or loses controls | Use Reconnect once, then remove the provider if the stall repeats and capture the title/provider for diagnosis | Keep a human acceptance check for start, duration, controls, fullscreen, and a second episode; do not claim that iframe load alone proves healthy playback |
| Release/build drift | The built app does not match the checked catalog or TypeScript fails | Stop the release and keep the last known-good deployment | Run `npm run build`; publish only after a human release decision |

## Recovery order

1. Reconnect the same title once in the current first-choice mirror.
2. Switch to the next verified mirror in the in-app picker when one exists.
3. Remove the failing mirror from the picker and record the evidence.
4. If all mirrors fail, leave an explicit unavailable state and wait for a
   provider or code repair. Do not redirect the user to an arbitrary site.

There is no automatic deploy, push, credential rotation, or remote kill switch
in this local repair. A provider-wide failure requires a new reviewed release.
The catalog runtime layer intentionally preserves the existing generator files
and applies canonical corrections at the app boundary.

## Playback and audio hardening checkpoint (2026-08-03)

- The details dialog now aligns tall content from the top of the viewport and
  exposes an accessible `Close details` control, so the X remains visible when
  a title has many episodes.
- Anime items with canonical AniList CDN posters infer their season-one
  AniList ID. Solo Leveling explicitly maps season 1 to `151807` and season 2
  to `176496`. The first eligible route is `English Dub (VidNest)`, followed
  by the original-audio/subtitle VidNest route; an unverified general mirror
  is not shown as a false language option.
- Standard movie and series titles now expose the current verified VidNest
  route. VidLink was removed from the picker after a live browser check showed
  its player shell but no playable duration; users get a reconnect action
  instead of a known dead mirror. VidNest's native movie and TV routes passed
  live direct-browser start-and-duration checks.
- The player removes unnecessary backdrop compositing, keeps the iframe eager,
  keys source changes cleanly, preserves the provider origin for signed media
  requests, and offers an explicit reconnect control.
- Local verification passed `npm run build`. Browser verification passed the
  visible details close control, Solo Leveling season-two route
  `https://vidnest.fun/anime/176496/1/dub`, English-Dub and subtitle choices,
  and non-fullscreen playback advancing from about 2.49 to 7.04 seconds over a
  4.5-second observation window.
- Before the route change, Dune Part Two's VidFast movie stream stopped
  advancing at about 5.8 seconds and VidLink did not start. The final local
  app-iframe check uses VidNest instead: Dune's playhead advanced from about
  70.64 to 75.82 seconds across six one-second samples with readyState 4, and
  Rick and Morty advanced from about 7.20 to 11.23 seconds with readyState 4.
- The third-party provider can still change after release, so the live custom
  domain needs the same browser check after publication. No web push or
  deployment was performed from this pass.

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

## Episode-title enrichment checkpoint (2026-08-03)

- Added best-effort episode-name enrichment for series and anime details. The
  PC app consults TVMaze for conventional series listings and combines it with
  AniList streaming-episode metadata for anime, while keeping the catalog
  usable with an explicit `Episode N` fallback when upstream metadata is
  missing.
- Resolved episode titles now appear in the season/episode picker, the player
  header, and watch history. The player also resolves the title from the
  selected season when a caller only supplies season and episode numbers.
- Local browser smoke checks showed Solo Leveling season 1 names from `I'm
  Used to It` onward, Solo Leveling season 2 names, and Rick and Morty names;
  playback headers carried the selected episode title.
- `npm run build` passed again after the metadata service was included. This
  checkpoint is local and unpublished; upstream metadata and provider health
  still require the normal post-release browser check.

## Custom-domain repair checkpoint (2026-08-03)

- Root cause: the Cloudflare Pages project had only its default `viewmaxxing.pages.dev` hostname; the `maxxtopia.com` zone had no `viewmaxxing` DNS record and no Pages custom-domain association.
- Repair: associated `viewmaxxing.maxxtopia.com` with the Pages project and created the proxied CNAME `viewmaxxing.maxxtopia.com` -> `viewmaxxing.pages.dev`, matching the working suite aliases.
- Live verification: Pages domain status `active`; verification and HTTP validation `active`; HTTPS returned 200 and served the expected `index-CYJM3rc9.js` bundle with the current catalog, playback, and single-window markers.
- Recovery: if the alias ever returns a 522 while `pages.dev` works, confirm the Pages custom-domain association first, then confirm the CNAME target before changing proxy state. Do not treat a DNS record alone as sufficient.

## Website live release checkpoint (2026-08-03)

- The episode-title enrichment and playback-flow changes are committed as
  `39c251c` and pushed to `main`.
- The production bundle was deployed to the Cloudflare Pages project
  `viewmaxxing` at `https://9b76f85b.viewmaxxing.pages.dev`.
- HTTP checks returned 200 for the deployment URL, `https://viewmaxxing.pages.dev`,
  and `https://viewmaxxing.maxxtopia.com`.
- A live browser smoke test opened Solo Leveling, showed Season 1 (12 Eps) and
  Season 2 (13 Eps) with named episodes, and opened a Season 2 English-Dub
  route at `https://vidnest.fun/anime/176496/1/dub`. The tested flow stayed in
  one browser tab. This confirms the shipped path, not the permanent health of
  every third-party provider or future title.
