# Viewmaxxing checkpoint - 2026-10-27

## Scope

- Remove the Official Availability box from title details.
- Repair playback after the shared VidNest resolver began returning encrypted v2 payloads that the old client key could not decrypt.
- Keep Blue VOD fail-closed: it is the `lamda` / `ophim` VidNest route and is not an independent provider network.

## Recovered state

- Canonical checkout: `C:\Users\Diggy\projects\viewmaxxing`.
- Branch: `main`, initially aligned with `origin/main` at `aeb13bd`.
- The checkout contains substantial pre-existing dirty catalog, provider-health, admission, and continuity work. Do not reset, clean, rebase, or broadly stage it.
- The live health endpoint was returning a page-level `vidnest-resolver-egress` incident with all approved routes suppressed.
- Re:Zero IDs and season/cour mappings were already correct; the failure was upstream protocol/decryption, not catalog identity.

## Decisions

- Use the current VidNest player-bundle secret as the primary v2 AES-GCM key.
- Retain the immediately previous key as a bounded compatibility fallback for staggered upstream rollout.
- Preserve the existing provider allowlist, native identity/duration/playhead gates, and page-level fail-closed behavior.
- Do not promote a MegaVid/AniWave URL based only on HTTP 200; it still needs the existing native media evidence.
- Keep English dub as the default and automatic recovery mode for certified anime routes; subtitle mode is an explicit user choice only.
- Do not cross-fallback an anime dub/sub route into a TMDB TV route, because a valid episode from that route can still have the wrong language.

## Files changed in this phase

- `functions/_shared/vidnestCrypto.ts`: current and previous VidNest v2 keys with ordered fallback.
- `src/services/directPlaybackService.ts`: browser fallback uses the same ordered key set.
- `src/services/mediaService.ts`: added a testable audio-preserving automatic fallback selector.
- `src/components/VideoPlayerModal.tsx`: automatic failure recovery now stays in the active audio mode; manual route switching remains available; direct routes receive a longer native warm-up window and the active route remains visible while it is retryable.
- `scripts/playback_safeguard_contract_test.mjs`: locks English-dub-first ordering and prevents silent dub-to-sub recovery.
- Earlier in this task, `src/components/MediaDetailsModal.tsx` had the uncommitted Official Availability UI/state/effect removed; its other pre-existing playback/admission changes remain untouched.
- Earlier in this task, `functions/api/vidnest/[[path]].ts` tries the independently scoped Gogo/MegaVid fallback before the shared incident gate.

## Verification performed

- Direct live request to `new.vidnest.fun/hianime/anime/21355/1/dub/hd-2` returned HTTP 200, `v:2`, matching nonce.
- The current VidNest key decrypted that payload and produced an HLS source; the previous key failed authentication.
- The returned anime CDN host is already on the repository's approved anime media allowlist.
- `git diff --check`, `provider_relay_contract_test.mjs`, and `api_boundary_contract_test.mjs` passed before this key patch.
- `npm run build` passed all repository contract checks, TypeScript, and the Vite production build after the English-priority patch.
- Commit `e4965ee` was pushed to `origin/main`; Wrangler deployed `dist` to `https://a46e730c.viewmaxxing.pages.dev`.
- `https://view.maxxtopia.com/?release=e4965ee` returned HTTP 200, and every live JavaScript asset matched the local deployed bundle. The live bundle contains no Official Availability UI text and no legacy anime-to-TMDB-TV fallback.
- Commit `8a9c3bb` was pushed to `origin/main`; Wrangler deployed the follow-up player warm-up/visibility fix to `https://5db828e4.viewmaxxing.pages.dev`.
- `https://view.maxxtopia.com/?release=8a9c3bb` returned HTTP 200. The live app shows `VidNest · English Dub` selected, `VidNest · Japanese / Subtitles` as the alternate, and `English audio · CC off by default`.
- Live browser canary after `8a9c3bb`: Re:Zero S1E1 loaded through the same-origin VidNest relay, native media was `readyState=4`, `paused=false`, and error-free, and the playhead advanced from `40.73s` to `42.05s`. This proves native advancement and the selected English-dub route; it does not independently transcribe the spoken track.

## Unresolved risks / user-owed tests

- Production provider-health still reports a partial shared VidNest edge incident (`vidnest-resolver-egress` / rate-limited), so individual upstream route availability may vary even though the live Re:Zero dub canary passed.
- Blue VOD still needs a separate native canary. Its resolver/relay can return valid HLS, but HTTP or encrypted-payload success is not native playback proof.
- The focused fallback change is built, committed as `a3aa2b0`, pushed to
  `origin/main`, and deployed at `https://c2dae549.viewmaxxing.pages.dev`.
  A cache-busted request to `https://view.maxxtopia.com` served the new
  release bundles and the Blue VOD API route returned HTTP 200. Native
  playback for the new fallback is not yet verified.

## 2026-10-28 Focused Fallback Update

- `src/types/media.ts` now lets a route declare a narrow `automaticFallbackFrom` audio compatibility exception.
- `src/services/mediaService.ts` types the standard route as original audio, allows Blue VOD after a failed English movie/TV route, and allows the preferred English route to recover after Blue VOD fails. Anime routes remain unchanged and fail closed across audio modes.
- `src/components/VideoPlayerModal.tsx` labels the Blue VOD audio boundary accurately and documents its last-resort behavior.
- `scripts/playback_safeguard_contract_test.mjs` covers English movie -> Blue VOD -> English recovery and still denies anime dub -> subtitle recovery.
- Local verification: `npm run build`, `npm run audit:catalog`, `npm run audit:relay`, `npm run audit:safeguards`, `node --check scripts/playback_audit.mjs`, and `git diff --check` passed.
- Exact next action: run a bounded native English-priority movie/TV and Blue
  VOD canary against the deployed release. Keep the pre-existing dirty
  catalog and continuity work unstaged.

## Exact next action

Run bounded native English-priority movie/TV and Blue VOD canaries through the
live app, then refresh provider-health after the incident TTL and compare route
behavior. The first repository canary attempt was inconclusive because its
browser session did not produce a report before it was stopped. Keep the
existing dirty continuity/catalog work unstaged.

## 2026-10-28 Current title-status check

- Current provider pulse: `healthy` at the top level but `observe`/limited in
  practice, with 2 of 6 approved routes, `zeta` as the approved fallback,
  `legacyStatus=down`, and native playback proof still unverified. The shared
  failure domain remains `vidnest-resolver-egress`.
- Confirmed title-level failure: Re:ZERO S1E1/S1E25, S2E1/S2E25,
  S3E1/S3E16, and S4E1/S4E19 failed in both `vidnest-dub` and `vidnest-sub`
  edge checks with `media-http-403`. The anime API still returns HTTP 200 and
  an HLS source; the same-origin media relay receives HTTP 403 from the
  current `megap.shiora.top` media host. This is a media-edge failure, not a
  catalog identity failure.
- `Buddy (2026)` Blue VOD and `Fall 2: Deadpoint` were blocked by transient
  provider/media results, not proven title-down. The broader live-new audit
  stopped at the first transient and left the remaining 16 titles untested.
- Do not label the rest of the catalog broken without native or bounded
  title-level evidence; upstream coverage is currently too partial for that
  claim.

## 2026-10-28 Anime Header-Parity Fix and Live Verification

- Root cause was confirmed: the anime CDN requires `Origin` and `Referer` on
  media requests. The browser already supplied defaults, but the worker payload
  and playback audit could omit them, so the relay returned HTTP 403 and made
  valid anime routes look unavailable.
- `functions/api/vidnest/[[path]].ts` now normalizes decrypted anime `sources`
  and `multiSrc` entries with provider-specific headers or safe defaults.
- `scripts/playback_audit.mjs` now sends the same anime header defaults as the
  browser resolver. `scripts/anime_playback_contract_test.mjs` and `npm run
  build` lock the three paths together.
- Re:Zero edge matrix after the fix: 16/16 passed across S1/S2/S3/S4, both
  English dub and Japanese sub, with identity, HLS, relay, duration, and media
  checks. No sampled Re:Zero title is currently proven down.
- Commit `1f46705` is pushed to `origin/main`; Wrangler deployed it to
  `https://dce307d3.viewmaxxing.pages.dev` and the custom domain serves the
  normalized anime payload. The deployed relay returned HTTP 206 and a valid
  `#EXTM3U` playlist with the required headers.
- Native production canary: Re:Zero S1E1 selected `VidNest - English Dub`,
  reached `readyState=4`, had no media error, and advanced about 6 seconds.
- Current provider pulse remains limited: top-level `healthy`/`observe`, 2 of
  6 approved routes, `zeta` fallback, legacy route down, shared failure domain
  `vidnest-resolver-egress`. This is a provider-fleet warning, not title-level
  proof. `Buddy (2026)` and `Fall 2: Deadpoint` remain transiently blocked in
  the earlier sample and need a fresh title-level canary before being called
  unavailable.

## Exact next action

Run a fresh bounded native canary for one Blue VOD English movie/TV title and
one anime episode outside Re:Zero. If either fails, capture the selected route,
upstream host, HTTP/media error, and audio mode before adding another fallback.

## 2026-10-28 Buddy and Fall 2 Recovery Published

- Scope completed: repaired the two reported movie cases without changing the
  English-first/audio-mode safeguards or staging the pre-existing catalog and
  continuity work.
- Code changes: `Fall 2: Deadpoint (2026)` is admitted with canonical TMDB/IMDb
  identity and uses verified Delta first with Blue VOD as its automatic
  original-audio fallback. `Buddy (2026)` remains Blue VOD first with the
  verified standard/original route behind it. The safeguard contract covers
  both title-specific choices.
- Source commit: `1fb3a84` pushed to `origin/main`.
- Deployment: Wrangler published `dist` to
  `https://f8067943.viewmaxxing.pages.dev`; the custom domain served the new
  bundle with the Fall 2 identity and Delta route markers.
- Live native proof on `https://view.maxxtopia.com`: Buddy reached
  `readyState=4`, duration about 5,432 seconds, and advanced from about 45.1 to
  52.1 seconds without a media error. Fall 2 reached `readyState=4`, duration
  about 5,948 seconds, and advanced from about 45.1 to 52.1 seconds on
  `VidNest · Delta · English Original`; Blue VOD was visible as the fallback.
- Build proof: catalog admission (384 titles/12,011 episodes), relay/anime/
  provider-health/safeguard/native-canary/catalog-policy/API/watch-provider
  contracts, TypeScript, Vite, `node --check`, and staged `git diff --check`
  passed.
- Current limitation: provider-health is still `healthy`/`observe` with 2 of
  6 approved routes and a shared `vidnest-resolver-egress` rate-limit incident.
  Blue VOD is a VidNest `lamda`/Ophim route in that same failure domain, so it
  is a useful route fallback but not independent network redundancy.
- Best next move: watch the provider pulse and run a bounded canary on a few
  additional English-priority titles after the incident TTL; do not declare
  unrelated titles broken from provider-health alone.

## 2026-10-29 Suicide Squad ISEKAI admission

- Added `Suicide Squad ISEKAI` as an admitted anime: TMDB `229926`, IMDb
  `tt28279848`, AniList `166710`, one season, ten episodes.
- English dub is first by construction (`dub,sub`). Both modes stay on the
  anime resolver path; there is no Blue VOD or TV/TMDB cross-fallback.
- Live route evidence before admission: production `aniwave` returned HTTP
  200 and DUB/SUB sources for all 20 episode/audio combinations. The site
  relay returned valid HLS masters and variants for all 20, with approximately
  982-1481 seconds of media. Native browser playback for episode 1 passed in
  both modes with `readyState=4`, no media error, and an advancing playhead.
- Source and regression files changed: `src/services/mediaService.ts`,
  `scripts/catalog_admission_baseline.json`,
  `scripts/playback_safeguard_contract_test.mjs`, and `RESILIENCE.md`.
- Local verification passed: `npm run build`, `npm run audit:catalog`,
  `npm run audit:relay`, `node --check scripts/playback_audit.mjs`, and
  `git diff --check`. Build reports 385 titles and 12,021 episodes.
- Current state: commit `14ae586` is pushed to `origin/main`; Wrangler
  deployed `dist` to `https://8d22104c.viewmaxxing.pages.dev`. The custom
  domain returned HTTP 200, the title was searchable with the correct
  identity/episode list, and the live UI selected `English audio · CC off by
  default`. The deployed native player reached `readyState=4`, duration about
  1,444 seconds, no media error, and advanced from about 15.2 to 23.0 seconds.
- The live acceptance proves the deployed dub route for episode 1, not
  permanent upstream availability for every future request. Pre-existing
  dirty catalog and continuity work remains unstaged; the best next move is
  monitoring the shared VidNest/EchoVideo failure domain rather than adding
  another unverified provider alias.

## 2026-10-29 Suicide Squad ISEKAI Anime favorites

- Fixed the category-specific favorites gap by adding `suicide-squad-isekai`
  to `DIGGYS_ANIME_FAVORITES_ORDER`. Its existing `Diggy's Favorites` genre
  tag was not enough because the Anime tab filters against that ordered list.
- Added a safeguard contract assertion for Anime favorites membership.
- Build and release checks passed, including the new favorites-membership
  assertion. Commit `f511eec` is pushed to `origin/main`; Wrangler deployed
  `dist` to `https://9d17bc80.viewmaxxing.pages.dev`.
- Live custom-domain acceptance at `https://view.maxxtopia.com/?release=f511eec`
  switched to Anime, selected `Diggy's Favorites`, and showed 26 filtered
  titles with Suicide Squad ISEKAI present in the grid.
- The deployed title's playback route and English-dub priority are unchanged.
  Unrelated dirty catalog, continuity, and scripts remain unstaged. Best next
  move is to monitor the shared VidNest/EchoVideo failure domain; no new
  provider alias is needed for this UI correction.

## 2026-10-29 Current-release catalog expansion

- Scope completed locally: added 28 current-release candidates across 2025 and
  2026: 14 movies, 9 TV series, and 5 anime identities. The batch includes
  current popular releases such as F1, Weapons, How to Train Your Dragon, KPop
  Demon Hunters, The Pitt, MobLand, Daredevil: Born Again, My Hero Academia:
  Vigilantes, Clayface, Wildwood, VisionQuest, Crystal Lake, Lanterns, and
  Dragon Ball Super: Beerus.
- Catalog UX: added a `New Releases` filter for Movies, TV, and Anime. It
  recognizes the current year and prior year so the 2025/2026 slate remains
  discoverable without relying on a manually maintained tag alone.
- Safety state: every new record is `catalogOrigin: 'pending'`. New series and
  anime episode records are browseable but `playbackAvailable: false`, and
  `getServersForItem` keeps them out of playback until identity, English audio,
  duration, native media, and an advancing playhead are verified. No Blue VOD
  route was fabricated for these candidates; Blue VOD shares the existing
  VidNest/Lamda/Ophim failure domain.
- Verification: `npm run build`, catalog admission, all production contract
  audits, `node --check scripts/playback_audit.mjs`, and `git diff --check`
  passed. The build reports 413 titles and 12,240 episodes; the admission
  baseline remains unchanged because pending candidates are intentionally not
  admitted as playable.
- Current state: source changes are local and not pushed or deployed. The
  repository was already dirty; the unrelated `CLAUDE.md`, `README.md`,
  `_IF-YOU-LOSE-CLAUDE.txt`, and untracked scratch files remain untouched and
  unstaged. The live site remains on the previously published release.
- Best next move: commit only the focused catalog files and this checkpoint,
  then wait for Diggy's explicit authorization before pushing or publishing.
  After authorization, deploy `dist`, verify the live bundle and catalog, and
  run bounded native English-dub canaries before promoting any candidate from
  pending to playable.

## 2026-10-29 Current-release release gate

- Artwork gate: passed for all 28 current-release candidates. Every TMDB or
  AniList identity returned the matching poster and backdrop asset path, and
  every referenced image returned a valid image response (HTTP 200/206).
- Playback gate: failed by design, not by a hidden promotion. All 28 titles
  remain `catalogOrigin: 'pending'`; the 14 movies expose zero playback routes,
  and all 195 TV/anime episode records remain `playbackAvailable: false`. The
  compiled `getServersForItem` result is zero for every candidate, so there is
  no native English-dub proof to claim or publish.
- Live probe boundary: the strict 2025/2026 audit also encountered the shared
  provider rate-limit circuit before it could finish. That is provider-
  transient evidence, not proof that a title is permanently down, and it does
  not override the local admission gate.
- Release decision: no push and no Cloudflare Pages deployment. Commit
  `b77be9f` remains local ahead of `origin/main` while the previously published
  release remains live. No unrelated dirty or untracked work was staged.
- Best next move: admit these candidates in bounded batches only after each
  batch has an identity-matched English route, duration, native media, and an
  advancing playhead; then update the admission baseline, rebuild, and request
  a new publish gate.
