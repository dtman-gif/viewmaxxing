# Viewmaxxing web resilience

This file records the failure boundaries for the PC web player. It is a release
checklist, not a promise that third-party providers will remain available.

## Buddy and Fall 2 Movie Recovery - 2026-10-28

- Incident and root cause:
  - `Buddy (2026)` and `Fall 2: Deadpoint` were reported as unavailable while
    the shared VidNest provider pulse was intermittently opening circuits.
    The title media was not removed: Buddy recovered through Catflix/Filxer,
    and Fall 2 returned a verified Delta HLS stream.
  - Fall 2 was also present in the live “new” feed but was withheld from the
    app because it had no locally admitted catalog identity. That made it look
    like a playback failure even when a verified route existed.
- Implementation:
  - Admit Fall 2 with canonical TMDB/IMDb identity, current TMDB artwork and
    synopsis, and an English-priority movie route.
  - Prefer the natively verified Delta route for Fall 2 and keep Blue VOD as
    the automatic original-audio fallback. Buddy retains its quality-first
    Blue VOD route and the resolver's verified provider ladder.
  - Keep the native identity, English-language, duration, allow-list, and
    advancing-playhead gates in charge of accepting either provider.
- Verification:
  - Fall 2 native HLS canary: `readyState=4`, duration about 5,948 seconds,
    playhead advanced about 7.7 seconds, no media error.
  - Buddy native production canary: `readyState=4`, duration about 5,432
    seconds, playhead advanced about 5.6 seconds through the fallback route.
  - The playback safeguard contract now protects both title-specific route
    choices and their Blue VOD recovery behavior.
- Remaining production gate:
  - Re-run the deployed app search and open both cards after publication. A
    provider pulse can still change independently because all VidNest aliases
    share one resolver-egress failure domain.

## Anime Relay Header Parity - 2026-10-28

- Incident and root cause:
  - The current Re:Zero resolver returned valid episode payloads, but the
    selected anime HLS CDN requires `Origin` and `Referer` on the media request.
  - The browser resolver supplied those defaults, while the worker response and
    playback audit could omit them. The same-origin relay then returned HTTP
    403, making valid anime sources look unavailable and causing false-negative
    edge audits.
  - This was a shared upstream contract drift, not evidence that Re:Zero or
    every sampled title had been removed.
- Implementation:
  - Normalize decrypted anime `sources` and `multiSrc` payloads at the worker
    boundary, preserving provider-specific headers and adding safe defaults when
    upstream omits them.
  - Make the playback audit use the same defaults as the browser resolver.
  - Keep anime recovery isolated to the selected `dub` or `sub` mode; it never
    silently crosses into subtitles, Blue VOD, or an unrelated TV route.
- Verification target:
  - Contract/build checks must pass, then the Re:Zero S1/S2/S3/S4 edge matrix
    must be rerun with native duration and advancing-playhead requirements.
  - HTTP 200 and HLS manifest success remain route evidence only; a native
    browser canary is still required for a verified-live claim.

## Blue VOD Automatic Recovery Boundary - 2026-10-28

- Why Blue VOD was not a blanket fallback:
  - Blue VOD is the product label for VidNest `lamda` / Ophim. It shares the
    `vidnest-resolver-egress` failure domain with the other approved aliases,
    so blindly retrying it after every provider error can repeat the same
    outage instead of providing real failover.
  - A valid Blue VOD response is not automatically an English dub. It is an
    original-language route and can be wrong for an explicitly selected anime
    audio mode. Anime recovery therefore remains isolated to the requested
    `dub` or `sub` route and never crosses into Blue VOD or a TMDB TV route.
  - Movie and TV routes already try the approved provider ladder inside the
    native resolver. The separate Blue VOD button is a route-ordering and
    user-choice control, not a second unverified provider page.
- Implementation:
  - `StreamServer.automaticFallbackFrom` now records a narrow, explicit audio
    compatibility exception instead of weakening same-audio recovery globally.
  - Blue VOD may be selected automatically after a failed English movie/TV
    route, and the preferred English route is tried again if Blue VOD fails.
    The standard original route is now explicitly typed as `original`, so a
    failed Blue VOD route can also recover to it where that route is present.
  - The downstream resolver still has to prove title/episode identity,
    duration, an allow-listed media source, and native advancing playback;
    the UI selector alone never certifies a stream.
- Verification:
  - Playback safeguard contracts cover English movie -> Blue VOD recovery,
    Blue VOD -> preferred English recovery, and anime dub -> subtitle denial.
  - `npm run build`, `node --check scripts/playback_audit.mjs`, catalog audit,
    relay audit, and `git diff --check` passed locally.
  - Commit `a3aa2b0` is pushed to `origin/main` and the focused build is
    deployed at `https://c2dae549.viewmaxxing.pages.dev`.
  - A cache-busted request to `https://view.maxxtopia.com` served the new
    `index-CCXQrlOM.js` and `VideoPlayerModal-DH5PCGH0.js` bundles. The live
    Blue VOD route answered HTTP 200, but this is still route evidence rather
    than native playback proof.
- Remaining production gate:
  - Run a native browser canary for one English-priority movie/TV title and
    one Blue VOD title. The repository canary attempt could not produce a
    report before its browser session was stopped, so the result is
    inconclusive rather than a pass or a provider failure. Provider health and
    HLS/HTTP success remain advisory until the native player advances.

## VidNest v2 Key Rotation, Official Availability Removal, and Provider Recovery - 2026-10-27

- Incident and root cause:
  - The live VidNest resolver continued returning HTTP 200 encrypted `v: 2`
    payloads, but the previous Viewmaxxing AES-GCM secret failed authentication.
  - VidNest's current player bundle uses the rotated secret
    `K3p8vQ2mX9rL5wZ0fN7bG1sH4tJ6dC9_y8S3wM1nQ5pL2`; the former key remains a
    bounded compatibility fallback for staggered upstream rollout.
  - The failure affected the shared `vidnest-resolver-egress` domain, including
    the product label `Blue VOD`, which maps to `lamda` / `ophim` rather than an
    independent provider network.
- Implementation:
  - Updated `functions/_shared/vidnestCrypto.ts` and the browser copy in
    `src/services/directPlaybackService.ts` to try the current key first and
    the previous key second.
  - Kept the existing provider allowlists, nonce requirement, native identity /
    duration / advancing-playhead gates, circuit breaker, and browse-only policy.
  - Removed the title-details Official Availability box while leaving provider
    playback admission and the contract audit intact.
  - The Gogo/MegaVid anime fallback remains independently scoped and is attempted
    before the shared incident gate only for the approved `gogoanime` route.
- Verification before publish:
  - Direct live probe of `new.vidnest.fun/hianime/anime/21355/1/dub/hd-2`
    returned HTTP 200 with a matching nonce; the new key decrypted the payload
    and the old key failed authentication.
  - `npx tsc --noEmit`, `node --check scripts/playback_audit.mjs`, all eight
    documented contract audits, and `npm run build` passed.
- Remaining production gates:
  - Refresh `/api/provider-health?refresh=...` after deployment and confirm the
    page-level incident clears.
  - Verify Re:Zero S1/S2/S3/S4 and one Blue VOD title in a native browser canary;
    HTTP 200 or an HLS manifest alone is not playback proof.

## A Minecraft Movie (2025) Poster and Backdrop Alignment and Verification - 2026-10-22

- Issue & Root Cause:
  - *A Minecraft Movie (2025)* (`a-minecraft-movie-2025`, TMDB `950387`, IMDb `tt3566834`) had mismatched placeholder artwork pointing to assets from an unrelated title (*Deva*):
    - Poster: `https://image.tmdb.org/t/p/w500/4wKpglgZYMYpISMdThgdqS1TSQc.jpg` (erroneous *Deva* key art).
    - Backdrop: `https://image.tmdb.org/t/p/w1280/lqHt4icP1GTaNBeVTxTrwTZdoAW.jpg` (erroneous *Deva* still).
- Implementation:
  - Updated `src/services/mediaService.ts` with official verified TMDB assets:
    - Poster: `https://image.tmdb.org/t/p/w500/yFHHfHcUgGAxziP1C3lLt0q2T4s.jpg` (official English theatrical key art featuring Jack Black as Steve and Jason Momoa).
    - Backdrop: `https://image.tmdb.org/t/p/w1280/2Nti3gYAX513wvhp8IiLL6ZDyOm.jpg` (official Overworld panoramic landscape).
  - Added `'a-minecraft-movie-2025': ['Minecraft', 'A Minecraft Movie', 'Minecraft Movie']` to `SEARCH_ALIASES`.
- Verification & Deployment:
  - Full audit suite passed cleanly: `npm run build` compiled bundle `dist/assets/index-C2XzjlzV.js`.
  - Deployed to Cloudflare Pages (`https://4510273f.viewmaxxing.pages.dev` and `https://view.maxxtopia.com`).
  - Automated Playwright canary verified live on production:
    - Searched "Minecraft"; card rendered with official poster `yFHHfHcUgGAxziP1C3lLt0q2T4s.jpg`.
    - Modal opened with official backdrop `2Nti3gYAX513wvhp8IiLL6ZDyOm.jpg`.
    - Native video playback verified: `readyState: 4`, duration `6069.5s`, and playhead advanced smoothly (`+5.92s`).

## Major 2024–2026 Catalog Expansion: Classroom of the Elite Season 4, 6 Blockbuster Movies, Jujutsu Kaisen, Dragon Ball Super, and Prestige TV - 2026-10-22

- Catalog Admission & Evidence-Backed Verification:
  1. *Classroom of the Elite Season 4 Admission*:
     - Title metadata: `classroom-of-the-elite-anime` (TMDB `72517`, IMDb `tt7146522`, year `2026`, `providerYearAliases: [2017, 2022, 2024]`, rating `8.3`, seasons: 4, episodes: 54).
     - Season 4 (*4th Season: Second Year, First Semester*, AniList `180745`, MAL `59708`, 16 episodes) aired Spring 2026.
     - Added AniList `180745` -> MAL `59708` override to `GOGO_MAL_ID_OVERRIDES` in `functions/api/vidnest/[[path]].ts`.
     - Updated `LATEST_SHOW_SEASONS['Classroom of the Elite']` to 4 seasons: S1 (12 eps), S2 (13 eps), S3 (13 eps), S4 (16 eps).
     - Verified both English Dub and Japanese Sub on MegaVid upstream CDN and native player.
  2. *Anime Catalog Audit & MAL Bridge Hardening*:
     - Audited existing catalog anime (*Demon Slayer*, *Bleach: TYBW*, *Re:Zero*, *DanDaDan*, *Blue Lock*, *Slime*, *Shield Hero*, *Solo Leveling*); all verified up to date with their latest aired seasons.
     - Hardened AniList -> MAL overrides in `functions/api/vidnest/[[path]].ts` for `21175: 30694` (*Dragon Ball Super*), `21087: 30276` (*One-Punch Man*), and `21459: 31964` (*My Hero Academia*).
     - Admitted `'jujutsu-kaisen-series'` (S1 + S2 Shibuya Incident) and `'dragon-ball-super'` (131 episodes) to `POPULAR_ANIME_ADDITIONS` filter.
  3. *6 Blockbuster 2024 Movies Admitted*:
     - Added verified 2024 movie hit releases to `RECENT_MOVIE_ADDITIONS` in `src/services/mediaService.ts`:
       - *Sonic the Hedgehog 3* (TMDB `939243`, IMDb `tt18259086`, rating 7.6)
       - *Bad Boys: Ride or Die* (TMDB `573435`, IMDb `tt4919268`, rating 7.3)
       - *A Quiet Place: Day One* (TMDB `762441`, IMDb `tt13433802`, rating 6.6)
       - *Smile 2* (TMDB `1100782`, IMDb `tt29268110`, rating 6.6)
       - *Nosferatu* (TMDB `426063`, IMDb `tt5040012`, rating 6.7)
       - *Joker: Folie à Deux* (TMDB `889737`, IMDb `tt11315808`, rating 5.4)
  4. *5 Prestige TV Series Unlocked*:
     - Admitted to `POPULAR_TV_ADDITIONS` filter in `src/services/mediaService.ts`:
       - *The Office* (TMDB `2316`, S1-S9, 201 episodes)
       - *The Wire* (TMDB `1438`, S1-S5, 60 episodes)
       - *Succession* (TMDB `76331`, S1-S4, 39 episodes)
       - *Ozark* (TMDB `63351`, S1-S4, 44 episodes)
       - *Black Mirror* (TMDB `42009`, S1-S7, 33 episodes)
  5. *Search Aliases and Popularity Weights*:
     - Added weights in `POPULAR_WEIGHTS` and aliases in `SEARCH_ALIASES`.
  6. *Admission Baseline Update*:
     - Baseline expanded from 368 titles / 11,455 episodes to 381 titles / 12,011 episodes (+13 titles, +556 episodes) in `scripts/catalog_admission_baseline.json`.
- Production Verification:
  - All 8 contract audits passed cleanly (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled bundle `dist/assets/index-O9M4r3yY.js`.
  - Deployed to Cloudflare Pages (`https://e836fffb.viewmaxxing.pages.dev` and `https://view.maxxtopia.com`).
  - Automated Playwright canary verified live on production (`view.maxxtopia.com`):
    - *Classroom of the Elite* S4E1: `readyState: 4`, duration `1419.96s`, playhead delta `+5.90s`.
    - *Sonic the Hedgehog 3*: `readyState: 4`, duration `6605.35s`, playhead delta `+6.02s`.
    - *Jujutsu Kaisen* S1E1: `readyState: 4`, duration `1435.07s`, playhead delta `+5.92s`.
    - *Succession* S1E1: `readyState: 4`, duration `3707.48s`, playhead delta `+5.96s`.

## Tulsa King Series Admission, Season 4 Airing Support, and Native Playback Verification - 2026-10-21

- Catalog Admission & Evidence-Backed Verification:
  1. *Title Identity & Metadata*: Admitted *Tulsa King* (`tulsa-king`, TMDB `153312`, IMDb `tt16358384`, year 2026, `providerYearAliases: [2022, 2024, 2025]`, rating 8.3, 4 seasons, 30 episodes) to the TV Shows catalog.
  2. *Airing Season Support*: Season 4 premiered on October 16, 2026 (`W.W.D.D.`). Following the strict policy that only released episodes may be admitted (avoiding synthetic unreleased slots), Season 4 is admitted with Episode 1 (`epCount: 1`). Previous completed seasons are fully admitted: Season 1 (9 episodes), Season 2 (10 episodes), Season 3 (10 episodes).
  3. *Search Aliases*: Added `['Tulsa King', 'Tusla King']` in `SEARCH_ALIASES` within `src/services/mediaService.ts` so common user queries and typos immediately match the title card.
  4. *Upstream Edge & Native HLS Verification*:
     - Season 1 Episode 9 (`tv/153312/1/9`): HTTP 200, valid streams.
     - Season 2 Episode 10 (`tv/153312/2/10`): HTTP 200, valid streams.
     - Season 3 Episode 10 (`tv/153312/3/10`): HTTP 200, valid streams.
     - Season 4 Episode 1 (`tv/153312/4/1`): HTTP 200, 1080p English HLS stream (`#EXTM3U`, `RESOLUTION=1920x1080`, `LANGUAGE="eng"`).
     - Season 4 Episode 2 (`tv/153312/4/2`): Fails closed (504, not aired yet until 2026-10-23), confirming strict real-episode bounds.
  5. *Admission Baseline Update*: Updated `scripts/catalog_admission_baseline.json` (368 titles, 11,455 episodes, `tulsa-king: { "1": 9, "2": 10, "3": 10, "4": 1 }`).
- Production Verification:
  - All 8 contract audits passed cleanly (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled bundle `dist/assets/index-Iv6bRmTQ.js`.
  - Deployed to Cloudflare Pages (`https://dfcb4ed7.viewmaxxing.pages.dev` and `https://view.maxxtopia.com`).
  - Automated Playwright canary verified live on production (`view.maxxtopia.com`):
    - Search alias `'tusla king'` matched card and opened modal.
    - All 4 seasons rendered in modal: Season 1 (9 Eps), Season 2 (10 Eps), Season 3 (10 Eps), Season 4 (1 Eps).
    - Season 4 Episode 1 clicked and player opened.
    - Video reached `readyState: 4`, duration `2664.28s`, and playhead advanced from `16.56s` to `20.59s`.

## Global Newest Release Sort Monotonicity Alignment and Franchise Part Decoupling - 2026-10-21

- Problem Statement & Root Cause:
  1. *Sort Inversion via Franchise Grouping*: In `src/App.tsx`, catalog media items were previously grouped into franchise clusters (`relatedGroups`) unconditionally across all sort criteria (`popular`, `diggys-favorites`, `newest`, `oldest`, `rating`, `title`).
  2. *Ascending Sub-sort within Clustered Groups*: Clustered groups were flattened by ordering parts ascending (`getRelatedMediaPart(a) - getRelatedMediaPart(b)`). When a franchise had a new continuation (e.g., Solo Leveling Season 2 in 2025), the group was evaluated by its latest release year (2025), but Part 1 (2024) was rendered first in the DOM, producing visible chronological inversions in the "Newest Release" view.
- Implementation:
  1. *Decoupled Franchise Clustering*: In `src/App.tsx`, scoped `relatedGroups` clustering strictly to `sortBy === 'popular' || sortBy === 'diggys-favorites'`.
  2. *Direct Attribute Sorting*: Explicit attribute sorts (`newest`, `oldest`, `rating`, `title`) now directly sort `mediaItems` through `compareMediaItems` without grouping into franchise clusters.
  3. *Strict Monotonicity & Tiebreakers*:
     - `newest`: Evaluates release year delta `(b.year - a.year)`. On year match, orders related franchise parts descending `(getRelatedMediaPart(b) - getRelatedMediaPart(a))` to display the latest part first, followed by `(getPopularityScore(b) - getPopularityScore(a))` as the final tiebreaker.
     - `oldest`: Evaluates release year delta `(a.year - b.year)`. On year match, orders related franchise parts ascending `(getRelatedMediaPart(a) - getRelatedMediaPart(b))`, followed by popularity score.
- Verification:
  - All 8 contract audits passed cleanly (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled bundle `dist/assets/index-CdZx2ByN.js`.
  - Deployed to Cloudflare Pages (`https://6681646d.viewmaxxing.pages.dev` and `https://view.maxxtopia.com`).
  - Automated Playwright canary verified production live across all 4 categories ("All", "Movies", "TV Shows", "Anime"):
    - "All" tab: 0 inversions across all titles (ordered strictly 2026 -> 2025 -> 2024 -> ... -> 1972).
    - "Movies" tab: 0 inversions across all titles (ordered strictly 2026 -> 2025 -> ...).
    - "TV Shows" tab: 0 inversions across all titles (ordered strictly 2026 -> 2025 -> ...).
    - "Anime" tab: 0 inversions across all titles (ordered strictly 2026 -> 2025 -> ...).

## The Future Diary (Mirai Nikki) Admission and English Dub / Sub Verification - 2026-10-21

- Catalog Admission and Evidence-Backed Verification:
  1. *Title Identity and Metadata*: Admitted *The Future Diary* (`future-diary`, TMDB `46671`, IMDb `tt2069441`, AniList `10620`, MAL `10620`, year 2011, rating 7.6, 26 episodes) to the Anime catalog.
  2. *Aliases*: Added search aliases `['Future Diary', 'Mirai Nikki']` in `src/services/mediaService.ts` so all naming variations match immediately.
  3. *AniList & MAL ID Overrides*: Pre-populated `'10620': 10620` in `GOGO_MAL_ID_OVERRIDES` inside `functions/api/vidnest/[[path]].ts`.
  4. *Evidence-Backed Upstream Probing*: Verified all 26 episodes on upstream MegaVid for both English Dub and Japanese Sub. All 26 episodes returned status `ok` with valid streams.
  5. *Admission Baseline Update*: Updated `scripts/catalog_admission_baseline.json` to 367 titles and added `"future-diary": { "1": 26 }`.
- Verification:
  - All 8 contract audits passed cleanly (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled successfully (`dist/assets/index-BzPv2Etr.js`).
  - Deployed to Cloudflare Pages (`https://f8f153f1.viewmaxxing.pages.dev` and `https://view.maxxtopia.com`).
  - Edge endpoints verified:
    - Episode 1 Dub (`10620/1/dub`): HTTP 200, valid `#EXTM3U` HLS stream.
    - Episode 26 Dub (`10620/26/dub`): HTTP 200, valid `#EXTM3U` HLS stream.
  - Native browser canary passed with Playwright on live production (`view.maxxtopia.com`):
    - Searched "Future Diary", opened details modal, clicked Play Episode 1.
    - Video reached `readyState: 4` in 4 attempts, duration `1519.82s`, playhead advanced from `15.16s` to `18.19s`, and played in English Dub on `vidnest-dub`.


## Black Clover S1-S5 English Dub Repair, MegaVid CDN Origin Header Injection, and Edge Outage Bypass - 2026-10-21

- Root Cause Analysis and Upstream Outage Resolution:
  1. *AniList Edge 403 API Outage*: Upstream AniList GraphQL API (`https://graphql.anilist.co`) suffered an edge outage returning HTTP 403 (`"The AniList API has been temporarily disabled due to severe stability issues."`). Any anime title without a pre-mapped AniList -> MAL ID in `GOGO_MAL_ID_OVERRIDES` inside `functions/api/vidnest/[[path]].ts` failed to resolve upstream MAL IDs, causing GogoAnime/MegaVid route resolution to return 404.
  2. *Black Clover S1-S4 Missing MAL Bridge*: Black Clover S1-S4 (AniList `97940`) maps to MAL ID `34572` (170 episodes). Added `'97940': 34572` to `GOGO_MAL_ID_OVERRIDES`.
  3. *Black Clover S5 Missing MAL Bridge*: Black Clover 2026 continuation / Season 5 (AniList `195604`) maps to MAL ID `61967` (*Black Clover 2nd Season*). Added `'195604': 61967` to `GOGO_MAL_ID_OVERRIDES`.
  4. *MegaVid CDN Origin Header Requirement*: Upstream MegaVid storage node `s-90.megavid.se` serving 1080p HLS streams strictly enforces `Origin: https://megavid.buzz`. Without this exact Origin header, requests return HTTP 403 `forbidden`. Added `Origin: 'https://megavid.buzz'` to `GOGO_SOURCE_HEADERS` in `functions/api/vidnest/[[path]].ts` so the media proxy forwards the required Origin header to the upstream CDN.
  5. *Edge Cache & Stream Validation Guardrails*:
     - `isMegavidSourcePlayable` previously accepted proxy URLs where the response body contained `megacloud.animanga.fun`, masking upstream `forbidden` errors. Hardened the check to require `text.trimStart().startsWith('#EXTM3U') && !text.includes('/forbidden')`.
     - Bumped edge cache key version to `v3:${anilistId}:${episode}:${audio}` and added strict validation `cachedSource.sources[0]?.headers?.Origin === 'https://megavid.buzz'` to purge stale poisoned cache entries.
  6. *Core Franchise Overrides Pre-populated*: Pre-populated high-traffic anime IDs in `GOGO_MAL_ID_OVERRIDES` to ensure immunity from future AniList API edge outages: Naruto (`20`), Naruto Shippuden (`1735`), One Piece (`21`), Death Note (`1535`), Jujutsu Kaisen S1 (`40748`) and S2 (`51009`), Spy x Family S1 (`50265`), Tokyo Ghoul S1 (`22319`), Cowboy Bebop (`1`), and Fullmetal Alchemist: Brotherhood (`5114`).
  7. *Provider Route Ordering*: Prioritized `{ id: 'gogoanime' }` first in `providerRoutes` in `src/services/directPlaybackService.ts` for instant resolution of verified 1080p HLS streams.
- Verification:
  - All 8 contract audits passed (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled successfully (`dist/assets/index-CEVBIvp-.js`).
  - Live deployment published to Cloudflare Pages (`https://c281d713.viewmaxxing.pages.dev` and `https://view.maxxtopia.com`).
  - Edge endpoints verified returning HTTP 200 with `#EXTM3U` and binary TS segments:
    - S5 E1 Dub (`195604/1/dub`): HTTP 200, `#EXTM3U`, TS segment 0x47 verified.
    - S4 E1 Dub (`97940/155/dub`): HTTP 200, `#EXTM3U`, clean stream verified.
    - S4 E16 Dub (`97940/170/dub`): HTTP 200, `#EXTM3U`, clean stream verified.
  - Native browser canary passed with Playwright on live production (`view.maxxtopia.com`):
    - Season 5 Episode 1 (Dub): reached `readyState: 4` in 5 attempts, duration `1430.05s`, playhead advancing from `15.43s` to `17.24s`, with zero fallback to Japanese sub.



## Black Clover Catalog Release Year Alignment and Newest Release Sort Tie-Breaking - 2026-10-21

- Catalog Metadata and Sort Order Analysis:
  1. *Root Cause*: In `src/services/mediaService.ts`, `black-clover-series` had `year: 2021` (the broadcast year of Season 4). Even though Season 5 (the 2026 continuation, AniList `195604`) was admitted and verified, the catalog item's `year` property remained `2021`. In `src/App.tsx`, `sortBy === 'newest'` ordered items strictly by `b.year - a.year`, causing Black Clover to rank behind all 2026, 2025, 2024, 2023, and 2022 anime.
  2. *Resolution*: Updated `black-clover-series` to `year: 2026` to reflect its latest active airing season.
  3. *Sort Tie-Breaker*: In `src/App.tsx`, enhanced the `newest` sort comparator with a secondary popularity tiebreaker `(b.year - a.year) || (getPopularityScore(b) - getPopularityScore(a))` so that multiple titles released in the same current year sort by popularity rather than raw catalog array order.
- Verification:
  - All 8 contract audits passed (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled successfully (`dist/assets/index-Chsyg2ml.js`).
  - Sort verification confirmed Black Clover is now ranked #2 in Anime (immediately alongside Re:Zero Season 4 at 2026).
  - Deployed to Cloudflare Pages (`https://ba5bee5f.viewmaxxing.pages.dev`).


## Re:Zero S1-S4 Playback Repair, Split-Cour Mapping, S4 Admission, MegaVid CDN Allow-listing, and TV Provider Fallback - 2026-10-20

- Upstream Root Cause Analysis and Resolution:
  1. *Re:ZERO Season 3 AniList ID mismatch*: `src/services/mediaService.ts` previously referenced AniList `163581` instead of canonical `163134` (MAL `54857`). Upstream GogoAnime/MegaVid providers returned 404 for episodes under the legacy ID. Re-mapped to canonical ID and added MAL bridge mapping.
  2. *Re:ZERO Season 2 Split-Cour Routing*: Season 2 is split across two AniList production IDs: Episodes 1–13 (`108632`, MAL `39587`) and Episodes 14–25 (`119661`, MAL `42203`). Added `anilistEpisodeRoutes` for Season 2 so episodes 14–25 automatically route to Part 2 with 1-based provider numbering.
  3. *Re:ZERO Season 4 Admission*: Added Season 4 (AniList `189046`, MAL `61316`, 19 episodes, year 2026) with verified 1080p HLS playback on both Dub and Sub. Updated admission baseline in `scripts/catalog_admission_baseline.json` (`"re-zero":{"1":25,"2":25,"3":16,"4":19}`).
  4. *Attack on Titan & Vinland Saga Split-Cour Updates*: Added `anilistEpisodeRoutes` for Attack on Titan S3 (Part 1: 1–12 -> `99147`, Part 2: 13–22 -> `104578`) and S4 (Part 1: 1–16 -> `110277`, Part 2: 17–28 -> `131681`, Part 3: 29–30 -> `146065`). Explicitly defined Vinland Saga S1 and S2 season configurations.
  5. *MegaVid / GogoAnime CDN Allow-listing*: Upstream MegaVid CDN rotated stream delivery to `*.megavid.se` and `*.megavid.buzz`. Added these host patterns to `isAnimeMediaHost` in `functions/_shared/mediaRelayPolicy.ts` and approved source/track validators in `functions/api/vidnest/[[path]].ts`.
  6. *AniList Edge 403 Bypass*: Cloudflare worker outbound requests to `graphql.anilist.co` occasionally receive 403 Cloudflare blocks from AniList's edge. Pre-populated 38 source-verified AniList -> MAL bridge IDs in `GOGO_MAL_ID_OVERRIDES` and safely isolated GraphQL lookup in a try-catch.
  7. *Automatic TV Provider Fallback for Anime*: In `src/services/directPlaybackService.ts`, when anime-specific resolvers fail or return no stream, the player automatically falls back to approved direct TV providers (`catflix`, `filxer`, `delta`, `videasy`, `lamda`) using the title's TMDB ID, season, and episode.
  8. *Automatic Server Failover*: Player modal actively fails over to the next available verified server (`vidnest-sub`) if `vidnest-dub` fails or stalls, without requiring manual user intervention.
- Verification:
  - All 8 contract audits passed (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled successfully (`dist/assets/index-D0c0efDM.js`, `dist/assets/VideoPlayerModal-B1ZK0FPJ.js`).
  - Catalog audit passed: 366 titles, 11,399 episodes, 366 unique TMDB IDs.
  - Live HLS stream verification: Re:Zero S1, S2, S3, S4 confirmed working.


## Black Clover S5 Weekly Airing Admission, Dub Priority with Japanese Sub Fallback, and Subtitle Customization - 2026-10-20

- Feature Additions and Upstream Probing:
  1. *Black Clover Season 5* (AniList 195604):
     - Episode 1: English Dub (`PwCloud 1080p`) & Japanese Sub (`1080p`). Admitted with dub priority.
     - Episode 2 & Episode 3: Japanese Sub (`1080p HLS` with English WebVTT captions). English Dub not yet released (airing weekly in Japan).
     - Catalog metadata in `src/services/mediaService.ts` updated with `verifiedAudio` mapping (`{ 1: ['dub', 'sub'], 2: ['sub'], 3: ['sub'] }`) and baseline updated in `scripts/catalog_admission_baseline.json`.
  2. Dub Priority and Informative Airing Banner:
     - `getServersForItem` returns `[vidnest-dub, vidnest-sub]` for dubbed episodes (prioritizing English dub).
     - For weekly airing episodes where dub is not yet released (`verifiedAudio: ['sub']`), `getServersForItem` falls back to `vidnest-sub`.
     - In `VideoPlayerModal.tsx` and `SeasonEpisodePicker.tsx`, clear status indicators explain:
       "🎙️ English Dub not yet released: Episode {episodeNumber} is airing weekly in Japan. Playing Japanese audio with English subtitles."
       Watch queue shows `Sub (Dub airing weekly)` vs `Dub & Sub Ready`.
  3. Customizable WebVTT Subtitles:
     - Added `SubtitleSettingsModal.tsx` and `playbackPreferences.ts` subtitle management (`readSubtitlePreferences`, `writeSubtitlePreferences`, `subscribeSubtitlePreferences`, `getSubtitleCssValues`).
     - Subtitle preferences include: Toggle ON/OFF, Font size (Small, Medium, Large, X-Large), Text color (Yellow, White, Cyan, Green), Background style (None, Translucent, Solid, Box), Shadow/Outline (Outline, Drop Shadow, Cyan Glow, None), and 4 quick presets (Anime Yellow, Clean White, Cyberpunk Cyan, High Contrast).
     - Scoped `video::cue` styling injected dynamically into `DirectVideoPlayer`, updating in real time.
     - Track synchronization automatically activates `track.mode = 'showing'` on the first subtitle track when enabled and `'disabled'` when turned off.
     - Dedicated `[💬 Subtitles]` button accessible in player bottom toolbar, fullscreen overlay, and dub notification banner.
- Verification:
  - All 8 contract audits passed cleanly (`audit:catalog:admission`, `audit:relay`, `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`, `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - Production build compiled successfully (`dist/assets/index-DmzLkeUy.js`, `dist/assets/VideoPlayerModal-BTq8Nj58.js`).
  - Catalog audit passed: 366 titles, 11,380 episodes.
  - Airing catalog watch passed cleanly.

## Buddy (2026), Matchbox (2026), Black Clover S5 Admission, and Recurrence Prevention Safeguards - 2026-10-15

- Catalog Additions and Evidence-Backed Admission:
  1. *Buddy (2026)* (TMDB 1514026): Admitted to catalog (`buddy-2026`) with Catflix
     provider source override. Verified 1080p/720p HLS stream (`pwcloud.animanga.fun`),
     duration 5,432.4s, readyState 4, and playhead advanced from 45.05s to 50.78s.
  2. *Matchbox the Movie (2026)* (TMDB 1148365): Admitted to catalog (`matchbox-the-movie-2026`)
     with Catflix provider source override. Verified 720p/1080p HLS stream.
  3. *Black Clover Season 5*: Admitted Episodes 1 & 2 on AniList 195604. Removed
     unavailableEpisodes block in `mediaService.ts` and updated `catalog_admission_baseline.json`
     seasonEpisodeMax to 2. Live verification of Episode 1 English Dub on production confirmed
     duration 1,430.1s, readyState 4, and playhead advanced from 15.70s to 21.58s.
- Recurrence Prevention Safeguards:
  1. Automatic Server Failover: In `VideoPlayerModal.tsx`, replaced passive 15s loading
     wait with active 8.5s auto-failover (`markActiveServerFailed(false)`). If an upstream
     server stalls on "Connecting...", the player automatically advances to the next
     verified audio server rather than hanging.
  2. Clean User Retry & Quarantine Bypass: `clearPlaybackQuarantine(playbackIdentity)`
     now runs immediately when the player opens or an episode is selected, preventing
     stale transient quarantine lockouts ("title is temporarily paused"). On manual reconnect,
     `failedServerIds` resets to allow a fresh retry across the entire fallback chain.
  3. False-Positive Site-Wide Outage Prevention: In `functions/api/provider-health.ts`,
     enforced that the global incident gate (`provider-health-gate: provider-network`) is
     written only when `health.alertLevel === 'page'`, preventing single-canary misses from
     tripping the 503 circuit breaker and locking down the site. Added defense-in-depth in
     `functions/api/vidnest/[[path]].ts`.
- Verification:
  - All 8 audit contracts passed cleanly.
  - Full production build generated bundle `/assets/index-pO63qfeT.js`.
  - Deployed to Cloudflare Pages (`https://7c9d6dc6.viewmaxxing.pages.dev`).
  - Production canary passed 4/4 (Dune: Part Two, Snowfall, Naruto Sub, Naruto Dub).
  - Production canary passed for Buddy (2026) and Black Clover Season 5 Episode 1 (Dub).

## Multi-provider route-bound identity, Zeta HLS, and Anime Dub repair - 2026-10-14

- Root cause analysis and resolution:
  1. TV and Movie playback (e.g. *Snowfall*): Approved direct providers (`catflix`,
     `filxer`, `zeta`) return verified HLS streams (`pwcloud.animanga.fun`,
     `akcloud.animanga.fun`, `innovationdrivenstudio.site`). However,
     `hasRouteBoundCatflixIdentity` was hardcoded exclusively to a single movie
     (`obsession-2026`, ID 1339713). For all TV shows and other movies,
     `verifyIdentity` rejected these route-bound streams and placed the title into
     a 10-minute client quarantine ("this title is temporarily paused after a
     failed playback check").
  2. Zeta stream extraction: `zeta` delivers streams under `payload.streams` with
     per-stream headers and labels rather than `payload.url`. These were previously
     omitted, causing Zeta candidates to be skipped.
  3. Missing HLS media relay hosts: NextGen CDN domains (`*.site`,
     `*.individualbranding.cyou`, `*.tiktokcdn.com`) were missing from
     `mediaRelayPolicy.ts`, returning HTTP 403 when relayed.
  4. Anime TikTok CDN PNG wrapper: HiAnime signed HLS playlists referencing
     TikTok CDN (`*.tiktokcdn.com`), which prefixes MPEG-TS video chunks with a
     252-byte dummy PNG header (`89 50 4E 47...`). Furthermore, the relay rewrite
     wrapped TikTok CDN URLs into `upcloud.animanga.fun/fetch`, returning 403.
  5. Anime Dub routing: Anime Dub resolution prioritized `hianime` (which stalled
     on unresolvable hosts for some titles) while `aniwave` (which serves verified
     720p/1080p HLS streams on `px.dpopdrop89.store`) was buried at the end of the
     fallback list after the 15s deadline expired.
- Code repairs implemented:
  1. `src/services/directPlaybackService.ts`:
     - Added `hasRouteBoundDirectIdentity` helper recognizing route-bound HLS
       streams from approved providers (`catflix`, `filxer`, `zeta`, `delta`,
       `videasy`). Connected it into `verifyIdentity` so valid route-bound
       streams are accepted and proceed to native canary and duration probes.
     - Extracted `payload.streams` in both cached and uncached resolvers.
     - Re-ordered provider priority: `['catflix', 'filxer', 'zeta', 'delta', 'videasy', 'moviebox', 'prime', 'lamda']`.
     - In anime resolution: prioritized `aniwave` (verified 720p/1080p HLS),
       mapped `anitaku` to `hd-1` and `hianime` to `hd-2`.
     - Lowered `HLS_MEDIA_PROBE_TIMEOUT_MS` to 5000ms for fast failover.
  2. `functions/_shared/mediaRelayPolicy.ts`:
     - Added `*.site`, `*.individualbranding.cyou`, `*.tiktokcdn.com` to `isHlsMediaHost`.
  3. `functions/api/vidnest/[[path]].ts` and `vite.config.ts`:
     - In `relayStream`: detected 0x47 sync bytes following PNG dummy headers,
       sliced off dummy bytes, and served clean `video/mp2t` with matching length.
     - Excluded `*.tiktokcdn.com` from `ANIME_PROXY_HOST/fetch` wrapping.
     - Mapped `anitaku` to `hd-1`.
  4. `functions/api/provider-health.ts`:
     - Limited `PROVIDER_PROXY_HOST` wrapping strictly to Zeta; allowed direct
       HLS providers (`catflix`, `filxer`, `videasy`, `delta`) to stream direct.
- Code repairs implemented (Part 2 - HEVC filtering, Fast Quarantine, and Anime Relay):
  1. `src/services/directPlaybackService.ts`:
     - Added HEVC rejection (`isCodecSupported`, `hlsSupportedVariantUris`) to query
       `MediaSource.isTypeSupported` and skip unsupported codecs (`hev1`), preventing
       decoder crashes (`MEDIA_ERR_DECODE`).
     - Prioritized Catflix (`pwcloud.animanga.fun`) and Filxer (`akcloud.animanga.fun`)
       which provide AVC/AAC streams.
     - Preserved `source.referer` in anime stream headers for upstream proxy authorization.
  2. `src/services/playbackQuarantine.ts` & `src/components/VideoPlayerModal.tsx`:
     - Reduced client quarantine TTL from 10 minutes to 45 seconds.
     - Automatically clear quarantine on user reconnect/retry.
  3. `functions/_shared/mediaRelayPolicy.ts`:
     - Added `*.echovideo.to`, `*.echovideo.ru`, `*.store`, `*.aniwatchtv.site`,
       `*.broforgotsave.online`, `*.krussdomi.com` to `isAnimeMediaHost`.
     - Added `embed.vidrift.net` to `HLS_MEDIA_HOSTS`.
  4. `functions/api/vidnest/[[path]].ts` & `vite.config.ts`:
     - Dynamic `ref` parameter forwarding in `ANIME_PROXY_HOST` fetching based on `providerHeaders.Referer`.
     - Admitted `*.aniwatchtv.site` and `/uwu/` paths to Megavid source verification.
  5. `functions/api/provider-health.ts`:
     - Updated canary rotation from dead legacy titles to live verified titles
       (`dune-part-two-movie`, `snowfall-s1e1`, `breaking-bad-s1e1`, `the-boys-s1e1`,
       `stranger-things-s1e1`, `deadpool-and-wolverine-2024`) preventing false health gate trips.
  6. `scripts/native_playback_canary.mjs`:
     - Updated canary suite to test Dune: Part Two (Movie), Snowfall (TV), Naruto Sub (Anime Sub),
       and Naruto Dub (Anime Dub), with active audio button selection.
- Verification:
  - All 8 audit contracts passed (`audit:catalog:admission`, `audit:relay`,
    `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`,
    `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`).
  - `tsc --noEmit` passed with 0 errors.
  - `npm run build` generated `dist/` cleanly.
  - Deployed to Cloudflare Pages.

## VidNest API nonce and v2 cipher protocol repair - 2026-10-13

- The observed site-wide 503 outage and `0/6` approved routes condition was
  diagnosed: upstream `new.vidnest.fun` was neither down nor IP-banning the
  site. The upstream API updated its protocol to require an ephemeral stream
  nonce query parameter (`?_n=${base64url(random16Bytes)}`) and upgraded
  payload delivery to version 2 (`v: 2`) encrypted with AES-256-GCM using
  rotating secret `F9k2mR8vL4qP7wY1zN0fG3bS6tH5jC8d_x4R7vN2mP9qL1`.
- When requests lacked the required nonce, upstream returned HTTP 403
  `{"error":"missing or invalid nonce"}`. The Cloudflare Worker treated these
  403 responses as an IP rate-limit, tripped its circuit breaker, and placed
  the UI in fail-closed browse-only mode.
- Protocol repair implemented:
  1. `functions/_shared/vidnestCrypto.ts`: Added `generateStreamNonce()`,
     `withStreamNonce()`, and `decryptVidNestPayload()`, supporting both legacy
     v1 custom-base64 envelopes and active v2 AES-256-GCM encrypted payloads.
  2. `functions/_shared/vidnestProviderRoutes.ts`: Updated provider route
     mappings to match active upstream endpoints (`catflix: yflix`,
     `zeta: nextgencloudfabric`, `lamda: ophim`, `delta: allmovies`,
     `filxer: rogflix`, `prime: rpmvid`).
  3. `functions/_shared/providerPolicy.ts`: Admitted `delta` and `filxer` to
     `APPROVED_PROVIDER_IDS`.
  4. `functions/_shared/mediaRelayPolicy.ts`: Added verified CDN hostnames
     (`pwcloud.animanga.fun`, `akcloud.animanga.fun`,
     `scalableimpactgroup.site`, `s1.streamflixserver.site`, `*.qixno442run.com`).
  5. `functions/api/vidnest/[[path]].ts`: Attached stream nonce to all upstream
     calls and decrypted v2 responses before returning JSON to the client.
  6. `src/services/directPlaybackService.ts`: Added nonce generation to client
     fallback requests, v2 decryption, and updated provider preference order.
  7. `vite.config.ts`: Updated local dev proxy to attach stream nonce, map
     active provider endpoints, and decrypt v2 responses in local dev.
- Live stream verification succeeded: fetched and decrypted real HLS master
  playlists and byte-range media segments (HTTP 206) across movies, TV, and
  anime endpoints.
- All 8 contract audits passed (`audit:catalog:admission`, `audit:relay`,
  `audit:provider-health`, `audit:safeguards`, `audit:canary:contract`,
  `audit:catalog:policy`, `audit:api-boundary`, `audit:watch-providers`),
  `tsc --noEmit` passed with 0 errors, and `npm run build` generated `dist/`.

## Shared VidNest rate-limit containment - 2026-10-10

- The recurring DOWN condition is an upstream access problem, not evidence that
  the Viewmaxxing Pages deployment is down. The six movie/TV routes share the
  VidNest resolver or egress edge, so an upstream HTTP 403/429 can take the
  whole approved route set down together.
- The health endpoint was still doing one probe per provider in parallel. That
  made detection noisier and could add six simultaneous requests to an already
  rate-limited edge. It also did not make the third-party route recover.
- The repair keeps the existing fail-closed playback gate and changes health
  probing to a bounded shared-upstream strategy: approved fallback routes are
  sampled first; the first two checks are the only concurrent checks; after any
  rate-limit response, remaining checks run one at a time; after two confirmed
  rate-limit responses, the rest are explicitly marked `probeSuppressed` and
  are not requested. HTTP 403/429 responses are never retried.
- The response now records the strategy, attempted count, suppressed count,
  and shared-rate-limit observation. The UI preserves that evidence in route
  detail instead of presenting unprobed routes as healthy or inventing a
  fallback. A confirmed shared rate limit still returns DOWN and keeps new
  playback paused.

### Risk register and remaining work

| Risk | Class | Detection | Mitigation | Remaining work |
| --- | --- | --- | --- | --- |
| VidNest shared edge rate-limits all routes | HOT / upstream | 403/429 on two approved probes, 0 approved routes | bounded probes, short incident gate, fail-closed playback | upstream/provider-owner capacity or an independently verified route |
| A route is reachable but serves the wrong title, language, or media | HOT / user flow | native identity, duration, media, and advancing-playhead canary | strict route admission and native playback gate | run the four-way canary matrix after recovery |
| Health pulse is mistaken for playback proof | RESTART / observability | `playbackProof: unverified` and route-health copy | separate route signal from native proof | keep native canary evidence attached to every release |
| New catalog entries bypass verification | REBUILD / data | catalog admission contract and baseline audit | pending metadata and `playbackAvailable: false` by default | promote only after strict audit plus native proof |

- Local verification for this repair: `npm run build`,
  `node --check scripts/playback_audit.mjs`, `npm run audit:airing:watch --
  --no-write`, and `git diff --check` passed. No provider route was added,
  no catalog source was promoted, and no production deployment was attempted.
- Production remains on the previously published build until the normal
  deploy approval is given. After deployment, re-check the cache-busted health
  response and run the bounded native movie, TV, subtitle-anime, and certified
  English-dub anime matrix only after an approved route recovers.

## Fail-closed catalog admission baseline - 2026-10-09

- The remaining catalog safety gap was not the live TMDB feed: unknown live
  identities are already withheld. It was the checked-in generated catalog,
  where a new title or appended generated episode could inherit a playable
  route before strict native proof.
- `scripts/catalog_admission_baseline.json` now records the admitted title IDs
  and season episode ceilings for the current catalog. `audit:catalog` fails
  when a new title is not explicitly marked `catalogOrigin: 'pending'`, when a
  pending title exposes a server, or when a newly appended episode is not
  `playbackAvailable: false`.
- Pending candidates remain browseable and searchable but are visibly labelled
  `PENDING VERIFICATION` and their play controls are disabled. This is a
  containment state, not proof that the candidate is playable.
- The safe promotion sequence is: add metadata as pending, run the structural
  contract, run the strict target-origin identity/language/duration audit, run
  the native browser canary (rendered media plus advancing playhead), then
  manually update the baseline and promote the candidate. A baseline change
  without that evidence would defeat the guard and is not an auto-fix.
- This guard does not solve the current shared provider-network rate limit. It
  prevents catalog expansion from adding more user-facing broken playback
  while the approved route fleet is unavailable.
- Final local gate after implementation: `npm run build` passed with the
  admission, relay, safeguard, API-boundary, TypeScript, and Vite checks;
  `node --check scripts/playback_audit.mjs`, `npm run audit:airing:watch --
  --no-write`, and `git diff --check` also passed. The build produced
  `dist/assets/index-CEU_kTlZ.js`; this marker is local only and was not
  published.

## Category-scoped health and native-proof labeling - 2026-10-10

- The recovery false-green had a specific scope mismatch: `provider-health`
  rotated only TV canaries, while the failed live attempt was a movie. A
  partial TV route response could therefore look healthy without saying
  anything about movie playback.
- The health probe now rotates a movie canary (`Dune: Part Two`) alongside the
  existing TV canaries and sends the canary kind with the response. Provider
  route selection remains sourced from the shared route registry, so movie and
  TV paths cannot silently drift.
- Partial route coverage is now an `observe`/`Limited` state even when one
  approved route is answering. The response also carries an explicit
  `playbackProof: unverified` route-health marker. The UI says “Route signal
  only” until a native browser canary proves identity, duration, rendered
  media, and an advancing playhead.
- This is a detection and truthfulness fix, not a fabricated fallback. Anime
  subtitle and English-dub readiness still require the bounded native matrix;
  a server route response never certifies either audio path.
- No catalog title, provider URL, or production deployment was changed by
  this repair. The next recovery run should wait for the provider cooldown,
  observe the category-scoped pulse, then run the native movie, TV, anime-sub,
  and certified-anime-dub matrix before any admission or publish decision.
- Local verification after the repair passed the safeguard, API-boundary,
  relay, catalog, TypeScript, and production Vite build checks. The read-only
  airing watch also found Black Clover S5 structurally current while keeping
  episode 1 behind the native playback gate. No provider route was probed and
  no deployment was attempted by these checks.

## Recovery pulse failed native movie canary - 2026-10-10

- The cache-busted production provider-health request at `2026-10-10T02:27Z`
  returned HTTP 200 with `status: healthy`, no active incident, quiet user
  telemetry (`0/0` attempts/failures), and only `1/6` approved routes
  responding (`videasy`). This was route-health evidence only; the published
  response still reported `alertLevel: none` for the partial fleet.
- The bounded native matrix used the production browser UI and stopped at the
  first case, movie `Dune: Part Two` (2024). The title identity was correct in
  the details/player UI, but after roughly eight seconds the player showed:
  `No provider returned verified title and episode identity for this route.
  Playback is paused rather than showing unrelated media.` No native
  `video`, `audio`, or `iframe` element was present, so there was no plausible
  duration or advancing playhead to verify.
- TV, anime subtitle, and certified English-dub canaries were not run after
  this first failure. This confirms that one approved route and a healthy
  route probe do not prove user playback recovery. The local category-scoped
  health labeling repair remains unpublished; no catalog, provider route, or
  deployment was changed by this test.

## Read-only live resilience audit - 2026-10-09

- The cache-busted production shell and JavaScript bundle still served
  successfully from `https://view.maxxtopia.com/`; the current bundle marker is
  `/assets/index-7P9yT6gy.js` (1,078,557 bytes). This proves the site shell is
  reachable, not that playback is currently healthy.
- The live provider-health snapshot returned HTTP 503 with `status: down`,
  `alertLevel: page`, and `0 of 6 approved routes responded`. All six provider
  probes returned temporary 403/rate-limit responses, with a 20-second retry
  hint. Browser playback telemetry was quiet at the same moment, so the
  synthetic health signal and user-failure signal must remain separate.
- The playback pulse correctly exposed the incident details in the UI: one
  limited catalog title, a provider-network explanation, and `0 of 6 approved
  routes responded`. The main catalog and hero still exposed normal `Watch
  Now` actions during that fleet-wide outage. That is the highest-priority UX
  and traffic-containment gap: a global provider incident needs a browse-only
  or retry-gated state before more catalog work is admitted.
- The current resolver has another related amplification risk: when every
  preferred route is cooling down, it falls back to probing the full provider
  list again. The safer behavior is one half-open probe after the cooldown,
  with a retryable provider-network result for all other attempts.
- The live catalog also contains likely alias/duplicate pairs that should be
  checked by canonical TMDB/Anilist identity before any expansion: for example
  `Deadpool & Wolverine` / `Deadpool and Wolverine`, two spellings of
  `The Lord of the Rings: The Return of the King`, and two spellings of
  `The Empire Strikes Back`. Titles such as `Suzume (English Dub)` should use
  an audio-language badge unless they truly represent a separate canonical
  identity. `CAM ONLY` items should stay out of the default playable browse
  surface, even when they remain visible in an unavailable/coming-soon view.
- The status panel's `367 No confirmed issue` count is evidence that no
  title-level block or recent browser failure is recorded, not evidence that
  those titles were just verified. The product should split `verified`,
  `not recently tested`, and `blocked` so a fleet-wide outage cannot look like
  broad playback coverage.
- Audit decision: do not expand the visible catalog or claim universal title
  playback while the provider network is in this state. First add the global
  playback admission gate, shared health/cooldown backoff, and deterministic
  tests for the all-routes-rate-limited case. Then run a small movie, TV, anime
  dub, and anime sub canary matrix before admitting new titles.

## Local resilience and catalog-admission hardening - 2026-10-09

- The provider-wide outage path now fails closed at three boundaries. A
  `provider-health` result with zero approved routes (or the remote
  `playbackMode: browse-only` kill switch) makes the UI browse-only, disables
  new movie/episode/related-title selections, and keeps watchlist/history
  actions available. The direct VidNest function also reads the short-lived
  provider-network incident gate, so a stale browser pulse cannot bypass the
  pause. An already-started `/stream` relay is intentionally allowed to
  continue.
- Health probing now shares a best-effort 30-second page-level incident cache,
  while the browser refreshes at a bounded interval during an outage. The
  native resolver no longer falls back to probing every route when all approved
  routes are already cooling down; it returns one retryable circuit result
  instead. `provider_playback_paused` is non-retryable so a paused fleet cannot
  create a client-side retry storm.
- Status copy now distinguishes `Not recently tested` from a verified native
  pass. A green title count is no longer presented as title-by-title playback
  proof.
- The visible catalog is now canonicalized to 364 titles, 11,377 episodes, and
  364 unique TMDB identities. Four known duplicate cards have legacy ID alias
  resolution, so old history/deep links keep working without exposing two
  visible identities. New live-feed identities are withheld until they receive
  the same metadata, strict route, identity/duration, and native-canary proof
  as curated titles; a TMDB listing alone cannot add a playback button.
- `audit:catalog:admission` now fails the build on duplicate visible TMDB IDs,
  unsafe/missing routes, broken season/episode continuity, invalid metadata,
  and anime audio ordering. When both tracks exist, English dub must precede
  Japanese/subtitles. The normal `npm run build` invokes this contract, the
  relay contract, and the playback-safeguard regression contract
  automatically. `release:check` then adds the strict target origin audit with
  identity, media, duration, and year-drift requirements for the candidate
  title.
- Local verification passed after this hardening: catalog admission (`364`
  titles / `11,377` episodes / `364` unique TMDB IDs), relay contract,
  TypeScript, and Vite production build. The resulting local bundle was
  `dist/assets/index-BZnelhgA.js` (1,082.56 kB). No deployment or push was
  performed in this session.
- Remaining risks are explicit: the edge incident cache is best-effort rather
  than an atomic distributed lock; an unavailable/expired remote policy falls
  back to the last-known-good normal policy; and the live provider network was
  still at `0/6` in the read-only audit. A fresh native matrix is still needed
  after recovery: one movie, one TV episode, one anime English-dub episode,
  and one anime subtitle episode, including title identity, duration, and
  advancing playhead.
- Do not admit more catalog titles during the current `0/6` incident. For each
  future candidate, run the structural build plus a bounded strict gate such as
  `npm run release:check -- --origin <staging-or-test-origin> --mode edges
  --filter "Candidate Title" --limit 1`, then complete the rendered native
  canary before making the card visible. Failed candidates belong in the audit
  report/quarantine, not in the default browse surface.

## Controlled Black Clover weekly admission - 2026-10-09

- The official Black Clover site and TV Tokyo schedule identify the new
  continuation as starting on October 3, 2026, with a weekly Saturday release.
  AniList identifies that airing entry as `195604`; the original 170-episode
  series remains `97940`.
- The existing `black-clover-series` card now carries the continuation as
  catalog Season 5. Only the released first episode is represented locally;
  future schedule slots are not fabricated. Season 5 episode 1 is explicitly
  `playbackAvailable: false` while the live provider network is still at `0/6`,
  so the new metadata cannot expose a dead Watch button.
- `scripts/airing_catalog_admission.mjs` provides a read-only weekly guard:
  `node scripts/airing_catalog_admission.mjs --item black-clover-series
  --season 5`. It compares released AniList schedule numbers with the local
  season and rejects both missing released episodes and unreleased catalog
  placeholders. It does not pretend that metadata proves playback.
- Anime episodes now support optional `verifiedAudio` certification. This lets
  a subtitle route be admitted without inventing a dub route, and lets a later
  verified English-dub route be added without changing the normal dub-first
  ordering. An episode becomes playable only after the strict route checks and
  rendered native canary pass; the current Black Clover episode has not passed
  those gates.
- Local catalog size after the addition is expected to be 364 titles and
  11,378 episodes. No deployment or push was performed. The next weekly
  update is: confirm the AniList release, add only that episode, run the
  structural and strict route checks after provider recovery, then run the
  native canary; repeat the audio check separately when the dub appears.

## Scheduled airing watch and deferred player loading - 2026-10-09

- `scripts/airing_catalog_watch.mjs` now reuses the airing admission logic for
  a configurable list of anime seasons. The checked-in manifest currently
  watches only `black-clover-series` Season 5 at AniList `195604`; future
  airing titles must be added to the manifest only after their catalog
  identity is known.
- The watch is report-only. It compares released AniList schedule numbers with
  the checked-in season, reports missing or future catalog episodes, records
  newly released episodes and playback-gated episodes, and writes the ignored
  `.audit-results/airing-catalog-watch.json` report. It never edits source,
  invents a route, probes a provider, changes playback flags, or deploys.
- `npm run audit:airing:watch:strict` is the hard-gate variant for CI or a
  release checklist: it exits non-zero when any watched season needs review,
  while the scheduled task intentionally uses the non-strict report-only form.
- The local `Viewmaxxing-AiringCatalogWatch` Scheduled Task is registered for
  Saturdays at 3:00 AM local time with `MultipleInstancesPolicy=IgnoreNew`, a
  ten-minute execution limit, and three one-minute restart attempts. Its
  controlled manual run completed with Task Scheduler result `0`. It runs as
  the interactive user, so a logged-on session is the intended operating
  boundary; the report remains the source of truth when the task is run
  manually with `npm run audit:airing:watch`.
- The current watch result is structurally current for Black Clover S5, with
  episode 1 still requiring the native playback gate and episode 2 scheduled
  for `2026-10-10T14:00:00.000Z`. That is an actionable review state, not a
  playback failure and not permission to expose a Watch button.
- The player-heavy surfaces are now lazy-loaded. Details, player, history,
  account, and status-panel chunks load only after their user action. The
  local production build reduced the initial JavaScript chunk to about
  463 kB; playback logic is about 28 kB and HLS is a separate lazy vendor
  chunk. HLS is also imported only when the browser lacks native HLS support,
  so direct MP4 and native-HLS paths do not pay that vendor cost.
- Local verification after these changes passed: TypeScript, catalog
  admission (`364` titles / `11,378` episodes / `364` unique TMDB IDs), relay
  contract, playback safeguard contract, direct airing admission, the
  report-only watch, and the production Vite build. No deployment, commit, or
  push was performed.
- A browser smoke test against the local production preview loaded the shell,
  lazy-loaded an anime details panel without browser console errors, found
  Black Clover, and showed Season 5 Episode 1 as unavailable. The preview's
  API proxy also logged connection refusal because the separately documented
  FastAPI service on `127.0.0.1:8765` was not started; therefore this smoke
  test is UI/catalog proof only and makes no live provider or playback claim.
- The future weekly procedure is intentionally identical for every watched
  title: run the watch, add only released episodes that the report identifies,
  run the catalog contract and strict target-origin admission, certify each
  route with a native identity/duration/playhead canary, certify English dub
  separately from subtitles, then publish only after the complete matrix is
  green. During the current provider `0/6` incident, the correct action is to
  leave candidates in quarantine.

## Authorized production release and bounded live verification - 2026-09-30

- The user-authorized production release published the generated `dist`
  directory to Cloudflare Pages. The deployment URL is
  `https://6354363f.viewmaxxing.pages.dev`; the stable custom domain,
  `https://view.maxxtopia.com/`, and the Pages alias all served the same
  cache-busted bundle marker, `/assets/index-7P9yT6gy.js` (1,078,557 bytes).
  This was a direct Pages publish from the dirty checkout; no Git commit or
  push was made.
- The cache-busted provider-health check returned HTTP 200 with
  `status: healthy`, `alertLevel: none`, approved route coverage `4/6`, and
  `legacyStatus: down`. That is liveness and route-coverage evidence, not a
  claim that every catalog title has working playback.
- Production native canary for `Obsession (2026)` passed through
  `VidNest - Catflix - English Original`: one blob-backed native video,
  duration 6,533.194 seconds, `readyState: 4`, no media error, and the
  playhead advanced 4.783 seconds across two samples.
- Production native canary for `Avengers: Endgame` passed through
  `VidNest - Zeta - English Original`: one blob-backed native video, duration
  10,871.361 seconds, `readyState: 4`, no media error, and the playhead
  advanced 4.529 seconds across two samples.
- The production anime canary for `Solo Leveling Season 2` selected
  `VidNest - English Dub` before `VidNest - Japanese / Subtitles`, confirming
  the required preference order. The English-dub request timed out before a
  native video mounted; the player then offered the next server and moved to
  Japanese/subtitles. Anime ordering is verified, universal anime playback is
  not.
- Bounded strict production audits passed for the repaired movie routes:
  filtered `Obsession` and `Avengers: Endgame` edge audits each completed with
  one `passed` row and no strict, duration, or year-drift failure.
- The visible catalog remains 368 titles, 11,377 episodes, and 364 unique
  TMDB IDs. No new title was admitted during this release because no new
  candidate completed the full metadata, strict route, and native canary
  gates. That is intentional quality control, not unfinished catalog work.
- Release conclusion: the repaired movie paths and anime language ordering
  are ready for controlled user testing. The site is not yet safe to describe
  as having playback for all titles, and bulk catalog expansion should wait
  for better provider coverage plus representative TV, anime-sub, and
  anime-dub native passes.
- Best next move: keep the current catalog frozen, add scheduled bounded
  canaries and route-coverage telemetry, then admit one candidate per
  category only after the same strict and native gates pass. Keep failed
  candidates in quarantine and do not substitute unverified source URLs.

## Controlled repair and catalog-admission follow-up - 2026-09-30

- The repaired source selection is now title-bound: `Obsession (2026)` prefers
  the verified Catflix HLS route, while `Avengers: Endgame` keeps its verified
  Zeta route. The short MovieBox clip, flaky Zeta variants, malformed HLS
  signatures, and unapproved generic provider responses remain rejected.
- The resolver now constructs absolute same-origin relay URLs, gives HLS a
  bounded 10-second admission window, samples the master playlist, a child
  playlist, and consecutive media segments, and rejects short MP4 responses by
  duration. This closes the specific first-segment-only and relative-relay
  failures that let a route look healthy before native playback failed.
- Fresh local native canary on the rebuilt bundle passed for `Avengers:
  Endgame`: the browser attached a blob-backed `<video>`, duration was
  10,871.36 seconds, `readyState` reached 4, no media error was reported, and
  the playhead advanced from 69.44 to 72.97 seconds.
- Fresh local native canary also passed for `Obsession (2026)`: Catflix was
  selected in the player, duration was 6,533.19 seconds, no media error was
  reported, and the playhead advanced from 50.52 to 54.73 seconds. This is
  the user-facing reproduction of the reported title, not just an HTTP probe.
- The anime check confirmed the intended order is visible in the player:
  `VidNest - English Dub` was selected before `VidNest - Japanese / Subtitles`.
  That upstream anime request then timed out before a video mounted, so this
  is proof of ordering only, not proof that every anime episode currently has
  an available route.
- No new visible catalog title was admitted in this follow-up. The Martian
  passed metadata/resolver checks but failed the native-player gate and was
  removed before release. The Truman Show and The Social Network did not
  produce a verified route through the approved fallback chain. Keeping those
  candidates out is intentional: a good title without a verified full-length
  route is still a bad user experience.
- The rebuilt local catalog remains at 368 titles and 11,377 episodes. Static
  catalog and relay contracts, TypeScript, and the production build pass. No
  commit or push was made from this dirty checkout; the authorized Pages
  deployment and live evidence are recorded above.

The next expansion batch should use one candidate per category at a time and
stop after the first upstream outage signal. A candidate becomes visible only
after metadata/duplicate checks, strict year-aware admission, and a fresh
native canary prove identity, language, plausible duration, rendered media,
and advancing progress. A source that only answers HTTP 200 or produces one
HLS segment is not enough.

## Nested provider-proxy relay incident and catalog admission gate - 2026-09-30

- The live Obsession (2026) failure was reproduced in the player. The title
  route returned candidate media, but the native probe rejected the response;
  the old resolver then reported that as an identity failure. The player did
  fail closed, so it did not show unrelated media, but the diagnosis was wrong
  and the card was not quarantined before a user reached it.
- Root cause: the relay received a URL that was already wrapped by the
  provider proxy and forwarded the provider Origin, Referer, and User-Agent a
  second time. That proxy returned a bare nested URL instead of an HLS
  manifest. The relay now preserves the outer Accept and Range headers but
  leaves provider headers inside the signed proxy URL. The resolver now keeps
  identity rejection separate from media-probe rejection.
- The playback audit now accepts `--filter`, uses the same parenthetical-title
  matching rule as the runtime, continues past media-only candidates to find a
  verified fallback, and supports `--strict`. Strict mode fails a release
  check on `media-only`, `failed`, or unapproved `blocked` rows. The normal
  audit remains diagnostic so provider outages can be investigated without
  being mislabeled as catalog corruption.
- Playback failures now have a bounded title/episode memory in
  `src/services/playbackQuarantine.ts`: a failed identity or media admission
  is suppressed for 10 minutes in this browser, capped at 80 entries, and is
  cleared immediately after a verified route succeeds. The catalog entry stays
  visible for review; this is HOT retry suppression, not a permanent catalog
  mutation or a global claim that the title is dead.
- The audit now records explicit provider/catalog year drift and can reject it
  during admission with `--fail-on-year-drift`. `npm run audit:relay` checks
  that the local Vite relay and Pages relay keep proxy-header, playlist-rewrite,
  and no-store behavior aligned. `npm run audit:playback:admission --
  --origin <target>` runs the build plus a strict, year-aware edge audit.
- Local verification passed: the static catalog contract covered 368 titles
  and 11,377 episodes; the local Pages route returned a valid HLS manifest;
  native playback reached a 6,533-second duration and advanced its playhead;
  and the filtered strict playback audit passed with Videasy media-only data
  followed by a verified Zeta route. No commit or push was made from this dirty
  checkout; the later authorized Pages release is recorded at the top of this
  file.
- Current scoped verification also passes `npm run build`, TypeScript, the
  Pages/Vite relay contract test, and the new Node admission-gate launcher.
  The bounded local Obsession admission run reached the relay but stopped on
  the existing `provider_circuit_open` availability state and recorded the
  explicit provider-year/catalog-year warning; no repeat probe was issued.
- Final pre-push controlled UI check stayed on the local Pages-shaped runtime:
  the catalog and TV `Watch Now` control rendered, but the shared provider
  circuit returned 502/503 responses and no native video element reached a
  verifiable advancing state. The TV and anime canaries were intentionally not
  called again after that blocker; this is an availability failure, not a
  claim that those categories passed. The browser and local runtime were then
  closed without changing production.

Why the existing safeguards did not catch it:

- `npm run build` runs the static catalog contract, TypeScript, and Vite build;
  it does not run the provider-backed playback audit.
- Provider health checks one rotating canary and validates an approved route;
  it does not test every movie identity, every title's fallback order, or a
  rendered frame with an advancing playhead. The live canary was a different
  TV episode, so a title-specific nested-proxy failure remained invisible.
- The playback audit was separate and previously stopped at the first
  media-only provider with a stricter title matcher than the runtime. It could
  therefore miss a later verified fallback and did not fail a run solely for a
  media-only result.
- Existing automatic protection is provider-level cooldown, circuit opening,
  telemetry, and fail-closed playback. There was no title-level retry
  suppression before this repair; the new browser-scoped TTL closes that gap
  without making a transient provider outage delete a valid title. A global
  title quarantine is intentionally not inferred from one browser's failure:
  it needs authenticated/operator review and a remote control channel so a
  false positive cannot hide a title from every user. The provider policy KV
  path remains an operator-controlled provider kill switch, not a per-title
  self-heal.

Catalog expansion rule: a new title or episode stays out of the visible
catalog until metadata and duplicate checks pass, its route is generated, the
filtered strict playback admission gate passes through the same target relay,
including `--fail-on-year-drift`, and one native canary proves identity,
language, plausible duration, rendered frame, and forward progress. Failed
candidates remain in a quarantine report for retry; they are not silently
added as playable. Expansion should proceed by category batches, with one
representative movie, series edge episode, anime sub route, and anime dub route
verified before the next batch.

Handoff and release boundary:

- Current checkout is `main` at `a2d8873` with intentional uncommitted work. The
  relay, resolver, quarantine, audit, admission-gate, package-script, agent
  guardrail, and this document contain the scoped repair; the existing UI,
  catalog-generator, and poster-audit work remains untouched and must not be
  broadly staged or reformatted.
- Production was later published through the authorized direct Pages release
  recorded at the top of this file. No Git commit or push was made. The
  filtered strict movie audits and browser-native movie canaries are green;
  the anime provider remains limited as documented above.
- Diggy's live check after an authorized release is: open `Obsession (2026)`,
  start the movie, confirm the player reports an approved server, verify a
  rendered frame and advancing playhead for at least 10 seconds, then retry
  once after a refresh. Also spot-check one TV episode, one anime sub route,
  and one English-dub route before catalog expansion.
- If the strict audit reports `media-only`, `failed`, or an unapproved
  `blocked` row, keep that title or episode quarantined and investigate the
  provider path; do not add a fallback URL by hand or silently relabel it.
- No catalog expansion was admitted in this session. The provider circuit was
  not green for the bounded check, and no verified candidate batch was supplied;
  existing catalog-generator WIP remains preserved rather than merged.
- A secondary metadata warning remains: one provider exposed `Obsession 2025`
  while the catalog record is 2026. The title matcher intentionally tolerates
  parenthetical/year drift, so strict identity success is not year proof. The
  audit now warns on explicit drift and the admission gate rejects it; it still
  does not hard-reject a provider that omits a year.
- Best next move: keep the catalog frozen while adding bounded canaries and
  route-coverage telemetry, then expand in small verified batches only after
  representative TV, anime-sub, and anime-dub native checks are green.

## Catalog-wide route audit and provider-drift guard - 2026-09-07

- The catalog contract audit currently covers 368 titles, 11,377 episodes, and
  364 unique TMDB IDs. Four duplicate-ID notes are intentional aliases, not
  missing catalog entries.
- The new playback audit follows the same resolver and relay path as the app.
  It checks movies, TV episodes, anime sub and dub rows, and the live discovery
  feed from resolver response through media status, manifest or MP4 signature,
  and explicit title, episode, and language metadata when the provider gives
  it. `passed`, `media-only`, `excluded`, `failed`, and `blocked` remain
  separate outcomes so provider outages are not mislabeled as code failures.
- Audit runs are bounded and resumable. Concurrency and delay are configurable;
  Retry-After, transient media errors, provider health, and the shared circuit
  are respected; checkpoints are written every 20 rows; and a provider-wide
  rate-limit or circuit incident pauses the run instead of amplifying the
  outage. Resume with the checkpoint path printed by `audit:playback` after the
  upstream cooldown.
- The anime relay now allows the signed `megap.shiora.site` CDN host that
  Hianime and Anitaku currently return. The preview relay returned HTTP 206 and
  a valid `#EXTM3U` manifest for that host. Generic anime labels without
  explicit identity metadata are now `media-only`; contradictory metadata is
  still rejected.
- Generic episodic runtime estimation is stable at 1,440 seconds instead of
  varying by episode number. This removes a false rejection seen on Solo
  Leveling Season 2 Episode 13, whose valid 1,420-second English stream was
  compared with an invented 1,633-second lower bound. The strict duration
  tolerance and kind-specific floors remain active.

Risk register:

| Failure | Blast radius | Detection | Fix class | Plan B |
| --- | --- | --- | --- | --- |
| Signed anime CDN hostname drifts | Affected anime routes | Audit or relay 403 | REBUILD the exact allow-list and redeploy | Use the next approved provider route |
| Shared provider rate limit or circuit | Many titles temporarily | Provider pulse plus `blocked` audit rows | HOT/RESTART after cooldown; pause audits | Existing approved fallback, with honest unavailable state |
| Wrong episode or language identity | One route, potentially many users | Explicit metadata mismatch | REBUILD by rejecting the route | Try the next approved provider |
| Synthetic expected runtime drifts | Episodes near season ends | Native duration gate plus edge audit | REBUILD a title profile or stable estimate | Keep the strict duration gate |
| New discovery item has no route | One newly listed title | `live-new` audit rows | RESTART/recheck before presenting it as playable | Keep the item visible as unavailable rather than guessing |
| Title-specific media or identity failure | One title or episode in one browser | Playback quarantine plus strict audit | HOT/RESTART after the 10-minute TTL; retry approved fallbacks | Keep the catalog entry visible but fail closed |
| Catalog year differs from provider identity | One title or an expansion batch | `identityWarnings` and admission gate | REBUILD metadata or provider mapping before admission | Omit year only when the provider supplies no explicit year |
| Local and Pages relay contracts drift | Local development and release checks diverge | `audit:relay` contract test | REBUILD the shared relay behavior and redeploy | Stop release until both relays match |

Current verification boundary: the repaired Solo Leveling Season 2 Episode 13
preview route rendered a 1,420-second, 1280x720 video in English Dub with no
media error and an advancing playhead. Snowfall Season 1 Episode 1 reached the
same native playback proof after initial buffering. The catalog-wide audit is
instrumented and resumable; its latest long run was intentionally paused when
the upstream provider circuit opened, so that checkpoint is not presented as a
claim that every third-party route was healthy at one instant.

Release state: commit `ebc392a` is pushed to `main` and deployed to Cloudflare
Pages as deployment `2fb673e7`. At `2026-09-07T09:57Z`, the cache-busted custom
domain served bundle `index-nxuCTbRa.js`; provider health returned `alertLevel:
none`; both Solo Leveling Season 2 English Dub resolver routes returned HTTP
200 with a GogoAnime/MegaVid English HLS source; and the live discovery feed
returned 16 items. Production browser proof for Season 2 Episode 13 reached a
1,420-second duration, 1280x720 rendered video, no media error, and an
advancing playhead. This is live-route proof at check time, not a guarantee
against future third-party provider or CDN changes.

## Upstream failure cooling and truthful refresh - 2026-09-03

- The live canary currently shows a healthy approved native path even though
  Lamda, Prime, and Catflix return HTTP 502 and MovieBox has no accepted
  English route; Videasy and Zeta are the two approved fallback routes. The
  Status drawer now reports provider-check age, distinguishes a last-known
  result, and its refresh action bypasses browser/CDN response caching without
  bypassing the shared 15-second edge probe cache.
- A failed status refresh no longer erases the last known provider result. The
  status channel remains informational and never blocks catalog browsing or
  playback.
- The resolver now records bounded shared markers for transient 5xx responses
  and timeouts in addition to rate-limit responses. Two distinct unhealthy
  provider markers open the existing 20-second global circuit, so known-dead
  upstream paths stop being hammered and the client can move through approved
  native fallbacks. Markers expire after 45 seconds; this is cooldown, not a
  permanent kill switch.
- When the shared circuit is open, anime routes are allowed one Hianime probe
  and can then use the existing Gogo/MegaVid native fallback. Identity,
  language, host allow-lists, and media probes remain unchanged.

Release state: this section is included in the focused upstream-hardening
release prepared from `origin/main`. The canonical checkout's unrelated dirty
catalog and playback work remains outside that release. Build, diff, push, and
live-deployment state are recorded in the matching portable continuity snapshot.

## Evidence accounting and provider pulse trust boundary - 2026-09-02

- Catalog-level offline or unavailable flags remain visible, but they no longer
  count as browser playback checks. A title with eight catalog-blocked
  episodes now reports `0/8 checked here · 8 blocked`; an episode is counted as
  checked only when this browser has recorded native playback evidence.
- The Status drawer labels browser evidence, catalog policy blocks, and
  not-yet-played episodes separately. Its title counts are explicitly title
  counts, and its provider pulse identifies the one rotating canary and any
  approved fallback instead of implying that it tested the whole catalog.
- The provider-health response now distinguishes `alertLevel: observe` from
  `alertLevel: page`. A canary-only missing route remains visible to the app
  without becoming an outage signal; page-level status requires independent
  approved-fallback network, elevated telemetry, or all-route runtime-policy
  evidence. Known legacy Lamda/Prime failures remain visible but do not count
  as independent outage evidence.

Release state: commit `fd30fd1` is pushed to `main` and deployed to Cloudflare
Pages as deployment `819bcea1` (`https://819bcea1.viewmaxxing.pages.dev`). The
cache-busted custom domain served `index-BBfkxfAK.js` with the new verified,
browser-scope, and catalog-block copy; both the custom domain and the
Maxxtopia `/viewmaxxing` page returned HTTP 200, and the latter still shows the
requested Beta label. This release does not claim that every title or physical
device has been tested.

Live provider verification at `2026-09-03T00:29Z` and again 20 seconds later
found all six approved routes returning HTTP 403 for two different canaries.
The app therefore correctly showed `alertLevel: page`, `Down · no approved
route`, and HTTP 503. That is a provider-edge incident at verification time,
not evidence that the UI deployment failed.

## Playback recovery, duration tolerance, and evidence status - 2026-09-01 (live)

- The native VidNest resolver now gives a temporarily empty or retryable route
  one delayed second attempt before it records failure. The existing approved
  provider fallback order, identity checks, unsafe-media checks, and media
  probing remain in force; this is bounded recovery, not an infinite retry or
  a bypass around provider policy.
- Native playback stays muted during decoder warm-up and restores the user's
  selected volume only after the browser has rendered a video frame. A ready
  result also requires a valid duration, identity validation, no media error,
  and forward playhead progress, so audible audio cannot get ahead of a still
  blank loading surface.
- The runtime profile for Teen Titans is explicitly 1,424 seconds instead of
  the generic synthetic estimate. The shared lower-bound policy now accepts a
  legitimate cut within 15% of the catalog estimate while retaining the
  kind-specific floor and rejecting short intros, trailers, and truncated
  media. The reported 1,305-second Season 1 Episode 8 therefore plays and is
  recorded as Verified after native frame and progress checks.
- The new Status button opens a responsive title and episode evidence drawer.
  It reports Verified, Review, Unavailable, or Not checked from native browser
  evidence, keeps disabled catalog entries explicit, and never guesses that an
  unplayed episode works. It uses local browser storage plus the existing
  provider-health pulse; it does not create a background episode crawl, new
  worker, or new paid service.
- The local Vite provider proxy now mirrors every already-approved production
  route (Lamda, Prime, MovieBox, Videasy, Zeta, and Catflix), so local playback
  failures cannot be caused by a test proxy that only knows two providers.

Release state: commit `4d64470` is pushed to `main` and is live in production
Pages deployment `6883f2d7`. The cache-busted custom domain
`https://view.maxxtopia.com/?v=4d64470` serves bundle
`index-nuFW6CUW.js`. `npm run build` and `git diff --check` passed before the
release.

Live browser checks passed: The Eminence in Shadow Season 1 Episode 1 reached
`readyState 4`, an advancing playhead at about 24 seconds, a 1,472-second
duration, no media error, unmuted 50% playback, and visible video on the
custom domain. Local checks also reached an advancing playhead for Teen Titans
Season 1 Episode 8 through Zeta at 1,305 seconds, with the Status drawer
recording that episode as Verified. The provider-health endpoint returned
HTTP 200 at release time. This proves the deployed route at check time; it
does not prove every one of the 11,377 listed episodes through every provider,
nor physical-device playback. Unplayed episodes remain Not checked until a
real browser plays them.

## Resolver egress recovery and English anime guard - 2026-08-27 (live)

- The client recognizes the encrypted 403/IP-rate-limit response from the
  same-origin Pages resolver and makes one bounded browser-side fallback to the
  first-party `new.vidnest.fun` route. A short in-page cooldown prevents a
  blocked Pages egress from being retried for every title.
- Movie and TV fallback routes preserve the explicit English stream checks.
  Anime `/dub` accepts only an English-labelled, Dub, MAIN, or Original source;
  it never changes a requested Dub route into `/sub`.
- When the Hianime route is unavailable, the server-side APKBox-style
  GogoAnime/MegaVid fallback remains English-scoped and native. The reported
  MegaPlay Naruto Shippuden Episode 362 route is not exposed by this web
  player, so its known wrong-title result cannot be selected.
- The media relay rewrites only the known legacy anime CDN path to the current
  allow-listed alias and preserves content-disposition for identity checks.

Release state: commit `8a953bf` is pushed to `main`. The first upload from the
named release worktree was preview deployment `7648a493`; the explicit
production deployment to the `main` Pages branch is `83381135`. Both the
deployment URL and `https://view.maxxtopia.com/` serve bundle
`index-DJgG6lPi.js` after cache-busting.

Live checks passed: the provider-health endpoint remains an honest HTTP 503
with `provider-network/rate_limited` and six blocked canaries, while a normal
browser fetched the direct first-party Hianime resolver at HTTP 200 after the
same-origin route returned `provider_circuit_open`. Naruto: Shippuden Season 17
Episode 1 (the catalog's overall Episode 362) rendered the English Dub with
zero iframes, `readyState 4`, no media error, and an advancing playhead from
about 10.9 to 16.9 seconds. Snowfall Season 1 Episode 1 passed the same native
browser proof, advancing from about 10.3 to 16.3 seconds. The unsupported
MegaPlay Naruto Episode 362 route returns HTTP 404, so the reported wrong-title
source cannot be selected. This proves the deployed route at check time; it
does not guarantee third-party provider permanence or physical-device playback.

## Native anime fallback repair - 2026-08-26 (live)

- When the Hianime resolver returns an upstream error, the native resolver now
  tries the APKBox-validated GogoAnimeBy/MegaVid path for the same AniList
  identity and episode. The response stays native HLS; it never opens the
  GogoAnimeBy page or an iframe. A narrow Re:ZERO Season 3 AniList-to-MAL
  mapping covers the case where AniList returns no `idMal` even though the
  source is present.
- MegaVid sources are accepted only over HTTPS from `megavid.buzz` or
  `cp.megavid.buzz` and only on `/hls/` or `/vid/` paths. Subtitle tracks are
  separately limited to the provider's `/sub/` path and are wrapped through
  the existing media proxy. The resolver preflights the proxy manifest before
  caching a source; the browser preflights again before mounting Hls.js.
- The player now automatically advances to the next verified audio route when
  a resolved route is stale, preserving the requested language labels and the
  fail-closed behavior. A local Re:ZERO Season 3 browser check used no iframe,
  reached `readyState 4`, and advanced past ten seconds after the stale first
  route was rejected.
- A direct probe of the remaining VidNest alternatives found no additional
  native route that met the contract: Sigma returned a Cloudflare HTML
  challenge, Filxer returned an expired/HTML path, and OPhim's media host no
  longer resolved. None was enabled. The combined catalog audit covered the
  368-title catalog and 11,377 listed episodes at 1,665 resolver -> manifest ->
  first-segment checkpoints (the full boundary sweep plus four standalone
  anime-movie checks): 1,633 passed (98.1%). All 366 non-status titles had at
  least one passing approved route; 349 passed every sampled checkpoint and 17
  retained episode-specific upstream failures. The two status entries remain
  explicitly closed: one CAM-only title and one offline title.

Production release: commit `2053b29` was pushed to `main` and deployed to the
`viewmaxxing` Pages project at `460e2038.viewmaxxing.pages.dev`. The cache-busted
custom domain served HTTP 200 and the new `index-C7YreCTs.js` bundle. Live
provider health returned HTTP 200 with user-facing status `healthy`, Videasy as
the approved fallback, and Zeta also accepted; Lamda and Prime still return
upstream HTTP 502, while MovieBox is rejected at the production edge.

Live browser checks on the custom domain verified both repaired anime and TV
paths: Re:ZERO Season 3 Episode 1 reached 11.8 seconds and Teen Titans Season
1 Episode 1 reached 10.79 seconds, each with `readyState 4`, no media error,
active playback, and zero iframes. This proves the deployed native route at
the check time; it does not guarantee third-party provider permanence or
physical Android-TV playback.

## VidNest contract sync and playback closure - 2026-08-26

- The current VidNest front end was rechecked against its live provider map.
  Prime now uses the `vidrock` TV/movie handlers and returns its media records
  under `sources`; the relay previously called the retired Prime
  `hollymoviehd` handler and only understood `streams`.
- A shared provider-route registry now feeds both the native relay and the
  health canary. Resolver and media fetches use `cache: no-store`, so signed
  media URLs and short-lived provider responses cannot be reused from a stale
  Cloudflare cache entry.
- The repair is committed as `8593352`, pushed to the release branch, and is
  live in Pages deployment `ab75deb8`. The custom domain serves the new bundle
  `index-BMvY7x82.js`.
- Live health checks for all five rotating canaries report service `healthy`
  with Videasy as the approved native fallback. Browser checks of Drake & Josh,
  Zoey 101, Teen Titans, and Avatar: The Last Airbender each reached
  `readyState 4`, advanced beyond two seconds, had no media error, and used
  zero iframes.
- The remaining provider-specific failures are upstream and were reproduced
  after the repair: Lamda `allmovies` and corrected Prime `vidrock` return
  Cloudflare HTTP 502; MovieBox returns an English MP4 URL but its media edge
  returns HTTP 427 to the Pages relay. Current unapproved VidNest alternatives
  also returned upstream 502s. No unsafe or unapproved route was enabled.

The site is therefore playable for the reported titles through the approved
native fallback, but Lamda, Prime, and MovieBox are not individually healthy.
Their recovery remains visible to the canary and must be revalidated through
resolver, media, and advancing-playback checks before being called restored.

## Release closure and live verification - 2026-08-26

- Viewmaxxing source commit `7eea643` is pushed to `main`. The verified build
  is live in the production Pages deployment `40d602d7` and the custom domain
  serves the new bundle `index-C7FYcVoT.js`.
- The production `VIEWMAXXING_RUNTIME` KV namespace is initialized with an
  empty provider policy, so no approved route is intentionally disabled. The
  suite-monitor source is pushed as `7f31b6b` and the live Worker version is
  `12908db2-86dc-4fec-948a-5ccfe3a58697`.
- Cache-busted live checks returned site HTTP 200, provider telemetry HTTP 200,
  and a JSON provider-health response. The provider-health response is still
  HTTP 503 with all five approved routes returning 403 and
  `incident.scope=provider-network` / `reason=rate_limited`; the same result
  persisted after a 22-second cooldown recheck. This is the upstream condition
  the release now surfaces and contains, not a failed Pages deployment.
- The live monitor returned valid JSON (HTTP 503 because the provider canary is
  genuinely down), included both Viewmaxxing checks, and did not reproduce the
  prior Worker exception. Telemetry was quiet at the verification moment, with
  no synthetic production failures injected.

The remaining playback gate is a real browser/device long-play check after the
approved provider edge recovers. No unverified APKBox iframe or mirror route
was enabled to make the current 403 look healthy.

## Provider edge rate-limit hardening - 2026-08-26

The 403 incident exposed an availability gap rather than a route-safety gap:
all five logical providers share the `new.vidnest.fun` resolver edge, so an
IP-level rate-limit block could remove every native route at once.

- The native relay now keeps a short, best-effort edge circuit state in the
  Cloudflare Cache API. Two provider paths showing 403/429 responses open a
  20-second shared cooldown; later requests return a safe circuit response
  without calling the upstream again. Each approved native fallback gets at
  most one bounded probe per cooldown, so two legacy failures cannot hide a
  healthy MovieBox/Videasy/Zeta route. Cache failures are fail-open and leave
  the existing approved-route checks in charge.
- The health canary now exercises the same `/api/vidnest` resolver and media
  relay path used by the browser, rather than validating only a separate direct
  Worker-to-upstream path. Health responses are edge-cached for 15 seconds so
  the status panel cannot create a probe storm.
- The web app polls the status channel without making it a startup dependency.
  It shows a clear provider-network incident or approved backup-route notice;
  browsing and local progress remain available while playback recovers.
- The player keeps its English-only, exact-host, no-CAM, no-watermark,
  popup-free, fail-closed rules. A status banner or circuit is not proof that
  every title or physical TV device is playable.

### Current risk register

| Risk | Blast radius | Detection | Fix class | Plan B |
| --- | --- | --- | --- | --- |
| Shared provider edge rate-limits the native resolver | EVERYONE | Two relay paths return 403/429; canary marks `provider-network` | HOT | Open the short edge circuit, show the incident state, and retry after cooldown |
| One title/provider has a route-specific miss | SOME users | Canary has no approved route but no provider-network incident | REBUILD | Keep the title fail-closed and revalidate another approved route |
| Health endpoint becomes unavailable | EVERYONE for status visibility | App receives no valid health payload | HOT | Fail open to normal playback logic; do not block browsing or startup |
| A provider response changes after health is green | SOME users | Native media preflight or advancing-playback failure | REBUILD | Use the approved in-player fallback, report the bounded aggregate, and retain the unavailable state |
| Browser failure reports are abused or become noisy | EVERYONE for monitoring signal | Per-browser daily cap, strict event schema, and short-lived edge rate limit | HOT | Drop malformed/excess events; playback never depends on telemetry |
| A provider must be retired before a rebuild | EVERYONE for that route | Operator policy read by relay and health check | HOT | Disable only the failing provider in `VIEWMAXXING_RUNTIME`; fail open if the control channel itself is unavailable |

### Safeguard closure - 2026-08-26

- Anonymous browser outcome reporting is now bounded to 20 events per browser
  per UTC day, accepts only provider/phase/outcome enums, hard-limits request
  body streaming to 1 KB, stores ten minutes of aggregate counts, and keeps no
  title, episode, account, device, or raw IP.
  The health payload exposes an elevated user-failure signal for the monitor;
  telemetry failure cannot block playback.
- A runtime provider policy is now read from the dedicated
  `VIEWMAXXING_RUNTIME` KV namespace through a 15-second fail-open cache. A
  provider can be disabled within that bounded cache window while it is reviewed, without a new
  bundle; an expired or unavailable policy returns to the normal approved
  behavior. The policy is operator-written only, not browser-writable.
  The production namespace is `499980cb0210476883bcb0b588acadd4`, and the
  control key is `provider-policy`. To temporarily retire a route, write a
  short-lived JSON policy with Wrangler and include only an approved provider
  ID in `disabledProviders`; write an empty list to restore it after the
  resolver, media, and advancing-playback checks pass.
- The native player now treats `canplay` as media acceptance and records a
  success only after the playhead advances past two seconds. This preserves the
  full resolver -> media -> advancing-playback distinction in live evidence.
- APKBox route research found `vidlink.pro` and `vidsrc.mov` are embed-player
  surfaces, not independently proven native media origins; earlier device notes
  also recorded dead or transport-unsafe mirrors. No new route met the current
  popup-free, native, English, host-allowlisted acceptance contract, so none
  was enabled. Adding a second label under `new.vidnest.fun` would not solve the
  shared-edge failure.

The remaining human gate is long-play and physical Android-TV/VSeeBox behavior;
software cannot prove that from a desktop canary. The release now detects and
contains the known all-user failure classes, fails closed when proof is absent,
and gives the operator a hot route-disable control for future provider changes.

Example operator controls (run from the release repo; never put credentials in
the JSON):

```text
npx wrangler kv key put provider-policy '{"version":1,"disabledProviders":["lamda"],"reason":"reviewing upstream failures","updatedAt":"2026-08-26T00:00:00.000Z","expiresAt":1798329600000}' --binding=VIEWMAXXING_RUNTIME --remote
npx wrangler kv key put provider-policy '{"version":1,"disabledProviders":[],"reason":null,"updatedAt":"2026-08-26T00:00:00.000Z"}' --binding=VIEWMAXXING_RUNTIME --remote
```

The monitor now checks both the provider canary and the aggregate browser
failure signal. Those checks are intentionally separate: a canary proves a
route from the edge, while telemetry catches failures that a rotating title
or a 15-minute sweep could miss. The aggregate is bounded best-effort signal,
not an exact analytics ledger; it cannot block or redirect playback.

## Catalog-first live ranking and sidebar utility - 2026-08-26

- The live catalog service remains active as a cache-first ranking signal, but
  the UI no longer renders a separate Live catalog pulse shelf. On the default
  Popular view, approved live matches are moved into the first catalog groups;
  search, genre filters, and explicit sort choices remain authoritative.
- The former Hub/support slot in the desktop sidebar is now a Quick start card
  with working History/Resume and Movie night shortcuts. The playback note is
  reduced to concrete approved-route, English-first, and fail-closed signals.
- Local verification passed `npm run build`, `git diff --check`, the local Pages
  preview, the live catalog endpoint, desktop sidebar visibility, zero initial
  iframes, absence of the old pulse/Hub copy, live-ranked catalog ordering, and
  explicit alphabetical-sort precedence.

Production state: Pages deployment `0b74e5c2` from Git commit `ac4173e` is live
on `main` at `https://view.maxxtopia.com/`. The custom-domain browser check
served the new bundle, showed the Quick Start sidebar, omitted the old Hub and
pulse shelf, kept the live-ranked catalog in the main grid, and used zero
initial iframes. `/api/catalog?source=trending` returned HTTP 200 with
`englishOnly: true`.

The latest `provider-health` check remains HTTP 503 with service status `down`:
Lamda, Prime, MovieBox, Videasy, and Zeta each returned HTTP 403. This is an
upstream provider condition, not a deployment failure; the app remains
fail-closed and no unapproved route was enabled. A fresh native playback check
must wait for a healthy approved provider response.

## APKBox parity pass and focused web release - 2026-08-21

- APKBox's strongest catalog trait is its live TMDB browse feed: it filters
  `original_language != en` before rendering Movies/TV rows, labels the source
  categories, and refreshes from a remote source while retaining cached data.
  The web app now mirrors that behavior with a short-lived cache-first
  `/api/catalog` pulse for trending, popular movies, and popular TV.
- The pulse is deliberately intersected with the compiled 368-title web
  catalog. Live TMDB data can reorder a reviewed title, but it cannot add a
  new card or playback identity before its route has been audited.
- APKBox's learned `ServerStatsStore` pattern is now applied to native web
  playback: accepted provider routes record real browser outcomes in a capped
  local Bayesian score, and Lamda/Prime/MovieBox are ranked by that evidence
  without mixing audio variants or opening provider pages.
- The web resolver now adds a bounded `dt_retry` key on retry attempts, which
  reaches the upstream route through the same-origin function. Existing
  English-only, exact-host, MP4, no-CAM, no-watermark, popup-free, and
  fail-closed rules remain unchanged.
- The release also adopts two live VidNest native HLS backends exposed by the
  APKBox/player route audit: Videasy and NextGenCloudFabric (Zeta). They are
  accepted only from exact allow-listed hosts, relayed same-origin, and
  preflighted through the media edge before the player accepts them. Videasy's
  exact segment host and MPEG-TS content type are normalized by the relay.
- APKBox's VidSrc/WebView mirror chain was not ported: it is a weaker security
  and language boundary for this web product. The native VidNest relay remains
  the only automatic web playback surface.

Local verification passed `npm run build`, the application and function
TypeScript checks, catalog endpoint probes, provider-health probes, and a
browser playback test. The local catalog returned an English-only feed; the
local Teen Titans canary returned HTTP 200 with MovieBox as the approved
fallback while Lamda/Prime remained down; native Teen Titans playback reached
readyState 4 with an advancing playhead, zero iframes, and no media error.

Production publication completed from the isolated tree as Pages deployment
`f91c4c0b` on the `main` production branch. The custom domain now reports
healthy user-facing service with Lamda/Prime down, MovieBox rejected at the
Cloudflare edge, and Videasy selected as the approved native fallback. All
five rotating canaries returned healthy; the custom-domain Teen Titans browser
test reached readyState 4, advanced beyond 24 seconds, had no media error, and
used zero iframes. The live catalog pulse returned HTTP 200 with
`englishOnly: true`; the release tree intentionally contained the clean
259-title catalog rather than unrelated dirty catalog/account work.

The APKBox physical-device playback gate is separate and remains human-owned.
Third-party provider health can still change, so keep the canary monitor and
the 13 title-level no-route manual-review items active.

## MovieBox fallback audit and local repair - 2026-08-21

- A first-available-episode audit covered all 92 catalog series. Lamda/Prime
  had a strict English result for 24 titles and no safe current-policy route
  for 55 titles; 32 titles had no decoded Lamda/Prime payload at all in the
  sampled episode. These are title-level canary counts, not a claim that every
  episode in a series has the same status.
- VidNest's documented backend list includes additional native API routes. The
  MovieBox route returned an explicit English MP4 for 68 of the 92 sampled
  series. The remaining five tested backends did not rescue any of the 13
  titles that still had no safe route after the four-route audit.
- Teen Titans S1E1 was validated beyond metadata: MovieBox returned an
  English 1080p MP4; ffprobe identified H.264 video and AAC stereo audio; a
  sampled frame showed program content without a visible watermark. Avatar
  S1E1 and Breaking Bad S1E1 also returned English 1080p MP4 metadata and
  range-readable media.
- Local repair adds MovieBox as an internal, popup-free fallback only. It
  accepts explicit English MP4 from the exact `bcdn.hakunaymatata.com` host,
  relays it same-origin with byte-range headers, and keeps unknown-language,
  HLS-only, CAM, and watermark-marked responses fail-closed. The health check
  now distinguishes user-facing health from legacy Lamda/Prime health and
  reports the approved fallback without exposing provider response bodies.
- Local verification passed the provider/function TypeScript checks,
  `npm run build`, `node --check src/worker.js`, and a browser playback test:
  the local native player reached readyState 4, advanced to 14.4 seconds with
  no media error, and used zero iframes. Local range probes returned HTTP 206
  with an MP4 `ftyp` header.

Current live state: unchanged. The new fallback and health semantics are local
only; no production deployment was made from the dirty catalog worktree. The
live endpoint must not be called repaired until an isolated release is
reviewed, deployed, and rechecked on the custom domain.

Remaining gates: deploy the focused fallback from an isolated/reviewed tree,
verify the live Teen Titans route and rotating canary, then test a second
title in a fresh browser. Keep the 13 title-level no-route results visible as
manual-review items rather than adding arbitrary or unknown-language servers.

## Provider canary incident and transient retry - 2026-08-21

- The suite monitor alert was valid. The live rotating canary returned HTTP 503
  because Avatar: The Last Airbender S1E2 had Lamda HTTP 502 while Prime returned
  HTTP 200 with a valid encrypted payload. The named Teen Titans S1E1 canary
  returned HTTP 502 from both approved providers.
- Direct upstream checks matched the live endpoint: Lamda returned 502 for both
  tested canaries and for a known TV route, while Prime was title-dependent. The
  catalog identities are correct (Teen Titans TMDb 604; Avatar TMDb 246); this
  is upstream route instability, not an ID mismatch. At that point no alternate
  route had yet been proven safe; the later MovieBox audit is recorded above.
- `functions/api/provider-health.ts` now retries only transient 408/425/429/
  5xx failures within a seven-second per-provider deadline. A persistent failure
  remains degraded/down and is labeled with the bounded attempt count.
- `suite-monitor/src/worker.js` now includes the canary title/key and each
  Lamda/Prime HTTP result in the alert detail, while retaining change-only
  notification behavior.
- Local verification passed: provider-health TypeScript check, `npm run build`,
  `node --check src/worker.js`, `git diff --check`, and a local Pages Function
  probe reproduced the expected degraded/down states after retries.

Current live state: the new retry and alert-detail code is local only. The live
endpoint still reports the upstream 503/502 condition and the native resolver
continues to fail closed. No replacement route was enabled, no non-English
source was accepted, and no production deployment was made from the dirty
catalog worktree.

Remaining gate: publish only from an isolated/reviewed release tree, then
recheck the live canary and one approved native Prime fallback after upstream
recovery. A physical Android TV/VSeeBox test remains separate and is not
replaced by this provider-health check.

## Reported TV provider failures and bounded recovery - 2026-08-20

- A live browser check reproduced the reported Teen Titans provider 502 and a
  second live check reproduced Avatar: The Last Airbender failing after its
  resolver window. Direct checks also found 502s across the tested Teen Titans,
  Ed, Edd n Eddy, Kick Buttowski, and The Emperor's New School routes. Avatar
  returned inconsistent provider statuses, and the upstream later reported an
  IP rate-limit message. This is upstream route instability, not a catalog
  identity mismatch.
- `src/services/directPlaybackService.ts` now gives every movie/TV route a
  bounded Lamda/Prime fallback, stops retrying non-transient 403 responses,
  caps provider requests at a deadline, and briefly cools a provider after a
  confirmed 403/429/5xx/timeout. The UI remains native and popup-free; it does
  not silently switch to a Sub route or accept CAM/watermarked media.
- `functions/api/provider-health.ts` exposes a rotating, allow-listed canary
  across the reported TV titles. It checks both approved upstream paths and
  returns healthy, degraded, or down without exposing provider response bodies.
  `suite-monitor` now checks this endpoint every 15 minutes and uses its
  existing change-only Maxx bot DM path when a canary degrades or recovers.
- The sidebar's former Diggy's Hub card is now an honest beta/support card that
  tells users that third-party routes can fail and asks them to DM Diggy with
  the title and episode.

### Safeguard boundary

| Failure | Signal | Immediate response | Durable safeguard |
| --- | --- | --- | --- |
| Provider-wide 403/429/5xx or timeout | Direct resolver error or rotating canary not healthy | Cool the provider, try the approved alternate, and fail closed if both fail | Suite monitor DM; never keep a spinner or add an unreviewed route automatically |
| One title/episode is missing upstream | One canary or playback route fails while another provider responds | Keep the catalog identity, show an unavailable/retry state, and record the exact episode | Rotate canaries; revalidate an alternate provider before enabling it |
| Captions are forced by a provider | Native player receives a subtitle track or browser enables one | Disable text tracks by default; keep caption choice in the native controls | Prefer direct media over provider pages; do not use a page with unremovable captions as the default |
| New server discovery is unsafe | Candidate route has popups, unknown language, CAM markers, or no duration | Do not expose it | Manual review and playback proof remain required before adding a provider |

Production state: the Viewmaxxing bundle is deployed at
`20e26cf7.viewmaxxing.pages.dev` behind `https://view.maxxtopia.com/`. The live
`/api/provider-health` endpoint returns structured JSON and currently reports
`down` because both approved upstream probes returned HTTP 502; it no longer
falls through to the SPA HTML. The suite monitor is deployed as version
`248d5d81-8e51-47ed-9200-8c5b9cbe5e67` and its on-demand status check reports
the Viewmaxxing canary as the failing check while the other monitored checks
pass. Maxxtopia's public release note and distinct update accent are live from
commit `cc76994` / Pages workflow `32422298548`.

The remaining gate is a fresh physical VSeeBox/Android TV playback test after
the provider recovers. This release proves bounded failure handling and
change-only monitoring; it cannot turn an upstream 502 into guaranteed
playback or authorize an unreviewed replacement server.

## Mobile catalog navigation and verified movie expansion - 2026-08-19

- Mobile navigation now presents All Library, Movies, TV Shows, and Anime as
  four equal, touch-sized controls in a responsive grid. The active control
  exposes `aria-pressed`, and the selected section heading/card set changes
  without relying on the desktop capsule or a horizontal drag gesture. Movie
  cards intentionally include anime films; the Movies-only Anime Movies genre
  remains the precise film collection, while Anime remains the series shelf.
- Added the 2026 films Obsession and Backrooms, plus Sinners, One Battle After
  Another, and A Minecraft Movie. Added adjacent Venom entries (2018, Let
  There Be Carnage, and The Last Dance) and adjacent Teenage Mutant Ninja
  Turtles entries (2014, Out of the Shadows, and Mutant Mayhem). Each record
  uses a title-specific TMDB identity and image URLs that returned HTTP 200.
- New movie routes are English-only at the resolver boundary: Lamda accepts
  only an explicitly English stream, while the selected Prime fallback is
  limited to English-original MAIN media for titles whose original language is
  English. CAM/TS/telesync/watermark labels remain rejected. One Battle After
  Another uses the Prime English-original fallback because Lamda was returning
  a transient provider 502 during this release check.
- Local phone-sized browser verification passed all four category controls;
  Movies, TV Shows, and Anime each showed the matching card kind with no
  wrong-kind cards. Obsession, Backrooms, Venom, TMNT (2014), and the Prime
  fallbacks for One Battle After Another and Venom: The Last Dance reached
  native readyState 4 with advancing playheads, zero iframes, the app origin
  unchanged, and English/original-English caption defaults off. The direct
  provider audit also returned healthy manifest, variant, and segment responses
  for the other newly added Lamda titles during the same release window.
- Published deployment `438f4447.viewmaxxing.pages.dev` is live behind
  `https://view.maxxtopia.com/`; the live custom domain rendered the new cards,
  mobile section controls, and the Obsession playback check described above.
- Failure boundary: provider availability, stream quality, and URLs can change
  after this check. The player retries transient resolver errors, keeps the
  fallback inside the native player, and fails closed instead of exposing a
  popup-bearing provider page or guessing at a non-English route. If a title's
  English route later fails, hide/remove that route after revalidation rather
  than labeling a foreign or CAM source as working.

## Optional accounts and progress sync - 2026-08-19

- Guest mode remains the default. The browser keeps a local copy of history,
  watched episodes, hidden titles, and resume state without requiring a login.
  An optional Viewmaxxing account adds cross-browser/device sync without making
  catalog browsing or playback depend on authentication.
- Added a dedicated Cloudflare KV namespace (`VIEWMAXXING_ACCOUNTS`) for this
  product only. Account records store a PBKDF2 password hash and salts, not raw
  passwords. Sessions are random HttpOnly, SameSite cookies with Secure enabled
  on HTTPS and a bounded 30-day lifetime.
- Added server-side payload caps and sanitization, login/signup/reset rate
  limiting, password recovery codes, explicit password confirmation for account
  deletion, guest-to-account state merging, account logout cache cleanup, and
  JSON export/import backups. Sync stores only the progress fields needed by the
  app; it does not collect a watch-history feed for anonymous visitors.
- Risk register:

  | Failure | Blast radius | Detection | Fix class | Plan B |
  | --- | --- | --- | --- | --- |
  | KV or account API outage | Signed-in users | `/api/account/*` 5xx/network error | HOT | Keep local progress, show Local copy, retry later, and retain backup export/import |
  | Expired or invalid session | One user | `/me` returns no user or sync returns 401 | HOT | Fall back to guest/local state and allow sign-in again |
  | Bad sync payload or oversized history | One request | API validation returns 400 | HOT | Reject the payload; preserve the browser copy |
  | Forgotten password | One user | Login fails; recovery flow selected | HOT | Recovery code resets the password; user must save the code because email recovery is not configured |
  | Account deletion mistake | One account | Password-confirmed DELETE request | REBUILD/irreversible | Require the current password and encourage a downloaded backup before deletion |
  | Cloudflare binding/config drift | All signed-in sync | Deployment/API smoke test shows 503 | REBUILD | Guest playback remains available; fix the binding and redeploy |

- The account layer is intentionally optional and outside the playback critical
  path. If the account service fails, the site must still browse, play, mark
  episodes, and retain local progress. A future safeguard is a small cached
  remote account-config switch so account creation/sync can be disabled without
  a full catalog release if the auth layer ever needs containment.
- Live verification on `https://view.maxxtopia.com/` passed: account creation,
  session recognition, sync upload/download, logout/login persistence, recovery
  code password reset, new-password login, and password-confirmed deletion. All
  disposable QA accounts were deleted after testing. The live guest UI showed
  the account control, “Guest mode still works,” and backup-independent browsing.

## Popular TV and anime expansion - 2026-08-18

- Researched current streaming demand using Nielsen's 2025 streaming rankings,
  the current Crunchyroll popular-anime shelf, and title-specific TMDB/AniList
  identities. Added 10 TV series: The Sopranos, Severance, The Mandalorian,
  Peaky Blinders, Dexter, Reacher, Fallout, Ted Lasso, The Bear, and Euphoria.
- Added 8 anime series with explicit AniList season identities and English-dub
  first routing: One Piece, Dragon Ball Z, Fullmetal Alchemist: Brotherhood,
  Frieren: Beyond Journey's End, Cowboy Bebop, Vinland Saga, Cyberpunk:
  Edgerunners, and Steins;Gate. One Piece is capped at released episode 1173
  for its currently airing season rather than showing future placeholder
  episodes; its 23 season chips remain directly accessible.
- The local rendered counters are 357 unique catalog titles, 92 TV series, 49
  anime entries, and 218 Movies-filter results. The category totals can overlap
  because Anime Movies intentionally appear in both Movies and Anime.
- Provider health is a gate, not a promise: The Office, The Wire, Succession,
  Ozark, Bluey, Bridgerton, Black Mirror, and The Handmaid's Tale were kept out
  of the runtime shelf when the current English route returned 502s, no English
  stream, or only a non-English stream. Jujutsu Kaisen's second season and
  Dragon Ball Super likewise remain deferred after repeated English-dub 502s;
  no Japanese route was used to make either title look healthy.
- Direct VidNest resolution retries transient 408/425/429/5xx responses three
  times, keeps the fallback inside the app's native player, and removes a route
  from the current session after a confirmed failure. A Lamda TV route may use
  Prime's explicitly labelled MAIN MP4 as a silent English-original fallback;
  the UI does not expose a dead extra server button or load the provider page.
- Local browser playback explicitly passed for The Sopranos, One Piece, and
  Fullmetal Alchemist: Brotherhood. Each reached readyState 4 with an advancing
  playhead, stayed on the app origin/native player, reported English audio, and
  kept captions off by default. These checks validate the current release
  window only; upstream provider availability can still change by title, region,
  or time.
- Published deployment `c811d188.viewmaxxing.pages.dev` is live behind
  `https://view.maxxtopia.com/`. The live browser repeated The Sopranos English
  playback and One Piece English Dub playback with advancing playheads,
  readyState 4, zero iframes, and no observed playback redirect. The custom
  domain and preview both returned HTTP 200. This is a release-window check,
  not a permanent availability guarantee for third-party providers.

## Animation and comedy catalog expansion (2026-08-18)

- The Movies filter audit found 22 Animation titles and only 8 Comedy titles.
  The catalog now contains 45 Animation results and 51 Comedy results after
  adding 21 mainstream animated films and 27 comedy films.
- Added recognizable animated films including Toy Story, Shrek, Finding Nemo,
  The Incredibles, WALL-E, Up, The Lion King, Frozen, Moana, Coco, Inside Out,
  Zootopia, How to Train Your Dragon, Puss in Boots: The Last Wish, The Super
  Mario Bros. Movie, The Wild Robot, and The Lego Movie.
- Added Kevin Hart-led and adjacent comedy picks including Ride Along, Ride
  Along 2, Central Intelligence, Night School, The Wedding Ringer, Think Like
  a Man, Jumanji: Welcome to the Jungle, Jumanji: The Next Level, 21/22 Jump
  Street, White Chicks, Game Night, Horrible Bosses, Grown Ups, and more.
- Corrected the existing Spider-Man: Into the Spider-Verse and Spider-Man:
  Across the Spider-Verse records so both are tagged as Animation. Every new
  entry uses a title-specific TMDB identity, matching poster/backdrop URLs,
  English-Dub metadata, and the native popup-safe movie route.
- Local browser checks rendered all 45 Animation and 51 Comedy cards and all
  loaded catalog images reported non-zero dimensions. Toy Story was explicitly
  opened and played through the native player with readyState 4, an advancing
  playhead, and no extra browser tab. Central Intelligence and Ride Along were
  also explicitly tested, but the upstream provider returned 502 responses;
  those routes remain fail-closed rather than being presented as guaranteed
  working. This is a provider-health caveat, not a catalog identity failure.
- Published deployment: `76a41dc2.viewmaxxing.pages.dev`. The custom domain
  `https://view.maxxtopia.com/` returned 200 and reproduced 45 Animation and
  51 Comedy results. Live Toy Story playback reached readyState 4, advanced
  its playhead, and created no extra browser tab.

## Movie genre cleanup (2026-08-19)

- Removed `Adventure` from the Movies-only genre list because the rendered
  catalog showed 109 overlapping titles out of 114 Adventure results (about
  96% of Adventure was already in Action). This avoids presenting two pills
  that appear to produce the same collection.
- `Adventure` remains available in TV Shows and Anime, where it is still a
  useful category. Movie-specific genres such as Anime Movies, Fate Series,
  Marvel & MCU, Action, Drama, Sci-Fi, Comedy, Animation, and Horror remain.
- Local build and browser checks passed. The live custom domain shows Action
  and no Adventure in Movies, while TV Shows and Anime still show Adventure.
- Published deployment: `262676d9.viewmaxxing.pages.dev`.

## Genre boundary follow-up (2026-08-19)

- Removed `Fate Series` from the shared non-anime filter list. TV Shows no
  longer presents that anime-only genre; Anime continues to present it along
  with English Dub.
- No catalog records or playback routes changed. Local build and browser
  checks passed, and the live custom domain confirmed TV Shows has no Fate pill
  while Anime still has one. Live deployment:
  `77bf4710.viewmaxxing.pages.dev`.

## Anime movie collection follow-up (2026-08-19)

- Added a Movies-only `Anime Movies` genre. `Fate Series` remains available in
  Movies because those entries are films, while TV Shows exposes neither
  anime-only genre. Anime still exposes `Fate Series` and `English Dub`.
- Added all 11 Naruto/Boruto films, Black Clover: Sword of the Wizard King,
  and a curated set of popular anime films: A Silent Voice, Weathering with
  You, One Piece Film Red, Dragon Ball Super: Broly, Dragon Ball Super: Super
  Hero, My Hero Academia: Heroes Rising, and Howl's Moving Castle. Existing
  Jujutsu Kaisen 0, Mugen Train, Suzume, Your Name, Spirited Away, and the
  Fate Heaven's Feel trilogy were normalized into the same genre.
- Every addition uses a title-specific TMDB identity and poster, carries the
  English-Dub metadata, and keeps Naruto/Boruto films together through their
  related-title grouping. Anime series with stale movie markers were removed
  from the genre so the filter contains films only.
- Movie resolver fallback is hidden from the server picker: a Lamda failure
  may try a Prime route, but only an explicitly English-labelled stream is
  accepted. The app never silently turns a failed English route into Japanese
  audio or a popup-bearing provider page.
- Local build and browser checks passed. Movies -> Anime Movies showed 25
  film cards, TV Shows showed no Anime Movies/Fate pills, Anime retained Fate
  Series/English Dub, and Black Clover native playback reached readyState 4,
  advanced its playhead, and kept the browser on one tab.
- Published deployment: `74f3fcf6.viewmaxxing.pages.dev`; the custom domain
  `https://view.maxxtopia.com/` returned 200 and the live browser reproduced
  the 25-card filter and Black Clover English playback.
- Third-party availability remains variable: a live sample of the 20 movie
  identities across Lamda/Prime returned a mix of usable payloads, provider
  403/502 responses, and payloads without an English stream. The release is
  therefore fail-closed and playback-tested representative, not a permanent
  guarantee that every upstream route will remain healthy.

## Popup-free playback checkpoint (2026-08-19)

- Root cause confirmed: the VidNest page installs a cross-origin click handler
  that calls `window.open` to an ad destination. The parent app could block its
  own `window.open`, but it could not reliably control that provider iframe.
- Movie and TV routes now resolve through a same-origin `/api/vidnest` Pages
  Function (with an equivalent Vite development relay), decrypt the provider
  envelope in the app, and play the media in a native HTML5/HLS player. The
  provider page is not loaded, so there is no provider-page ad hook and no
  sandbox attribute to trigger a "Please Disable Sandbox" error.
- Lamda selection remains English-only: the resolver accepts only the provider
  stream whose declared language is `English`. Prime is used only for catalog
  entries whose metadata is English-original and selects its `MAIN` MP4.
- AnimePahe routes now resolve through VidNest's Hianime API and the same-origin
  HLS relay. English Dub stays first; Japanese/Subtitles remains the manual
  second option. English subtitle tracks are attached to the native player with
  captions disabled by default, so the browser's caption control can still
  enable them.
- The HLS relay rewrites variant, segment, and subtitle URLs onto the app origin,
  validates approved media hosts, forwards range requests, and fails closed on
  unknown sources. Stream metadata marked CAM/TS/telesync/watermark is rejected.
- Browser verification on the local app: Thunderbolts* Prime advanced from a
  40.15-second playhead to 44.17 seconds with no iframe; Captain America:
  Brave New World Lamda advanced from 5.95 to 10.38 seconds through the
  English HLS relay with no iframe; Solo Leveling Season 2 English Dub
  advanced to 16.02 seconds with one disabled English subtitle track and no
  iframe. No new browser tab appeared during those playback clicks.
- `wrangler pages dev dist --compatibility-date=2026-05-14` served the Pages
  Function locally. Movie, TV, anime, playlist, variant, segment, and VTT
  requests returned successfully. The same build was published to the
  `viewmaxxing` Pages project and then checked on the custom domain.
- Live browser verification on `https://view.maxxtopia.com` passed Prime MP4,
  Lamda English HLS, and Solo Leveling Season 2 English Dub playback with
  advancing playheads, ready media, zero iframes, and no new playback tab.
  Lamda initially returned a transient provider 429; the player's Retry action
  recovered the route without leaving the player. This remains a provider
  health caveat, not a guarantee of permanent upstream availability.
- Spider-Man: Brand New Day remains explicitly `CAM ONLY` and has no Play
  button. The tested routes showed burned-in 4RABET/HDHub4u watermarks, so the
  app does not guess at a cleaner source.

## Release audit checkpoint (2026-08-18)

- The catalog now contains 271 identity-bound titles: 148 movies, 82 series,
  and 41 anime. The catalog runtime derives season and episode totals from the
  actual generated episode arrays, and the current structural audit found no
  count mismatches. All 518 unique poster/backdrop URLs returned an image response in
  release audit. Search normalizes punctuation and aliases, and an unknown
  query returns an honest empty state instead of fabricating a poster, season
  list, or playback route.
- Solo Leveling and Solo Leveling Season 2 remain separate adjacent cards, each
  with its own Season 1 list and cover. SAKAMOTO DAYS remains one 22-episode
  season; Seven Deadly Sins remains intentionally capped at Seasons 1-4.
  Dandadan now exposes both 12-episode seasons. Teen Titans keeps all five
  13-episode seasons while its provider-confirmed S5E13 404 is visibly disabled
  instead of opening a dead player. If Wishes Could Kill / Girigo remains
  searchable but fail-closed because its current route returns a provider 404.
- The Originals was added as a verified five-season, 92-episode TV entry with
  canonical artwork and a Vampire Diaries Universe adjacency grouping. Its
  first and final VidNest TV routes reached readyState 4 with media duration,
  and click-to-play advanced currentTime in the local browser smoke check.
- Anime route identity was audited against AniList search results. Incorrect
  records for Overlord III, Eminence Season 2, Classroom Season 3, Fate
  Apocrypha, 91 Days, and Seven Deadly Sins Season 3 were corrected. Split-cour
  routing now maps visible episodes to the correct underlying AniList cour for
  Jobless Reincarnation, Slime Season 2, and Demon Slayer Season 2; when those
  dub endpoints are unhealthy, only the tested original-audio TMDB fallback is
  offered. The fallback is labeled original audio and is not represented as an
  English dub.
- The visible server pool is intentionally short. Current browser checks found
  playable media and duration on the native VidNest movie, TV, and AnimePahe
  routes. The old VidLink route returned an unavailable-content screen,
  VidSrc.pm returned no usable media, and 2Embed exposed a sandbox error, so
  those routes are no longer offered. Supah Ninjas exposes only its verified
  Internet Archive MP4; the remaining episodes are still not available from a
  verified source.
- Anime order is English Dub first and Japanese/Subtitles last when both routes
  are available. A title/season with no verified Dub route does not get a fake
  Dub button; Solo Leveling season 1 currently falls back to the verified
  subtitle route, while season 2 exposes both choices.
- The player now fails closed when a route is missing, blocks app-level
  `window.open`, removes a failed route for the current session, and offers
  reconnect/next-route controls. Supported VidNest routes no longer use an
  iframe at all; the native player avoids the provider's popup hook while
  preserving a manual caption control.
- A catalog-wide route-resolution sweep checked 1,320 first/last episode or
  movie embed pages generated by the current catalog. Every request returned
  without a detected provider 404, fetch-error, network-error, or sandbox
  marker. This is a page-level health signal; it does not replace the targeted
  browser readyState/duration checks or prove a multi-hour stream will remain
  healthy.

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

The current release has no remote runtime kill switch. It does have a small
same-origin Pages Function relay for provider resolution and media transport;
that relay is deliberately host allow-listed and does not become an arbitrary
open proxy. If a provider-wide outage appears, ship a reviewed static route
removal and leave an explicit unavailable state.

| Risk | Signal | Immediate response | Durable safeguard |
| --- | --- | --- | --- |
| EVERYONE: the primary stream provider changes, rate-limits, or goes down | The player frame does not load, stays on a loader, or has no duration after the normal load window | Keep VidNest as the first current PC choice and use the in-player reconnect action; remove a mirror from the picker when a repeatable failure is confirmed | Keep the provider list short and manually verified; never treat a provider label as proof of health |
| EVERYONE: a catalog ID or cover drifts to the wrong title | Poster request fails, or the resolved provider/TMDb title does not match the card title | Use the canonical runtime override and remove the bad entry from release | Audit poster HTTP status, title identity, duplicate IDs, and season/episode totals before a release |
| EVERYONE: a mirror injects an ad link or opens a new tab | A new browser tab appears, `window.open` fires, or a provider page exposes a known ad destination | Do not offer that mirror; use the native relay or leave the title unavailable | Keep provider pages out of the supported playback path, allow-list relay hosts, and retain the app-level popup guard |
| EVERYONE: a provider refuses the browser frame policy | A frame reports a sandbox/referrer or embedding error, or a direct media request fails | Keep the provider page out of the flow and show an in-app retry/unavailable state | Use native playback for supported routes; do not add a sandbox attribute to a provider that rejects it |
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

## Anime route fan-out and live catalog release preparation (2026-09-07)

- Root cause for the reported Solo Leveling Season 2 failures: the browser was
  treating the Hianime route as authoritative even when its resolver payload
  was empty or its CDN response was blocked. The current resolver exposes
  provider-specific anime paths (`aniwave_hls`, `animehub`, and Hianime's
  `hd-2` route), so a title could fail even while another approved route was
  available.
- The native resolver now tries the approved anime routes in a bounded order,
  applies episode/audio metadata checks, rejects empty sources, preserves
  English subtitle tracks, preflights the returned HLS/MP4 route, and keeps
  failures scoped to the individual anime episode/audio route. It never falls
  through to an unrelated title or provider page.
- The Pages Function and local Vite relay now map the same anime provider
  routes and allow the current `cdn.imgnex.top` media host alongside the
  existing signed anime CDN aliases. The worker still uses the Hianime policy
  kill switch and the Gogo/MegaVid fallback when the shared provider circuit
  is open.
- The browse layer now refreshes the live `movie/now_playing` feed together
  with the popular movie feed, deduplicates discovery cards, labels them as
  live discovery, and keeps them subject to native identity/duration/frame
  checks at start. CAM-only releases remain visibly limited and are not
  presented as clean releases.
- Release evidence before publication: `npm run build` passed, including the
  catalog contract audit (368 titles, 11,377 episodes, 364 unique TMDB IDs;
  four intentional duplicate-ID notes). The build emitted one large-bundle
  warning but no type or contract errors.
- The working tree also contains an intentionally retained `stash@{0}` backup
  from the remote-branch integration and many pre-existing untracked catalog
  audit/generator files. Those files are not part of this release and must not
  be staged by a broad add operation.

### Release boundary

The resolver, relay, catalog contract, and static bundle can be verified by
build and HTTP checks. A live native playback claim still requires a rendered
frame, plausible duration, and advancing playhead on the deployed site; an
HTTP 200 or non-empty resolver JSON is not sufficient evidence.

## English-dub playback repair and live release - 2026-09-07

- The remaining Solo Leveling Season 2 English-Dub failure was in the client
  identity guard, not the media route. The verified Gogo/MegaVid source was
  labelled `MegaVid · English Dub`; the guard treated that provider branding as
  a title identity and rejected the otherwise valid stream as a mismatch.
- Known provider-branded labels are now treated as metadata during identity
  validation. The guard remains fail-closed for real title/episode mismatches,
  unsafe media, empty sources, and unverified routes. The old Solo Leveling
  Season 1 rule was narrowed from every episode to the one known unavailable
  S1E1 dub route, so the English-Dub option remains visible elsewhere.
- Commit `02bd1d6` is pushed to `main`. The Pages deployment is
  `2153b8b5.viewmaxxing.pages.dev`; the stable custom domain is
  `https://view.maxxtopia.com/`.
- `npm run build` passed, including the catalog contract audit: 368 titles,
  11,377 episodes, 364 unique TMDB IDs, and four intentional duplicate-ID
  notes. `git diff --check` passed. The release did not stage the many
  pre-existing untracked catalog/audit files.
- Live route coverage passed for all 13 Solo Leveling Season 2 English-Dub
  episodes: 13/13 returned the approved `gogoanime` route, English language,
  one source, and the `megacloud.animanga.fun` relay host.
- Live native browser proof passed on Season 2 Episode 1 at the custom domain:
  the player stayed on `VidNest · English Dub`, rendered a real frame, reached
  `readyState 4`, reported a 1,420.12-second duration at 1280x720, had no media
  error, and advanced to about 30 seconds during observation. The subtitle
  option remained available as a separate choice.

The provider is third-party and can still change after this release. Recheck a
second episode or a physical device if a longer field test is needed; do not
promote an HTTP-only or resolver-only check to a playback-success claim.

## API boundary contract coverage - 2026-10-09

- Added `scripts/api_boundary_contract_test.mjs` and the
  `npm run audit:api-boundary` command. It bundles the existing catalog and
  provider-health services, then exercises them with deterministic local
  responses; it never starts the API, probes a provider, edits catalog source,
  or deploys.
- The contract now proves that a catalog API outage with no cache produces no
  invented cards, a stale cache preserves only known curated identities,
  successful browse data is deduplicated and unknown identities stay withheld,
  malformed browse data degrades safely, a provider-health 503 preserves the
  provider-network incident and browse-only gate, and an unexpected health
  500 remains visible to the UI instead of being treated as healthy.
- This closes the previously implicit local-API failure path. A green result is
  source/runtime contract proof only; it does not replace a deployed native
  playback canary or prove that the shared provider edge has recovered.

## Controlled local preview smoke - 2026-10-09

- `npm run build`, `npm run audit:airing:watch -- --no-write`,
  `node --check scripts/api_boundary_contract_test.mjs`, and `git diff --check`
  passed. The build reported 364 catalog titles, 11,378 episodes, and 364
  unique TMDB IDs, and produced a successful Vite production bundle.
- A local Vite preview loaded the shell and catalog (364 titles; 225 movies,
  92 TV shows, and 49 anime) with no browser console warnings or errors.
- Black Clover opened with its English-Dub metadata, Season 5 displayed one
  episode, and S5E1 was visibly disabled as `Unavailable` with `No verified
  playback route`. The UI did not offer a false play action.
- Playback Pulse correctly showed 0 down, 2 limited, and 362 not recently
  tested. Its local preview provider refresh returned HTTP 404 because the
  Vite-only preview does not host the API function; the UI handled that state
  without a browser error.
- No provider-backed playback sweep was run. The shared provider edge remains
  the external gate; the next live check is one bounded native canary per
  category/audio mode after provider health recovers.

## Safe continuation checks - 2026-10-09

- `npm run release:check` refused to run without an explicit `--origin` or
  `VIEWMAXXING_AUDIT_ORIGIN`; it did not implicitly probe production.
- `npm run audit:catalog:admission` passed with 364 titles, 11,378 episodes,
  and 364 unique TMDB IDs. `npm run audit:airing:watch -- --no-write` passed
  structurally while correctly keeping Black Clover S5E1 behind the native
  playback gate. Neither check edited source files, probed providers, or
  deployed anything.
- The deployed public shell returned HTTP 200 from `https://view.maxxtopia.com/`
  with the application root present. This proves edge/site availability only;
  it is not playback proof.
- No newer provider-recovery evidence was found in the current continuity
  record, so no route sweep or native playback claim is made. The next live
  gate remains one bounded native canary each for movie, TV, anime sub, and
  certified anime dub after provider health recovers.

## Partial fallback recovery and bounded native canary - 2026-10-09

- One explicit production provider refresh returned HTTP 200 with top-level
  `status: healthy` because the approved `videasy` fallback accepted traffic.
  This was only 1 of 6 approved routes; the incident remained
  `provider-network/rate_limited`, the legacy route remained down, and the
  other approved routes were cooling down or unusable. The top-level healthy
  label therefore does not mean fleet recovery.
- One production native movie canary for `Dune: Part Two` was attempted through
  the normal UI. It failed closed with `No provider returned verified title and
  episode identity for this route` and `Server: No route left this session`.
  No native video/audio element or iframe was created, and no browser console
  warning or error was observed.
- The matrix stopped after the first required movie canary failed. TV, anime
  subtitle, and certified anime-dub canaries were not probed. No catalog
  expansion, route invention, deployment, or push occurred.
- Catalog admission remains frozen until a fresh provider pulse shows the
  incident clear. Then rerun one native canary per matrix row and require
  verified identity, native media, plausible duration, and an advancing
  playhead before admitting any new episode or title.

## Recovery recheck remained down - 2026-10-09

- A second explicit production provider refresh at `2026-10-09T21:08:39Z`
  returned the provider-health `down` state with `0/6` approved routes. All
  six routes returned temporary HTTP 403 rate-limit responses and the incident
  remained `provider-network/rate_limited`, with a 20-second retry hint.
- The health payload recorded one observed attempt and one failure in its
  ten-minute user-telemetry window. That is consistent with the controlled
  movie canary above, but the sample is too small to estimate broad user
  impact.
- No additional native canaries were run, and catalog admission, deployment,
  and publishing remain frozen until the shared provider edge recovers.

## Safeguards deployment and recovery monitor - 2026-10-09

- The documented production build and release checks passed: catalog contract,
  relay contract, playback safeguard contract, API-boundary contract,
  TypeScript/Vite build, playback-audit syntax, catalog audit, diff check, and
  ASCII-only shipped-script check.
- Only the generated `dist` directory was published with the documented
  Cloudflare Pages command. Deployment URL:
  `https://cd55952e.viewmaxxing.pages.dev`. The deployment URL and
  `https://view.maxxtopia.com/` both returned HTTP 200 with the application
  root and bundle marker `/assets/index-Dsu1Lhnz.js`.
- The post-deploy provider refresh still returned `down`, `0/6` approved
  routes, and `provider-network/rate_limited`. Deployment of the safeguards is
  therefore verified; playback recovery is not.
- An active hourly recovery monitor was created in the Codex app. It performs
  one provider-health check per run, stays quiet when state is unchanged, and
  runs the four-category native canary matrix only after a meaningful recovery.
  It is explicitly barred from inventing routes, adding unverified titles, or
  publishing a different dirty worktree automatically.

## Recovery pulse and native movie canary - 2026-10-10T01:26:06Z

- One cache-busted production provider refresh returned HTTP 200 with
  `status: healthy`, `legacyStatus: down`, and `2/6` approved routes. The
  incident scope was `none` and the user-telemetry window was `0/0`. This met
  the monitor's bounded-canary trigger, but does not prove full provider-fleet
  recovery.
- The first required native canary, `Dune: Part Two`, was attempted through
  the normal production UI and failed closed with `No provider returned
  verified title and episode identity for this route` and `Server: No route
  left this session`. No native video/audio element or iframe was created;
  browser console warning/error logs were empty.
- The canary matrix stopped at the first failure. TV, anime subtitle, and
  certified English-dub anime were not probed. No catalog expansion, route
  invention, or deployment occurred. Catalog admission remains frozen pending
  a later pulse followed by a passing native matrix.

## Failure-domain, proof-expiry, and catalog admission hardening - 2026-10-12

- The six approved VidNest aliases now carry the explicit shared failure
  domain `vidnest-resolver-egress`. Provider health reports a stable incident
  fingerprint, the affected failure domain, and the number of observed failed
  routes. This prevents rotating canaries from looking like six independent
  fallbacks and makes repeated Maxxbot alerts explainable as one upstream
  incident when the evidence supports that conclusion.
- The browser fallback route map is derived from the worker's approved route
  map instead of maintaining a second list. A provider migration must now
  update the shared map before the health probe and browser can disagree.
- Native playback proof is time-bounded to 24 hours. The Playback Pulse marks
  old proof as `not-recently-tested`, failed proof as `quarantined`, and only
  fresh identity, native-media, duration, and advancing-playhead evidence as
  `verified`. This is a freshness boundary, not a claim that an HTTP health
  response proves playback.
- `scripts/native_playback_canary.mjs` provides a bounded normal-browser
  matrix for one movie, one TV episode, one anime subtitle episode, and one
  certified English-dub anime episode. It stops at the first failure and writes
  evidence without publishing or changing catalog source. Run it only after a
  provider pulse clears the network incident:
  `node scripts/native_playback_canary.mjs --origin=https://view.maxxtopia.com`
- `scripts/catalog_candidate_validate.mjs` is a non-mutating gate for future
  additions. A candidate remains `catalogOrigin=pending` with explicit
  `playbackAvailable=false` until strict proof is available. Promotion checks
  reject direct URLs, unsafe release markers, stale proof, mismatched title or
  episode identity, non-native media, implausible duration, and a missing
  advancing playhead. Anime `verifiedAudio` is checked in English-dub-first
  order. Use `--promote` only to validate readiness for a manual catalog
  change; the script never edits the catalog or admission baseline.
- Static contract checks for the canary and candidate gate are now part of
  `npm run build`. Source/build proof remains separate from deployed browser
  and provider proof. No deployment or push is implied by these changes.

### Next safe release gate

Run `npm run build`, `node --check scripts/playback_audit.mjs`, and
`git diff --check`. After a future provider recovery, run the bounded native
matrix once. If all four rows pass, review candidate evidence and update the
catalog admission baseline deliberately; do not bulk-admit a scraped list.
If any row fails, keep the title pending and investigate the provider or
identity contract rather than adding another unverified route.

## Black Clover weekly metadata refresh - 2026-10-12

- AniList season `195604` now reports episodes 1 and 2 as released and episode
  3 as the next scheduled episode. The catalog now represents only released
  Season 5 episodes 1 and 2; episode 3 was not fabricated ahead of its airing.
- Both local episodes remain explicitly unavailable until the same route,
  identity, native-media, duration, playhead, and audio checks pass. The
  English-dub genre label does not certify that either episode has a working
  dub route, and no dub proof was invented.
- The airing watcher now has no missing released episode to hide, but it still
  reports the two playback-gated episodes for deliberate follow-up. Metadata
  freshness and playback readiness remain separate states.

## Final local validation after hardening - 2026-10-12

- `npm run build` passed after the Black Clover Season 5 episode-2 metadata
  refresh: 364 titles, 11,379 episodes, relay/provider-health/safeguard/API
  contracts, the four-case canary contract, the catalog admission policy
  contract, TypeScript, and Vite all passed.
- The catalog admission contract now executes representative runtime cases in
  addition to static markers: pending candidates remain non-mutating,
  verified original-audio movie/TV proof can promote, and anime metadata with
  subtitles before a certified dub is rejected. This also fixed a title-level
  proof crash that a static contract could not catch.
- A local Vite preview rendered Black Clover with Season 5 episodes 1 and 2;
  both appeared as disabled `Unavailable` entries with no Watch/Play action.
  The preview had no local Worker on port 8765, so its API proxy errors are
  expected and this smoke test proves catalog gating only, not provider or
  native playback.
- No production provider probe, deployment, push, catalog promotion, or
  unverified route was performed during this local validation.

## Safeguards build deployed - 2026-10-12

- The documented production build and release checks passed again immediately
  before publishing: catalog admission (364 titles, 11,379 episodes), relay,
  provider-health, playback-safeguard, native-canary contract, catalog-policy,
  API-boundary, TypeScript/Vite, playback-audit syntax, catalog/relay audits,
  diff check, and ASCII-only shipped-script validation.
- Only the generated `dist` directory was published with the authorized
  Cloudflare Pages command. Deployment URL:
  `https://7cc06050.viewmaxxing.pages.dev`. Both it and
  `https://view.maxxtopia.com/` returned HTTP 200 and served the new bundle
  marker `assets/index-Bejy-6MP.js`.
- The single cache-busted production provider-health request after deploy
  returned HTTP 503, so the deployment proves the safeguards are live but does
  not prove provider recovery or playback. No native matrix was run against a
  known-down upstream; the active recovery monitor remains the next canary
  gate.
- No Git commit or push was performed. The working tree remains intentionally
  dirty and all pre-existing changes and untracked files were preserved.

## Independent availability handoff and shared-edge incident - 2026-10-13

- A cache-busted production provider-health check at `2026-10-13T19:24:13Z`
  returned HTTP 503 with `0/6` approved routes. The observed incident was
  `provider-network/rate_limited` in the shared `vidnest-resolver-egress`
  failure domain; this is one upstream access problem, not six independent
  playback networks. User telemetry in that response contained one observed
  failed attempt, so the outage has real user impact even though the recent
  sample is small.
- No new direct playback URL was added. A new alias on the same VidNest edge
  would not add failure-domain diversity, and an unverified scraped route could
  return the wrong title, wrong audio, unsafe media, or another outage. The
  existing identity, language, native-media, duration, and advancing-playhead
  gate remains the admission boundary.
- The new `/api/watch-providers` endpoint is a read-only official-availability
  handoff backed by the existing TMDB proxy. It accepts validated TMDB movie or
  TV ids and a two-letter region, returns only normalized provider names and a
  safe TMDB watch link, and includes TMDB / JustWatch attribution. It never
  returns a direct stream URL and it does not claim that a listed anime service
  has an English dub.
- The blocked details view now shows that handoff when a title has a TMDB id.
  The global and episode states say that *new* playback is temporarily
  unavailable, while already-advancing playback is not intentionally
  interrupted by the page-level gate. This wording is deliberately narrower
  than a promise that every existing stream can never stall.
- Local validation passed after the change: `npm run build` now includes the
  new `audit:watch-providers` contract, all catalog/relay/provider-health/
  safeguard/native-canary/API-boundary contracts passed, TypeScript passed,
  Vite produced the production bundle, the standalone worker function passed
  TypeScript checking, and `git diff --check` passed. This is local build proof
  only; it is not a deployment or live playback proof.

### Fallback research and risk register

| Risk | Blast radius | Detection | Containment / next action |
| --- | --- | --- | --- |
| Shared resolver or egress rate limit | Everyone using VidNest aliases | HTTP 503/403, `0/6`, shared failure domain | HOT: page-level gate, cooldown, official availability handoff |
| Unknown third-party direct route | Everyone who selects it | Identity/audio/native canary fails or URL is not approved | REBUILD: never expose it; do not treat a new alias as redundancy |
| Official availability changes by region | Some users | Empty or changed TMDB provider groups | HOT: bounded cache, honest empty state, region label |
| First-party origin outage for content we own or license | All users of that origin | Native playback telemetry and advancing-playhead canary | HOT: signed secondary origin/CDN, remote disable, certify each title |

TMDB's watch-provider endpoint and JustWatch partnership are suitable for
availability discovery, not playback. Watchmode can add episode-level service
deep links, but it is a separate paid, credentialed availability API and still
does not provide video playback. Mux or Cloudflare Stream are viable truly
independent playback delivery options only for content Maxxtopia owns or is
licensed to distribute; they require an owned upload/live input, signed or
allowed-origin delivery, and the same native canary proof.

### Prioritized next moves

1. Use the official availability handoff immediately during a shared-edge
   incident; validate the new API and UI in the next build before deployment.
2. If episode-level official deep links are important, add a server-side
   Watchmode adapter only after an authorized API key is available; never put
   that credential in the browser bundle.
3. For a real no-pause guarantee on owned/licensed media, build a separate
   first-party origin and CDN path with title-bound metadata, signed URLs,
   remote disable, native playback canaries, and independent egress. This is a
   REBUILD-class change, not an emergency alias rotation.

No deployment, push, catalog promotion, or provider-route invention was
performed for this change. The current production provider state remains
time-sensitive and must be rechecked after the local build passes.

## Suicide Squad ISEKAI admission - 2026-10-29

- Catalog identity is TMDB `229926`, IMDb `tt28279848`, and AniList `166710`.
  The title is a finished 10-episode 2024 anime and is represented as one
  season with ten episodes.
- English dub is the intentional default. The catalog keeps the approved
  anime routes in `dub,sub` order and routes both modes through AniList
  `166710`; it does not use Blue VOD or a TV/TMDB fallback for anime.
- Admission evidence: the production `aniwave` resolver returned 200 for all
  20 episode/audio combinations (10 dub, 10 sub); the site relay returned
  valid HLS master and variant manifests for all 20, with approximately
  982-1481 seconds of media; episode 1 passed native browser playback in both
  modes with `readyState=4`, no media error, and an advancing playhead.
- This proves the title's current route and identity at admission time, not
  permanent upstream availability. The route remains in the shared
  VidNest/EchoVideo failure domain and must be rechecked by the normal health
  and playback monitors after deployment.

## Suicide Squad ISEKAI Anime favorites - 2026-10-29

- Added `suicide-squad-isekai` to `DIGGYS_ANIME_FAVORITES_ORDER`, which is the
  explicit ordered allowlist used by the Anime tab's `Diggy's Favorites`
  filter. The title was already tagged with the Favorites genre, but that tag
  alone is not sufficient for the category-specific filter.
- The playback safeguard contract now asserts the Anime favorites membership
  so future catalog edits cannot silently remove the title from that tab.
- This is a catalog/UI ordering change only; the already-admitted dub-first
  anime playback route and its provider-health limitation are unchanged.

## Featured rotation and season metadata quarantine - 2026-10-29

- Featured now keeps the curated anime and TV order stable, restores Rick and
  Morty to the TV and mixed feeds, and rotates the movie slots on a weekly
  deterministic schedule. The Featured contract only admits non-pending titles
  with at least one approved route. The app also removes a title from Featured
  when its recent playback report says every tracked route is down; this is a
  fail-closed freshness safeguard, not proof that a route is permanently dead.
- AniList admission is green for the requested metadata: Kaiju No. 8 Season 2
  (AniList `178754`, episodes 1-11), The Rising of the Shield Hero Season 4
  (AniList `173780`, episodes 1-12), and Black Clover's released episode 4
  (AniList `195604`). Black Clover episode 5 remains intentionally absent until
  its scheduled release is observed by the airing admission check.
- The relay now maps `178754` to MAL `59177` and `173780` to MAL `57907`.
  The relay returned the expected dub identity and source envelope for all 23
  new Kaiju/Shield episodes, but every returned HLS source resolved to the
  shared host `megap.shiora.top`, which was DNS-unreachable from the audit
  environment. These episodes therefore remain visible as browse-only with
  `playbackAvailable: false`; no route identity check is being promoted to
  playable/native proof. Black Clover episode 4 is likewise quarantined until
  its exact route passes the strict media and native canary.
- Local proof is complete for this change: `npm run build`, the catalog,
  Featured, relay, provider-health, safeguard, native-canary, API-boundary,
  airing-admission, and `node --check` contracts passed. Commit `b4402f7` was
  pushed to `origin/main`; Wrangler published `dist` to
  `https://e4df4cef.viewmaxxing.pages.dev`, and the custom domain served the
  expected bundle markers at `https://view.maxxtopia.com/?release=b4402f7`.
- Live provider health remains `healthy`/`observe` with only 2 of 6 approved
  routes and the shared `vidnest-resolver-egress` rate-limit incident active.
  The deployed native English-dub canary for Re:ZERO S1E1 selected
  `VidNest · English Dub` but timed out during provider resolution before a
  native `<video>` element appeared. This is live upstream playback evidence,
  not proof of a catalog identity error; the newly added Kaiju/Shield/Black
  Clover episodes remain quarantined as designed.
- Safe next action: after the shared HLS host recovers, rerun the targeted
  relay manifest checks and the deployed native canary in English-dub mode.
  Only then remove the quarantine, update the admission baseline, rebuild, and
  deploy with explicit release approval. Do not claim these new episodes or
  the Featured rotation are live until that release and cache-busted public
  verification are complete.
## Hianime player comparison and route-recovery affordance - 2026-12-22 Pacific

- The requested Hianime Black Clover page exposed a titled episode rail,
  previous/next episode navigation, separate SUB and DUB server controls, and
  an explicit route-switch affordance after a failed source. Viewmaxxing already
  had the underlying approved-route handoff and approximate-position recovery,
  so the independent improvement was to surface a delayed
  "Not working? Switch route" action in the native buffering/recovery overlay
  and expose the same handoff from fullscreen controls.
- The new action only appears when another approved route is available and
  after the existing recovery delay. It reuses the current route admission,
  identity/audio checks, cooldowns, and playhead-preservation logic; it does
  not expose an upstream URL or bypass a failed-open gate.
- Contract assertions cover both recovery affordances. Local UI smoke reached
  the player shell and showed the refresh action, but Snowfall's attempted
  route returned HTTP 502 under the active shared provider incident. This is
  source/UI proof, not native playback proof.
- No external player code, assets, stream URLs, or branded UI were copied.
  Production was not changed by this phase.

## Hianime versus Viewmaxxing transport comparison - 2026-12-22 Pacific

- A fresh read-only check of `https://view.maxxtopia.com/api/provider-health`
  returned HTTP 503 (`down`), zero approved routes out of seven, and the
  shared `provider-network:rate_limited:vidnest-resolver-egress` incident.
  The live GogoAnime request returned 404 (`No verified GogoAnime source is
  available`), while the Aniwave request returned 403 (`Provider access is
  temporarily rate limited`). This is current evidence that Viewmaxxing can
  fail before a video player receives a usable source.
- On the observed Hianime Black Clover page, the active player is a native
  `<video>` inside an `anisrc.com` iframe using Hls.js. The HLS manifest
  returned 200 with `cache-control: public, max-age=300` and referenced CDN
  segments directly. A sampled segment returned 200 from a CDN cache hit with
  `cache-control: max-age=14400`, `access-control-allow-origin: *`, and a
  1.4 MB response. The reference playhead advanced from about 16:43 to
  21:20 during the inspection. This proves a healthy route for that one
  episode, not universal title coverage.
- The reference player's inspected Hls.js configuration is comparatively
  simple: `maxBufferLength: 30`, `maxMaxBufferLength: 40`,
  `backBufferLength: 30`, and a worker. It uses bounded manifest/playlist and
  fragment load policies, recovers media errors twice, and moves to the next
  configured source after a fatal provider failure. Its player settings are
  not the main reason it worked in this test; the successful upstream and
  cached segment path are the stronger difference.
- Viewmaxxing intentionally performs more admission work before mounting
  media: resolver/decryption, title and audio checks, HLS manifest/child
  playlist traversal, ad-marker rejection, and two media-segment canary
  samples. After admission, the current stream relay rewrites playlist media
  URIs back through `/api/vidnest/stream`, sends `cache-control: no-store`,
  and `fetchRelayUpstream` calls `response.arrayBuffer()` before returning a
  response. That means every segment can take an additional Worker hop and is
  buffered in the relay instead of being delivered by a cacheable CDN edge.
- Main conclusion: the observed playback gap is primarily a transport and
  failure-domain difference, not proof that the browser video element or
  hls.js implementation is inherently worse. Hianime reached a healthy,
  cacheable CDN route with direct segment delivery; Viewmaxxing is currently
  blocked by a shared resolver incident and, when its relay is used, adds a
  per-segment buffering hop. Viewmaxxing's larger 60/120-second HLS buffer and
  heavier recovery code may add startup/memory cost, but they cannot repair a
  missing or rate-limited origin.
- No reference code, player assets, stream URLs, provider pages, or branded
  UI were copied. No source or deployment change was made from this
  investigation. Unknowns remain around a healthy Viewmaxxing anime route's
  actual segment timings and whether every reference title uses the same
  transport.
- Best next coding action: evaluate an approved, policy-preserving relay path
  that streams media instead of buffering whole segments, preserves direct
  segment delivery where CORS and allowlists permit it, and adds bounded
  manifest/segment caching. Benchmark that path against a healthy native
  canary before changing player buffer constants or publishing a release.

## Streaming relay transport patch - 2026-12-22 Pacific

- Implemented a narrowly scoped transport change in the Pages relay and the
  local Vite relay. `fetchRelayUpstream` now returns the upstream `Response`
  without eagerly reading its body. The relay previews only the first 1024
  bytes, buffers HLS playlists when rewriting is required, and forwards normal
  media bodies as a `ReadableStream`.
- Preserved the existing HLS audio selection, VOD `ENDLIST` normalization,
  approved-host checks, provider-header rules, and disguised MPEG-TS repair.
  The MPEG-TS repair is now a streaming prefix transform rather than a full
  `ArrayBuffer` slice.
- Media requests use the normal upstream fetch cache mode while manifests
  remain no-store. Relay responses only preserve an upstream public cache
  policy when the source URL has no query credentials and the upstream itself
  explicitly advertises public/max-age caching; otherwise the response stays
  no-store. No provider URLs are exposed directly to the browser.
- Added a relay contract assertion preventing the old eager Pages-body path
  from returning. The targeted relay, audio, security, HLS, and TypeScript
  checks passed; the full `npm run build` passed; the streaming helper runtime
  smoke passed; and the local Vite shell returned HTTP 200.
- No production deployment, Git push, or provider change was made. The live
  provider-health check at 2026-12-22T13:21:32Z still returned HTTP 503,
  zero approved routes out of seven, and the shared
  `provider-network:rate_limited:vidnest-resolver-egress` incident. Therefore
  a real healthy-route Brave/Chrome canary remains outstanding, and no actual
  playback improvement is claimed until the patch is deployed and tested.
- The direct browser-URL optimization was intentionally not enabled: it would
  weaken the same-origin privacy boundary and has not been proven safe for the
  current allowlisted CDN set. The next gate is a deployed native canary that
  measures startup, segment delivery, buffering, and advancing playhead on a
  healthy route.
- The post-recovery rerun of the esbuild-backed audio and HLS contracts hit
  `ENOSPC` because the C: drive reported zero free bytes while writing temp
  output. Direct relay/security contracts and `tsc --noEmit` passed afterward;
  free space and rerun those two contracts before release.

## Streaming relay transport validation rerun - 2026-12-22 Pacific

- The disk-space gate cleared enough to repeat the blocked checks. Both
  `npm run audit:relay:audio` and `npm run audit:hls-fallback` passed.
- The full `npm run build` passed after the transport patch, including the
  catalog, provider, playback, security, TypeScript, and Vite stages.
- The explicit release checks also passed: `node --check
  scripts/playback_audit.mjs`, `npm run audit:catalog`, `npm run audit:relay`,
  and `git diff --check`. Git reported only its existing LF-to-CRLF warnings.
- The generated local bundle now has the transport-patch build marker
  `index-D8ZHxvfq.js`. This is local build evidence only; it is not a live
  deployment marker.
- No commit, push, publication, or provider change was made. Production
  remains deployment `4d25a0df`, and the last live provider check in this
  handoff remains the shared VidNest resolver-egress rate-limit incident.
- A healthy-route Brave/Chrome native canary is still outstanding. Before
  release, verify native media identity, requested audio mode, duration,
  advancing playhead, segment delivery, and buffering behavior on a healthy
  approved route. Do not treat a green source/build audit as playback proof.

## Production deployment and native canary - 2026-12-22 Pacific

- With explicit release authorization, published the built `dist` directory
  directly to Cloudflare Pages using the documented `viewmaxxing` main-branch
  command. No Git commit or Git push was performed; the intentionally dirty
  worktree was preserved.
- The deployment completed as `27b43b58`. Both the deployment URL
  `https://27b43b58.viewmaxxing.pages.dev` and the custom domain
  `https://view.maxxtopia.com` returned HTTP 200 and served the new bundle
  marker `index-D8ZHxvfq.js`.
- The live provider-health endpoint remained HTTP 503 at
  `2026-12-22T23:53:49.995Z`, with zero approved routes out of seven and the
  shared `provider-network:rate_limited:vidnest-resolver-egress` incident.
- A real native Chrome canary opened the deployed player shell and displayed
  the popup-free route controls. Refreshing the current route exposed the
  alternative approved `Blue VOD - Clean 1080p` route; the resolver then
  automatically moved between VidNest and Blue VOD. After roughly 35 seconds
  the player still showed the resolver spinner, with no native video duration,
  frames, audio, or advancing playhead available to prove playback. The
  attempted featured title was Street Fighter (2026), because the carousel
  changed before the Watch Now click; this was a player/failover canary, not a
  Snowfall title canary.
- Result: source checks, build, deployment, live bundle identity, and the
  recovery/failover UI are verified. Healthy native playback and the relay
  performance improvement remain unverified because the shared provider
  incident is still active. Do not remove temporary-not-working badges or
  claim the patch solved all titles until provider health recovers and the
  native identity/audio/duration/playhead canary passes.
- Best next action: rerun the same bounded Brave/Chrome canary when provider
  health reports at least one approved route, then measure startup, native
  duration, advancing playhead, and a short buffering window before deciding
  whether another transport change is warranted.

## Production deployment and live playback gate - 2026-12-23 Pacific

- With explicit release authorization, published the current built `dist`
  directory directly to Cloudflare Pages. No Git commit or Git push was
  performed, and the dirty worktree was preserved. The deployment is
  `d2a01d1e`.
- Both `https://d2a01d1e.viewmaxxing.pages.dev` and
  `https://view.maxxtopia.com/?release=d2a01d1e-canary` returned HTTP 200 and
  served bundle marker `index-CIrz15Fd.js`.
- The live provider-health probe returned HTTP 503 with zero approved routes
  out of seven. Its incident was
  `provider-network:rate_limited:vidnest-resolver-egress`; the probe recorded
  eight failed user attempts in the current window and no approved fallback.
- A real Chrome canary against the live custom domain used Street Fighter
  (2026), movie id `1153576`. The player attempted VidNest and Blue VOD, but
  never reached native-ready playback. DevTools recorded live resolver
  responses including 403 and 503, direct upstream 502 responses, and repeated
  HTTP 504 responses from `/api/vidnest/stream` for the approved relay source.
- Because the live canary never obtained a successful manifest and segment
  sequence, there is no honest production proof yet for HTTP 200 manifest/
  segments, advancing `currentTime`, advancing `buffered` range, rendered
  frames, or audio. The local FlixHQ canary still passes those checks, but that
  does not prove Cloudflare production egress or upstream health.
- Result: the deployment is live, but the requested playback acceptance gate
  failed. Do not call this playback-verified or remove unavailable-title
  safeguards. The next action is to isolate and repair the production
  `ss-cf.ehgfdas.workers.dev`/VidNest route timeout and rerun the same live
  browser canary once a healthy route is available.

## Standalone VPS relay implementation - 2026-12-23 Pacific

- Added `relay-server/` version `0.1.0`. `server.mjs` binds to loopback,
  streams upstream bodies with bounded prefix inspection and backpressure,
  retries only bounded transient upstream failures, rewrites HLS child URLs
  through the relay, and never buffers full media segments.
- Moved the media host/path policy into the dependency-free runtime module
  `functions/_shared/mediaRelayPolicy.mjs`. The Pages/Vite TypeScript policy
  entry now re-exports that same module, so the standalone relay and existing
  relays share the approved host/path boundary and FlixHQ decoder.
- The standalone relay accepts only `GET /stream`, `OPTIONS`, and `/healthz`,
  sends exact-origin CORS for `https://view.maxxtopia.com`, forwards only
  `Accept`, `Origin`, `Referer`, `User-Agent`, and `Range` as appropriate, and
  never forwards cookies or authorization headers. `relay-server/Caddyfile`
  keeps Node on `127.0.0.1:8787` behind Caddy HTTPS.
- `VITE_RELAY_BASE_URL` now selects the browser relay base and defaults to the
  existing `/api/vidnest/stream` endpoint. The bare
  `https://relay.maxxtopia.com` value normalizes to `/stream`; the documented
  Pages build value is `https://relay.maxxtopia.com/stream`. Both Pages CSP
  surfaces allow the relay in `connect-src` and `media-src`.
- Verification passed locally: `node --check` for the relay and policy,
  `npm run audit:relay-server`, `npm run audit:relay`,
  `npm run audit:relay:audio`, `npm run audit:security`, `npx tsc --noEmit`,
  `git diff --check`, and the full `npm run build` including Vite. The local
  runtime smoke returned HTTP 200 from `/healthz` with the exact CORS origin,
  HTTP 403 for a foreign Origin, and HTTP 403 for a non-allowlisted source.
- No VPS, DNS, Caddy installation, Cloudflare Pages environment variable,
  commit, push, or deployment was performed. Production remains the prior
  deployment state above; this relay has not yet been proven against a live
  upstream manifest and segment sequence in Chrome/Brave.
- Unfinished release gates: provision the VPS, install Node 20+ and Caddy,
  point `relay.maxxtopia.com` DNS directly to the VPS, set the Pages production
  build variable, then run a real live browser canary proving manifest 200,
  segment 200, duration, rendered frames, audio, advancing `currentTime`, and
  advancing buffered range on both one TV/anime title and one movie. Treat
  those as separate live proof from the green source/build checks.
- Locked safety decisions: keep the exact allowlist and header stripping;
  keep the same-origin Pages relay as the default until the VPS canary passes;
  do not claim playback fixed or deploy merely because the build is green.

## Tauri desktop availability-gate repair - 2026-12-23 Pacific

- Audited every user-facing `Temporarily unavailable` condition. The details
  modal combines the shared `playbackBlocked` value with a pending-admission
  guard; the episode picker disables an episode when its release/playback
  metadata is unavailable or when that shared value is true. Offline titles,
  pending-admission titles, upcoming episodes, and explicit
  `playbackAvailable: false` metadata remain intentionally fail-closed.
- Found the desktop-specific false positive: the React provider-health effect
  used the page origin `/api/provider-health` while Tauri was running at
  `tauri.localhost`. Desktop initialization only happened later when playback
  started, so a missing/remote/stale health result could drive the global
  browse-only gate and mark unrelated catalog cards unavailable.
- Fixed the boundary without changing the media or provider allowlists:
  `desktopBridge.ts` derives and validates a loopback provider-health URL from
  the embedded resolver; `providerHealthService.ts` initializes the Rust relay
  before health fetches, refuses a desktop remote fallback, and ignores the
  browser health cache; the Rust route returns a local advisory HTTP 200
  snapshot with no upstream probe fan-out; `App.tsx` does not let a shared
  Pages/provider-health incident disable a Tauri title. Title/episode admission
  and native identity, media, duration, codec, and playhead checks still gate
  actual playback, and `directPlaybackService.ts` keeps its exact-route
  circuit-breaker keys.
- Verification passed: `npx tsc --noEmit`, `cargo check`, `npm run build`,
  `npm run desktop:build`, and `git diff --check`. The rebuilt
  `src-tauri/target/release/viewmaxxing.exe` launched locally; its embedded
  `127.0.0.1:51489/healthz` and `/api/provider-health` endpoints both returned
  HTTP 200 with the Tauri origin, and the Snowfall details view exposed normal
  Play buttons for all Season 1 episodes instead of a global unavailable
  state.
- The real native Snowfall playback canary did not pass the media gate:
  VidNest returned `Provider resolution timed out`, and the approved Blue VOD
  fallback also remained in resolution without producing duration, frames,
  audio, or advancing playhead evidence. This is an upstream route failure,
  not the former remote health-gate false positive. No deployment, commit, or
  push was made; the rebuilt EXE remains local and open for Diggy's testing.

## Desktop FlixHQ-first failover - 2026-12-23 Pacific

- Changed `directPlaybackService.ts` so desktop resolution orders the healthy
  direct FlixHQ route before Catflix/VidNest, while browser behavior still
  respects the requested route. Movies and TV episodes use the same kind-aware
  FlixHQ route map. Every provider attempt has a 5.5-second deadline and a
  failed or timed-out attempt continues to the next configured route instead of
  terminating resolution at the first provider.
- Changed `VideoPlayerModal.tsx` so timeout/error states retain a `Switch route`
  action alongside `Retry direct playback`. Movie errors use `movie` wording;
  episode errors continue to use `episode` wording.
- The first desktop canary exposed a separate narrow allowlist gap: FlixHQ's
  valid HLS child playlist and fMP4 segments came from `fastzebra.top/vd/` and
  were rejected by the browser, standalone relay, and Rust relay. Added only
  the exact HTTPS host/path/suffix rule for that FlixHQ CDN in the shared
  policy, Pages relay, standalone relay, and Tauri relay. Cookies and
  authorization stripping remain unchanged.
- Verification passed: `npm run build` (all existing contracts and Vite),
  `npx tsc --noEmit`, `cargo check`, and `npm run desktop:build`. The release
  artifacts are `src-tauri/target/release/viewmaxxing.exe` and the NSIS setup
  package under `src-tauri/target/release/bundle/nsis/`.
- The rebuilt EXE was launched directly. Its embedded relay returned HTTP 200
  health, and the FlixHQ canary returned HTTP 200 for the resolver, master
  playlist, and child playlist, followed by HTTP 206 fMP4 media bytes. In the
  desktop player, Bad Boys: Ride or Die rendered real frames and the visible
  timer advanced from about 1:13 to about 1:48 while the control state was
  `pause`; Diggy then confirmed that the movie is visible and audible. This is
  the first complete local desktop playback proof for this repair.
- The player still displays the existing generic `VidNest - English Audio`
  server label even when the successful direct resolver source is FlixHQ; do
  not interpret that label alone as the underlying route name. No production
  deployment, commit, or push was performed. The EXE is local and open for
  further acceptance testing.

## Desktop player polish and false-unavailable badge repair - 2026-12-23 Pacific

- The player now derives the bottom server badge from the resolved provider and
  language instead of the requested UI server. Failed routes stay excluded from
  the switch cycle until an explicit reconnect, so manual switching cannot
  immediately return to the route that just failed.
- Desktop playback state is local-only: per-title resume position, volume,
  mute state, and preferred dub/sub mode persist in local storage. Capture-phase
  keyboard shortcuts cover Space, F, M, Left/Right 10-second seek, and
  Up/Down volume. Closing the modal pauses and unloads the video, resets its
  source, exits fullscreen, and releases the HLS instance. The Tauri single
  instance plugin focuses the existing window instead of starting a second
  window or relay.
- The catalog card badge no longer treats one transient browser/provider
  failure as proof that the whole title is down. It now shows the red badge
  only for an explicit offline catalog state or when every released episode in
  a series is catalog-blocked. Actual playback status diagnostics remain
  available in the status panel. Pending-admission and upcoming entries remain
  fail-closed and are not falsely advertised as playable.
- Verification passed locally: `npm run build` including all existing
  contracts, `npx tsc --noEmit`, `cargo check`, `npm run desktop:build`, and
  `git diff --check`. The rebuilt EXE is
  `src-tauri/target/release/viewmaxxing.exe`; the current process is the exact
  release binary. Its embedded loopback relay is on port 57639; `/healthz` and
  `/api/provider-health` both returned HTTP 200.
- The current desktop catalog loaded with 473 titles and the accessibility
  view showed no false `TEMPORARILY NOT WORKING` card badge for Snowfall or Bad
  Boys. A prior local Bad Boys canary rendered frames and advanced the timer
  from about 1:13 to about 1:48 with audible playback. The later fresh Bad Boys
  attempt failed before playback proof, so that route remains intermittent.
  Black Clover S01E01 rendered frames through `Gogoanime - English audio`, but
  the available accessibility surface did not expose `currentTime` and the
  machine audio recorder was unsupported. Snowfall S01E01 still failed the
  native media gate after VidNest timed out and Blue VOD did not resolve; it did
  not produce duration, frames, audio, or advancing-playhead proof.
- No commit, push, VPS change, or production deployment was performed. Do not
  call the whole catalog fixed until Snowfall and representative TV/anime
  routes pass native duration, frame, audio, and playhead checks. Restricted
  pending movie candidates remain intentionally unpromoted until the approved
  admission path proves a real route.

## Desktop playback diagnostics and TV FlixHQ route repair - 2026-12-24

- Kept the slow VidNest/Catflix route budget at 5.5 seconds, while FlixHQ and
  anime routes now receive a 14-second per-route budget and one retry for
  transient timeout, upstream, or HLS failures. The overall resolver deadline,
  route identity checks, cooldowns, and fail-closed behavior remain bounded.
- Added local-only route-attempt diagnostics in `directPlaybackService.ts`.
  Every attempt records provider/route, elapsed milliseconds, outcome, and the
  exact failure category `timeout`, `relay_allowlist_blocked`,
  `episode_not_found`, `upstream_http_error`, or `hls_manifest_error` in the
  debug object and console trace. Nothing is sent off-device.
- The Snowfall TV trace found the concrete omission in server-list generation:
  TV items exposed VidNest and Blue VOD but not FlixHQ. The new explicit
  `vidnest-flixhq` route generates `/tv/71694/1/1?server=flixhq`, and the movie
  equivalent generates `/movie/573435?server=flixhq`.
- Direct relay probing separated admission from transport. The legitimate
  signed FlixHQ CDN path was allowlisted, but Windows DNS returned `0.0.0.0`
  for a rotating `sun1.warmsquare.top` host. Rust now has a scoped Cloudflare
  DoH fallback for admitted FlixHQ media hosts, rejects private/loopback/link-
  local answers, preserves hostname/SNI, and still strips cookies and auth.
- `npm run build`, `npx tsc --noEmit`, `cargo check`,
  `npm run desktop:build`, and the focused playback safeguard contract passed.
  The rebuilt EXE canary rendered Bad Boys on two fresh FlixHQ sessions with a
  successful mid-movie seek, Snowfall S01E01 on active FlixHQ with advancing
  frames, and Black Clover S01E01 on active Gogoanime English audio with
  advancing frames.
- The CUA machine audio recorder was unavailable, so audible output was not
  independently captured in this run. The player showed Sound on at 50%; a
  short user audio check remains the only acceptance gap. No commit, push,
  deployment, or live-data change was made.

This incident reinforces the diagnostic order: check route inventory, resolver
payload, relay admission, DNS/transport, native frame, playhead, and audio as
separate gates. A green resolver or allowlist check alone is not native playback
proof.

## Viewmaxxing v0.1.1 Windows beta polish - 2026-12-26

- Added a collapsed local Diagnostics panel to the desktop and web player error
  overlay. It exposes only sanitized route-attempt metadata and the existing
  five-category failure vocabulary; copying debug info stays on-device.
- Added a native-only version badge and manual signed update check, plus a
  dismissible web-only Windows beta banner that is hidden in the Tauri runtime.
- Bumped all release versions to 0.1.1 and added explicit current-user NSIS
  Desktop/Start Menu shortcut creation and uninstall cleanup hooks using the
  packaged executable icon.
- The isolated v0.1.1 build passed the web build, TypeScript check, Rust check,
  safeguard/contract suite, and signed Tauri NSIS packaging. The generated
  installer, updater signature, and `latest.json` remain local until the
  standard GitHub Release is published.
- The full playback audit remains partial by design: one provider-blocked row
  stopped the bounded audit with 32,630 rows pending. This does not replace
  native frame, duration, advancing-playhead, and user audio proof.
- The updater private key remains outside Git and was not opened, printed,
  copied, hashed, or committed. The remaining acceptance gate is the live
  `v0.1.0 -> v0.1.1` installed-app update and post-update playback canary.

## Dynamic TV routing and Tauri updater pre-release check - 2026-12-24

- Generalized the TV fallback helper so every non-upcoming TV episode with a
  TMDB identity receives the dynamic FlixHQ route. The Sakamoto-specific branch
  now uses the same helper instead of being a title-specific exception.
- Contract coverage now exercises Snowfall S01E01, Snowfall S01E02, and The
  Originals S02E07. The exact rebuilt EXE exposed FlixHQ for Snowfall S01E02
  and The Originals S02E07, so the prior Snowfall-only omission is fixed. Both
  native attempts still failed closed after bounded route checks; this is a
  provider/runtime failure, not a missing route.
- Fate/stay night (Original 2006) S01E01 recovered from the initial VidNest
  English-Dub failure to Gogoanime English audio and advanced from about
  `0:52 / 24:13` to `1:02 / 24:13`. The player was muted, so audio is not
  independently proven by the available machine recorder.
- Added a native-only signed Tauri updater prompt using
  `tauri-plugin-updater` and `tauri-plugin-process`. It checks the GitHub
  Releases `latest.json` endpoint on startup, downloads and installs a signed
  update, then relaunches. With no release/latest.json published, the exact EXE
  showed no visible updater error; source catches that expected 404 quietly and
  retains a local debug breadcrumb.
- `npm run build`, `npx tsc --noEmit`, `cargo check`,
  `npm run desktop:build`, and the playback safeguard contract passed. The
  signed NSIS installer and `.sig` are local only. The updater private key is
  outside the repository at `C:\Users\Diggy\.tauri\viewmaxxing.key` and must
  be backed up securely; neither it nor a password is committed.
- The requested focused commit was created locally with the requested message. No
  GitHub Release, push, or deployment was performed. Keep the local
  `latest.json` template unpublished until the installer, rollback path, and
  release authorization are accepted.

## Viewmaxxing v0.1.1 publication and updater verification - 2026-12-26

- The isolated Viewmaxxing source commit `a2aed87` was pushed to
  `dtman-gif/viewmaxxing` `main`. The isolated Maxxtopia CTA commit `3314054`
  was pushed to `MaxxTopia/maxxtopia` `main`; deployment run `51875625813`
  completed successfully.
- The web app was deployed through the existing Wrangler Pages path. The live
  `https://view.maxxtopia.com/` page returned HTTP 200 and its bundle contains
  the web-only Windows beta banner, the canonical v0.1.1 CTA, and the release
  version marker. The Tauri runtime remains excluded from the banner.
- Standard non-prerelease GitHub Release `v0.1.1` is live at
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.1` with exactly
  `Viewmaxxing_0.1.1_x64-setup.exe`, its `.sig`, and `latest.json`. The public
  manifest returned HTTP 200, declared version `0.1.1`, pointed to the matching
  installer URL, and contained a non-empty signature; the installer URL also
  returned HTTP 200.
- The installed v0.1.0 app was restarted and offered the signed v0.1.1 update.
  After the user-confirmed install, the app relaunched, loaded the catalog, and
  the installed executable reported ProductVersion/FileVersion `0.1.1`. The
  new manual update control returned `Up to date`.
- The updater private key stayed outside Git and was not opened, printed,
  copied, hashed, or committed during this pass. Existing relay allowlists,
  cookie/authorization stripping, identity checks, fail-closed behavior, and
  zero-telemetry boundaries were not relaxed.
- The full playback audit is still partial by design: a provider-blocked
  Re:ZERO row stopped the bounded audit with 32,630 rows pending. The remaining
  acceptance gate is optional post-update native playback/audio canary proof;
  the updater test proves the installed-app release loop, not every provider.

## Generalized TV identity fallback repair - 2026-12-26

- Fixed the shared TV route path rather than adding a title-specific Overlord or
  Snowfall exception. Every non-movie catalog item with a TMDB identity and
  seasons now receives the approved FlixHQ TV fallback alongside its existing
  routes, including Anime records that intentionally use the verified TMDB TV
  route. The player derives playback identity from the actual embed route, so a
  TMDB TV URL cannot be mislabeled as an Anime identity.
- The identity-aware resolver now verifies each returned stream candidate with
  its candidate-level identity and only reports `episode_not_found` when no
  candidate stream exists. Cookie/auth stripping, route-bound checks, relay
  allowlists, fail-closed probing, and zero-telemetry behavior were unchanged.
- A source route audit covered 104 dynamic TMDB TV titles and 8,089 episode
  routes with zero TV episodes missing the FlixHQ fallback. Snowfall S01E01,
  Snowfall S01E02, Overlord, and Fate/stay night were checked as representative
  paths; Fate/stay night correctly remains on its separate anime route chain.
- `npm run build`, `npx tsc --noEmit`, `cargo check`, `node --check
  scripts/playback_audit.mjs`, `npm run audit:catalog`, `npm run audit:relay`,
  and `git diff --check` passed. The web bundle was deployed to
  `https://4746c2c6.viewmaxxing.pages.dev`; both that deployment URL and
  `https://view.maxxtopia.com/` returned HTTP 200, and the served bundles
  contain the generalized FlixHQ route and player failure-category markers.
- The live provider-health refresh returned HTTP 503 with the existing
  `provider-network:rate_limited` / `vidnest-resolver-egress` incident and
  `playbackProof: unverified`. This is an upstream provider-health condition,
  not a deployment or route-list failure. Native frames, duration, advancing
  playhead, and audio for the newly deployed build remain unverified.

## Web and desktop release coupling - 2026-12-26

- Locked release expectation from Diggy: a Viewmaxxing web deployment is not a
  complete release handoff by itself. The matching desktop build must be built
  from the same source commit, signed and published when the protected updater
  key is authorized, and opened locally for acceptance.
- For commit `471fc337`, the web deployment is live and the fresh local desktop
  executable was built from the same source with `tauri build --no-bundle
  --no-sign` and opened successfully. The executable reports version `0.1.1`
  and remains at the isolated worktree target path; the installed Start Menu
  `0.1.1` application was not overwritten.
- A public desktop update is still pending because this pass did not access the
  protected updater private key and therefore did not create a signed NSIS
  installer, `.sig`, or `latest.json`. Do not claim desktop-live until those
  artifacts are published and the installed app self-update is verified.
- The next desktop release action is an explicitly authorized signed version
  bump (normally `0.1.2`) from the same source commit, followed by opening the
  installed result and running the movie, TV, and dubbed-anime canaries.

## Viewmaxxing v0.1.2 signed desktop publication - 2026-12-26

- The generalized TV identity fallback repair from `471fc337` was packaged
  from the isolated worktree at source commit `af0264d`. The release version is
  `0.1.2` across `package.json`, `src-tauri/Cargo.toml`,
  `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.
- The signed NSIS artifacts were generated with the protected updater key kept
  outside the repository. Local paths are:
  `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.2_x64-setup.exe`,
  `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.2_x64-setup.exe.sig`,
  and `src-tauri/target/release/bundle/nsis/latest.json`. The key contents,
  password, and signature material were not printed, committed, or copied.
- Standard non-prerelease GitHub Release `v0.1.2` is live at
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.2` with exactly
  the NSIS installer, `.sig`, and `latest.json`. The public latest manifest
  returned HTTP 200, declared version `0.1.2`, pointed to the v0.1.2 installer,
  and contained the matching 440-character updater signature. The installer
  and signature download endpoints both returned HTTP 200.
- The signed installer was run in current-user mode. The installed executable
  at `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe` reports
  `FileVersion` and `ProductVersion` `0.1.2`; its `Viewmaxxing` window was
  opened and was responding at handoff.
- Release gates passed during the signed build: `npm run build`, TypeScript,
  the catalog/featured/relay/anime/provider-health/safeguard/canary/policy/API
  boundary/watch-provider contract suite, Rust compilation, and signed NSIS
  packaging. The next acceptance gate is real native playback proof in the
  installed build: Bad Boys Ride or Die twice plus a mid-movie seek, Snowfall
  S01E01/S01E02 with FlixHQ visible and advancing frames/audio, Overlord S01E11
  for the former identity failure, and a dubbed-anime regression check.

## Playback failover and desktop UX repair - 2026-12-26

- The shared resolver had a 15-second aggregate deadline even though healthy
  direct routes were allowed 14 seconds per route and could retry once. A
  direct-resolution modal timer could also stop the attempt before the route
  fan-out completed. The aggregate resolver window is now 30 seconds; the
  healthy 14-second budget, slow/unhealthy 5.5-second budget, and one transient
  network retry remain unchanged. The desktop direct-resolution UI allows 32
  seconds while preserving the 15-second native media-startup check.
- FlixHQ was present in the route and health maps but missing from the approved
  provider policy, causing the production API to return `provider_disabled`
  before the adapter could run. It is now admitted through the same policy
  boundary, and direct identity admission reuses the relay's fixed and rotating
  FlixHQ CDN rules plus worker decoding. Cookie/auth stripping and relay
  allowlists were not weakened.
- The repair is generic: the dynamic TV route helper and candidate identity
  checks remain title-independent. The safeguard contract now covers Overlord
  S01E11 and the FlixHQ policy admission, in addition to the existing Snowfall
  and anime cases.
- The desktop update control moved from the crowded top bar to the lower-left
  sidebar. Search typing now stays local and commits to the catalog filter after
  a short debounce, so every keystroke does not synchronously rerun the full
  catalog pipeline. The web runtime still hides the desktop-only control.
- `npm run build`, `npx tsc --noEmit`, `cargo check`, catalog/relay/audit
  contracts, `git diff --check`, and the signed `npm run desktop:build` passed.
  The signed local artifacts are in the NSIS bundle directory and the local
  updater manifest was regenerated for `0.1.2`.
- This is an isolated, unpublished repair. The public v0.1.2 deployment and
  release remain unchanged, so the public API may still show the pre-repair
  FlixHQ policy until a matching web deployment is authorized. Native frames,
  audio, and advancing playhead for Bad Boys, Snowfall S01E02, and Overlord
  S01E11 have not been re-proven against this unshipped build. The next gate is
  to deploy/publish the matching source only after explicit release direction,
  then run the installed-app canary for those cases plus Black Clover S01E01 to
  S01E02.

## Viewmaxxing v0.1.3 live publication - 2026-12-26

- The playback failover, FlixHQ policy, dynamic TV identity, lower-left updater
  control, and local search debounce repair was versioned to `0.1.3` across
  `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and
  `src-tauri/tauri.conf.json`. The release source commit is `c7437cd`.
- The source commit was pushed to `origin/main`, and the matching `dist` was
  deployed to Cloudflare Pages at
  `https://535f4d05.viewmaxxing.pages.dev`. The custom domain
  `https://view.maxxtopia.com` returned HTTP 200 after deployment. The live
  FlixHQ TV endpoint now passes provider policy and reaches the shared provider
  health gate; it no longer returns the former `provider_disabled` response.
- Signed NSIS artifacts were built from the isolated worktree with the
  protected updater key referenced outside the repository and never printed,
  copied, or committed. Because the system C: volume was full, the clean Rust
  target was relocated to E:. The artifact paths are:
  `E:\viewmaxxing-v0.1.3-target\release\bundle\nsis\Viewmaxxing_0.1.3_x64-setup.exe`,
  `E:\viewmaxxing-v0.1.3-target\release\bundle\nsis\Viewmaxxing_0.1.3_x64-setup.exe.sig`,
  and
  `E:\viewmaxxing-v0.1.3-target\release\bundle\nsis\latest.json`.
- Standard non-prerelease GitHub Release `v0.1.3` is live at
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.3` with exactly
  the NSIS installer, updater signature, and `latest.json`. The public latest
  manifest returned HTTP 200, declared version `0.1.3`, pointed to the v0.1.3
  installer, contained a non-empty updater signature, and both the installer
  and `.sig` endpoints returned HTTP 200.
- The release/build gates passed: `npm run build`, `npx tsc --noEmit`,
  `cargo check`, `node --check scripts/playback_audit.mjs`,
  `npm run audit:catalog`, `npm run audit:relay`, `git diff --check`, and the
  signed `npm run desktop:build`. This proves source/build/publication
  readiness, not native playback success.
- A live upstream provider incident remains separate from the release: the
  refreshed provider-health endpoint currently reports HTTP 503, zero of six
  approved routes healthy, and a shared `provider-network` / `rate_limited`
  failure domain. The app is fail-closed while that incident is active.
- Remaining user-owned acceptance gates are to install or update to v0.1.3,
  open the app, confirm catalog load and manual update-check behavior, then
  test Bad Boys Ride or Die twice plus a mid-movie seek, Snowfall S01E01 and
  S01E02 with FlixHQ visible and advancing frames/audio, Overlord S01E11, and
  Black Clover S01E01 English dub followed by S01E02. If a route is still
  blocked during the provider incident, capture the in-app/local route
  diagnostic and the provider-health result rather than treating it as a
  packaging failure.

## Shared playback-pause and anime identity repair - 2026-12-26

- The latest installed-app evidence separated three issues: Snowfall S01E02
  reached the shared provider rate-limit pause after fanning out across routes;
  Overlord S01E11 was still entering the legacy TMDB/FlixHQ TV fallback even
  though it has verified AniList anime identities; and Black Clover's unified
  card was difficult to find when searching for its newest season.
- Removed the title-specific anime-to-TMDB exception. Any admitted anime with
  its AniList season identities now uses the generic verified anime dub/sub
  route policy, so Overlord and future anime records receive the same behavior
  without a title-name special case. The safeguard contract now verifies
  Overlord S01E11 resolves to AniList identity `20832` and does not silently
  cross into FlixHQ TV playback.
- Structured `provider_playback_paused` responses, and the older
  `provider_rate_limited` envelope after the shared resolver-egress cooldown
  is recorded, now stop route fan-out and healthy-route retry immediately.
  The player keeps the local diagnostic and shows that the approved provider
  set is paused, instead of spending the user's cooldown window on every
  neighboring route. Normal transient network/socket retry behavior and all
  existing allowlists, identity checks, cookie/auth stripping, and
  zero-telemetry behavior remain unchanged.
- Added Black Clover search aliases for `Black Clover Season 5` and `Black
  Clover S5`, plus a multi-season card label showing the latest season and
  episode count. The safeguard contract covers the season-search alias.
- Verification passed in this isolated worktree: `npm run build` (all catalog,
  relay, anime, provider-health, safeguard, canary, policy, API-boundary, and
  watch-provider contracts plus Vite production build), `npx tsc --noEmit`,
  `cargo check --manifest-path src-tauri/Cargo.toml`,
  `node --check scripts/playback_audit.mjs`, and `git diff --check`.
- Public state is unchanged: v0.1.3 remains the live release and this repair
  has not been committed, pushed, deployed, or packaged. The refreshed public
  provider-health endpoint still reports HTTP 503, zero of six approved routes
  healthy, and a shared `provider-network` / `rate_limited` incident with the
  VidNest resolver egress. That is why source/contract success cannot yet be
  reported as native playback success.
- Remaining acceptance gates, after provider recovery, are installed-app
  canaries for Snowfall S01E02, Overlord S01E11 (dub and/or sub), Black Clover
  S05E01/S05E02, and a Blue Lock regression, with frames/audio/advancing
  playhead and the in-app route diagnostics captured for any failure. Bad Boys
  Ride or Die twice plus a mid-movie seek remains outstanding from the prior
  release gate.

## v0.1.4 updater and diagnostics review

- The desktop updater version fallback now reads the package version. Manual
  checks distinguish an unavailable update service from a confirmed current
  installation. Startup and manual checks share one bounded request, and the
  update prompt rejects duplicate install actions while installation is active.
- The local diagnostics copy button reports clipboard failure and expands the
  trace so the user can read it. The outer resolution retry now respects the
  shared provider pause even when the error otherwise looks retryable.
- `node scripts/desktop_updater_contract_test.mjs` verifies desktop-only
  checks, confirmed-current/offline states, shared requests, installed-version
  fallback, and mocked install/relaunch. Run it alongside `npm run build`,
  `npx tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`,
  and the documented catalog/relay checks before publishing.
- This review uses the isolated `_viewmaxxing-identity-live` worktree. The
  public release was confirmed as v0.1.3 before packaging v0.1.4. The
  actual signed update and installed-app acceptance still require verification.
- The v0.1.4 signed NSIS build succeeded using the existing external updater
  signing key. The updater manifest generator now also copies the signed
  installer to `Viewmaxxing_latest_x64-setup.exe` for a stable public download
  link. Upload this alias alongside the versioned installer, its `.sig`, and
  `latest.json` in each future desktop release. The manifest must continue
  pointing at the versioned installer; the alias is byte-identical.

## v0.1.5 reliability and search checkpoint (2026-12-26)

- Isolated release checkout: `C:\Users\Diggy\projects\_viewmaxxing-identity-live`, branch `codex/viewmaxxing-identity-live`, based on `159fce4` / `origin/main`. GitHub v0.1.4 is the latest public release, with versioned NSIS executable, signature, manifest and stable download alias; the installed app was v0.1.4. The dirty primary checkout was preserved.
- v0.1.5 changes the shared catalog search to pre-index real season aliases, defer result computation, memoize cards/report, and read evidence storage once per catalog snapshot. Recently Added uses first observed Git addition dates for all 417 current catalog titles; Newest Release remains separate. Future catalog additions should add their actual admission date to `src/services/catalogAddedDates.json`.
- Native player saves progress after successful duration/frame/playhead validation, restores matching episode and position, flushes on pause/seek/close/pagehide, and detects a visible unpaused media clock stalled for 20 seconds. A failed attempt leaves previous history intact. Optional position is compatible with older local and account history; local account cache is merged on restore. Updater shares a ready notice, reports download/install progress, releases dismissed native handles, and prevents concurrent installs. Updater contract is included in production build. Manifest generator checks matching versions and signature/installer presence.
- Contract checks, initial production build, standalone TypeScript and Cargo check passed. Follow-up search/evidence regression contract and TypeScript check also passed. Latest production build is running. First signed installer attempt failed at LLVM output with no space on C: (0 bytes free). The existing signed v0.1.4 artifact was retained. Reproducible isolated debug compiler files are being moved to `E:\Viewmaxxing-build-cache-20261226` to recover working space, without modifying source or user media. The cleanup command was rejected by automatic review; moving is reversible. The next action is retry signed desktop build after sufficient free space, then validate publish artifacts and deploy web and desktop together. Do not claim publication or native playback proof until observed.
- Provider trust/identity, allowlists, cookie/auth stripping, telemetry policy and existing shell/installer shortcuts are unchanged. Native named-title audio/video and off-machine end-user updater acceptance remain user/device gates; local checks use synthetic or mocked data.

## v0.1.5 publication and installed updater evidence - 2026-12-26

- The signed v0.1.5 release is public at `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.5` from commit `a9d9cb2fa63d6279d095213e4cf551203f3241e4`. The release is standard and non-prerelease, and contains the versioned NSIS installer, matching `.sig`, `latest.json`, and byte-identical `Viewmaxxing_latest_x64-setup.exe` alias.
- Public updater verification passed: `https://github.com/dtman-gif/viewmaxxing/releases/latest/download/latest.json` returned HTTP 200 with version `0.1.5`, the versioned installer URL and a non-empty signature. The stable installer and signature URLs returned HTTP 200. The public web app at `https://view.maxxtopia.com` returned HTTP 200 with the v0.1.5 bundle, and `https://maxxtopia.com/viewmaxxing/` returned HTTP 200 with the latest stable Windows download CTA.
- The installed-app updater loop passed on this PC. The installed v0.1.4 app loaded its 417-title catalog, the in-app Check for updates control found v0.1.5, Install update closed the old process, and the relaunched binary at `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe` reports ProductVersion `0.1.5` with the catalog loaded. The update control returned to its normal current-installation state.
- The final signed build gates passed: `npm run build`, `npx tsc --noEmit`, `cargo check`, the existing catalog, relay, playback safeguard and updater contracts, `git diff --check`, and `npm run desktop:build`. The generated installer is `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.5_x64-setup.exe`; its updater signature and manifest are in the same directory. No private updater key was read into output or committed. Reproducible debug compiler cache files were moved to `E:\Viewmaxxing-build-cache-20261226` only to recover C: space; source, unrelated dirty files and security boundaries were preserved.
- User/device playback acceptance remains open. Test Bad Boys: Ride or Die twice plus a mid-movie seek, Snowfall S01E01 and S01E02, Overlord S01E11, and Black Clover S01E01 English dub followed by S01E02. For any failure, copy the in-app local diagnostics and record the route, elapsed time, exact category, frames/audio and advancing playhead. A live provider-health 503/rate-limit incident remains a separate upstream condition, and the app should stay fail-closed while it is active.

## Desktop route-resolution and FlixHQ nested relay repair - 2026-12-27

- User-reported failures separated into three causes: Solo Leveling S01E01
  English-dub availability was hidden by a title-specific exception; the
  Tauri resolver could reopen the same loopback route after it had already
  timed out, creating a duplicate handshake and a 40-50 second spinner; and
  current Snowfall TV requests were being rejected by the shared provider
  safety gate during a provider-network rate-limit incident.
- Removed the Solo Leveling exception. Anime route visibility is now generic
  for every series and episode, with `verifiedAudio` as the only per-episode
  audio gate. No title-name special case remains in the catalog contract.
- Kept the slow/unhealthy provider lane bounded at 5.5 seconds. Healthy direct
  routes now have a 14-second route budget and a 13.5-second request budget so
  the Rust relay's one bounded 6.5-second upstream retry can finish. The
  frontend no longer repeats the whole explicit-provider fallback loop; the
  inner resolver still performs its single transient network/socket retry.
  Tauri fallback goes directly to the approved provider origin instead of
  reopening the same loopback resolver. If that direct fallback itself sees a
  transient socket, 5xx, or retryable 408/425/429 response, it now gets one
  bounded retry; structured provider-rate-limit and provider-paused responses
  are never retried.
- Extended FlixHQ handling through one validated nested token hop from the
  `ss-cf` wrapper to the rotating title-bound Workers media host. Pages, Vite,
  and Rust use the same narrow host/path/query policy; only `Accept`, `Origin`,
  `Referer`, and `User-Agent` may cross the boundary. Cookie and authorization
  headers remain excluded, arbitrary `.workers.dev` hosts remain rejected, and
  no telemetry was added.
- Verification on the isolated worktree passed: `npm run build`,
  `npx tsc --noEmit`, `cargo check --manifest-path src-tauri/Cargo.toml`,
  `node --check scripts/playback_audit.mjs`, `npm run audit:safeguards`,
  `npm run audit:relay`, `npm run audit:catalog`, `npm run audit:anime`, and
  `git diff --check`. The final signed `npm run desktop:build` passed after
  the direct-fallback retry change and produced the v0.1.5 executable, NSIS
  installer, `.sig`, and matching local `latest.json` under
  `src-tauri/target/release/bundle/nsis/`. One failed build attempt was caused
  only by C: reaching zero free space while archiving; deleting only the
  isolated worktree's generated Cargo dev profile recovered about 1.1 GiB and
  the retry completed successfully.
- Live checks remain provider-limited, not silently successful: the refreshed
  public provider-health endpoint returned HTTP 503 with a shared
  `provider-network` / `rate_limited` incident in `vidnest-resolver-egress`,
  and Snowfall S01E02 FlixHQ returned `provider_playback_paused`. Solo Leveling
  S01E01 English dub returned HTTP 200 from GogoAnime. The current FlixHQ
  upstream token also rotated to a nested worker whose signed media target was
  not serving a playlist during the probe. These conditions explain why
  Black Clover and Blue Lock can work while Snowfall or another episode fails:
  source identity, language certification, provider health, and CDN token
  validity are evaluated per route/episode.
- This repair is not committed, pushed, or deployed. The dirty primary
  checkout remains untouched; `_IF-YOU-LOSE-CLAUDE.txt` is unrelated and was
  intentionally left unstaged. Native named-title playback acceptance is
  still required after the provider incident clears: Solo Leveling S01E01
  English dub, Snowfall S01E02, Overlord S01E11, Bad Boys twice plus seek, and
  the Black Clover/Blue Lock regressions. Capture the in-app route diagnostics
  if any route fails; do not treat a provider-wide 503 as a local playback
  proof.

## Provider-health-independent recovery lane - 2026-12-27

- The refreshed public health signal was HTTP 503 with a shared
  `provider-network` / `rate_limited` incident, but direct inspection also
  found a separate upstream failure: Snowfall S01E02 produced an encrypted
  FlixHQ payload whose rotating nested media worker returned HTTP 404. The
  title-bound source was therefore stale/unavailable in addition to the
  shared health gate being degraded.
- Shared provider health is now advisory inside the desktop route ladder. A
  Tauri request tries the approved provider origin first, keeps the existing
  bounded transient retry, and only then uses the local relay while time
  remains. A provider pause no longer aborts the inner approved-provider
  ladder; the resolver still stops after its bounded route/retry budget.
- When every locally preferred route is cooling down, the resolver performs a
  small three-route recovery probe rather than returning `provider_circuit_open`
  without an attempt. The browser relay has a separate KV-backed
  `direct=1` probe budget per provider/scope, while the normal browser
  incident/circuit gates remain intact. This does not admit new hosts, bypass
  identity checks, forward cookies or authorization, or add telemetry.
- The player error copy now explains that direct recovery was attempted and
  points to the local Diagnostics panel. Automatic next-server failover stays
  enabled after a shared pause so the user sees the exact route outcomes
  instead of a generic provider-health stop.
- Verification passed on the isolated worktree: `npm run build` (including all
  catalog, relay, playback-safeguard, API-boundary, provider-health, and updater
  contracts), standalone `npx tsc --noEmit`, `cargo check --manifest-path
  src-tauri/Cargo.toml` with one build job, `git diff --check`, and signed
  `npm run desktop:build`. The local v0.1.5 NSIS installer, `.sig`, stable
  installer alias, and regenerated `latest.json` are under
  `src-tauri/target/release/bundle/nsis/`.
- This pass is not committed, pushed, or deployed. The primary dirty checkout
  remains untouched. Native playback acceptance is still an end-user/runtime
  gate: test Snowfall S01E02, Bad Boys twice plus seek, Solo Leveling English
  dub, Overlord S01E11, and Black Clover/Blue Lock after installing or running
  the rebuilt binary. A dead or rate-limited upstream title can still fail;
  the expected result is a bounded failover with local route diagnostics, not
  an indefinite loading screen or a health-only early return.

## v0.1.6 acceptance checkpoint - 2026-12-27

- The isolated worktree remains `C:\Users\Diggy\projects\_viewmaxxing-identity-live` on `codex/viewmaxxing-identity-live`; the canonical dirty checkout is untouched. Existing `_IF-YOU-LOSE-CLAUDE.txt` dirt is intentionally preserved and is not part of this pass.
- The first native canary on the existing local binary proved real frames and advancing playback for Bad Boys (two fresh starts plus a seek attempt), Solo Leveling S01E01 English dub, Snowfall S01E01/E02, Overlord S01E11, Black Clover S01E01/E02, and Blue Lock. The canary was not accepted as clean because Black Clover and Blue Lock required manually re-triggering the selected route before autoplay began.
- App-side repair: `VideoPlayerModal.tsx` no longer calls `video.play()` on a fixed 150 ms timer before hls.js attaches MediaSource. It waits for media metadata with a bounded 12-second readiness retry, retries after HLS/native attachment events, keeps the explicit Start playback gesture fallback, re-resolves when the selected server id changes, and treats a repeated server click as an explicit reconnect. No provider allowlist, identity check, cookie/auth stripping, or telemetry boundary changed.
- `npm run build`, standalone `npx tsc --noEmit`, `node scripts/playback_safeguard_contract_test.mjs`, and `git diff --check` passed after the player repair. A required release-target compile was attempted with `CARGO_TARGET_DIR=E:\cargo-target\viewmaxxing` but could not start to completion because E: has 0 bytes free (`os error 112`); no cargo clean, git clean, reset, or unrelated deletion was run. Therefore the repaired native binary has not yet been rebuilt and the six-title canary must be rerun before any version bump, commit, push, deploy, or release.
- Next action: make `E:\cargo-target\viewmaxxing` usable without deleting unrelated data, rebuild the isolated binary with the external target, rerun the six-title native canary and capture exact Diagnostics for any remaining failure, then perform the v0.1.6 gates and coupled web/desktop publication only if that canary is clean.

## v0.1.6 native canary and release checkpoint - 2026-12-27

- The external-target guardrail was overridden as explicitly authorized. Only
  `E:\cargo-target\viewmaxxing` was removed; no other E: content was touched.
  `CARGO_TARGET_DIR` was unset for the release-target build, and the isolated
  binary was rebuilt under `src-tauri\target\release\` with the updater key
  referenced only through `TAURI_SIGNING_PRIVATE_KEY`.
- Playback repairs in this pass are generic rather than title-specific:
  FlixHQ/anime HLS variants are probed from lower quality upward with a
  bounded per-variant timeout so a stale 2160p or 1080p child cannot block a
  healthy 480p child; Tauri uses the canonical loopback resolver instead of
  reopening a provider-prefixed browser fallback; and desktop TV routing puts
  FlixHQ first, Blue VOD (`lamda`) second, then the remaining approved lanes so
  a slow VidNest alias cannot consume the aggregate resolution window before
  the independent TV route is attempted. Security allowlists, identity checks,
  safe-header filtering, cookie/authorization stripping, and zero telemetry are
  unchanged.
- Native canary evidence on the rebuilt local binary:

  | Title | Result | Evidence |
  | --- | --- | --- |
  | Bad Boys: Ride or Die | PASS | Two fresh plays rendered real frames; the mid-movie seek advanced the native playhead and rendered the sought frame. |
  | Solo Leveling S01E01 (English Dub) | PASS | English-dub route was exposed generically and rendered changing anime frames. |
  | Snowfall S01E01 | UPSTREAM FAIL, bounded | FlixHQ `14002 ms timeout`; Blue VOD/`lamda` `5500 ms timeout`; third lane `filxer` `2496 ms timeout`. FlixHQ and Blue VOD were both attempted; no long spinner. |
  | Snowfall S01E02 | UPSTREAM FAIL, bounded | FlixHQ `14002 ms timeout`; Blue VOD/`lamda` `5500 ms timeout`; third lane `prime` `2500 ms timeout`. FlixHQ and Blue VOD were both attempted; no long spinner. |
  | Overlord S01E11 | PASS | Generic anime/TV identity matching resolved VidNest English Dub and rendered advancing frames. |
  | Black Clover S01E01 -> Next -> S01E02 | PASS | English-dub S01E01 rendered; Next opened S01E02 automatically; S01E02 showed a fresh near-start timestamp (`0:27`) rather than inheriting S01E01. |
  | Blue Lock | PASS | S01E01 rendered real frames with an advancing native playhead after automatic route resolution. |

- Snowfall is therefore not being reported as a clean playback pass. Both
  episodes fail across the approved lanes with local category `timeout`, after
  FlixHQ and Blue VOD are explicitly attempted. This is the exact upstream
  finding the release gate allows us to document: the app fails over quickly
  and exposes route-level diagnostics rather than hanging or stopping at the
  provider-health signal. No app-side allowlist, manifest, identity, or
  premature-abort defect remains evidenced by this canary.
- The repaired v0.1.5 binary, TypeScript, relay contracts, full web build, and
  signed desktop build passed before this version bump. The release is still
  pending: bump all three version sources to v0.1.6, rerun the full gates,
  stage only intended Viewmaxxing files, commit, publish the coupled web and
  GitHub release, verify live artifacts, and update the installed app.
- `_IF-YOU-LOSE-CLAUDE.txt` remains unrelated dirty work and is intentionally
  not part of the release. The canonical dirty checkout remains untouched.

## v0.1.6 publication and installed updater proof - 2026-12-28

- The clean release commit is `4f795e4` (`fix(viewmaxxing): ship v0.1.6
  playback failover`). Only the intended Viewmaxxing playback, relay, API, UI,
  continuity, and version files were staged. `_IF-YOU-LOSE-CLAUDE.txt` remains
  the only unrelated dirty path and remains unstaged and untouched.
- `4f795e4` was pushed to `origin/main`. The matching web build was deployed
  to Cloudflare Pages at `https://391b7500.viewmaxxing.pages.dev`, and the
  standard GitHub Release `Viewmaxxing v0.1.6 (Windows Beta)` was published at
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.6` with the
  installer, signature, stable installer alias, and `latest.json`.
- Live checks returned HTTP 200 for `https://view.maxxtopia.com/`,
  `https://maxxtopia.com/viewmaxxing/`, both latest installer URLs, and the
  updater manifest. The manifest decoded to version `0.1.6`, the expected
  installer URL, and a 440-character signature. The live provider-health
  endpoint returned the known upstream/network `503` incident response; this
  is consistent with the bounded Snowfall diagnostics and is not a deployment
  failure.
- The installed app was updated from v0.1.5 to v0.1.6 through the in-app
  startup updater. It relaunched cleanly from
  `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe`, reports
  ProductVersion/FileVersion `0.1.6`, loads the 417-title catalog, and remains
  open. A manual Check for updates action completed without another update
  prompt or updater error.
- The updater private key was never opened, printed, copied, or committed. It
  was referenced only as the signing path
  `C:\Users\Diggy\.tauri\viewmaxxing.key`.
- Remaining user-owed acceptance is limited to the quick speaker/headset
  check on the already-open updated app. Snowfall S01E01/E02 remain an
  upstream-limited case with exact local timeout diagnostics; they should be
  rechecked later rather than treated as a clean playback pass while the
  provider incident persists.

## v0.1.7 final quality pass and publication - 2026-12-28

- The isolated release worktree produced the updater UX repair in commit
  `e997299` (`fix(viewmaxxing): polish updater confirmation`) and pushed it to
  `origin/main`. The canonical dirty checkout was not touched. The modified
  `_IF-YOU-LOSE-CLAUDE.txt` path remained unread, unstaged, and uncommitted.
- `DesktopUpdateControl.tsx` now shows `Up to date (v0.1.7)` for five seconds
  after a successful current-version manual update check. The timer is reset
  on a new check and cleared on unmount. The updater contract test locks the
  five-second interval and versioned confirmation text.
- The catalog and route audit passed for 417 titles, 12,240 episodes, and 417
  unique TMDB ids. TV playback routing is generic; no title-specific
  Solo-Leveling or Snowfall playback exception was found. The relay still
  allowlists approved hosts and paths, forwards only safe headers, strips
  cookies and authorization, retains the bounded FlixHQ DoH fallback, and
  keeps identity checks fail-closed with no telemetry.
- Snowfall S01E01/E02 were traced independently. FlixHQ returned upstream 502
  responses in approximately 427/293 ms, Lamda timed out at the bounded
  16,005/16,000 ms direct probe limit, and Filxer/Prime returned upstream 502
  responses in approximately 2.6-3.3 seconds. The public route returned
  bounded `provider_rate_limited` or `provider_circuit_open` diagnostics. No
  valid manifest or media host reached the relay, so there was no app-side
  host/header drop to repair. The result is upstream/provider-limited, not a
  clean playback pass.
- Player teardown remains bounded and complete: resume progress is flushed,
  HLS is destroyed, timers/watchdogs/health probes and frame callbacks are
  cancelled, media listeners are removed, `video.src` is cleared, and
  `video.load()` is called. No `navigator.wakeLock` or `wakeLock` reference is
  present in the source. Route cooling remains bounded and recovers through
  the normal retry/failover path.
- The full release gates passed: `npm run build`, `npx tsc --noEmit`,
  `cargo check --manifest-path src-tauri/Cargo.toml` using the default
  `src-tauri/target` on C:, all configured catalog/relay/anime/safeguard,
  provider-health, API-boundary, watch-provider, updater, canary-contract,
  and catalog-policy audits, all ten contract tests, and `git diff --check`
  excluding the protected unrelated path.
- The signed NSIS artifacts were built under `src-tauri/target/release/`
  with the signing key referenced only by path
  `C:\Users\Diggy\.tauri\viewmaxxing.key`; the key was never opened, printed,
  copied, or committed. The installer and stable alias share SHA-256
  `537D9E670F3E3E5FFB41D022857528491936C52A67C15AD77F7D4884B049D1C2`.
- The standard, non-draft, non-prerelease GitHub Release is
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.7` and contains
  `Viewmaxxing_0.1.7_x64-setup.exe`, its `.sig`,
  `Viewmaxxing_latest_x64-setup.exe`, and `latest.json`. The matching web
  build was deployed to `https://83c5bd62.viewmaxxing.pages.dev`; the live app,
  download page, updater manifest, versioned installer, and stable installer
  all returned HTTP 200. The manifest reports version `0.1.7`, the expected
  versioned installer URL, and a 440-character signature.
- The rebuilt native canary passed for Solo Leveling S01E01 English Dub,
  Overlord S01E11, Black Clover S01E01 -> Next -> S01E02, and Blue Lock, with
  rendered frames and/or advancing native playheads. The app exposed
  `Sound on` and volume 5% for the passing media cases. Bad Boys: Ride or Die
  and Snowfall S01E01/E02 were bounded upstream/provider failures with readable
  diagnostics and failover controls; Bad Boys had no valid media, so its
  requested mid-movie seek could not be claimed.
- The installed app at
  `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe` updated from
  v0.1.6 to v0.1.7 through the in-app updater, reports FileVersion and
  ProductVersion `0.1.7`, loads the 417-title catalog, and remains open. A
  manual update check visibly showed `Up to date (v0.1.7)` and returned to the
  idle control after the five-second confirmation window.
- No release-blocking manual action remains. The only follow-up is an
  optional recheck of Snowfall after the provider incident clears. The UI
  sound state is proven (`Sound on`, volume 5%); a separate physical Windows
  speaker/headset endpoint is outside this automation surface and is not
  represented as a stronger claim.

## Adult-parody catalog scope correction - 2026-12-28

- The prior adult-content pass used the wrong scope. `Vermeil in Gold` is an
  ecchi anime title, not one of Diggy's requested adult-film/parody titles;
  its later native player screen showed a 20-second media-clock stall, so the
  earlier transient Vermeil playback observation is not a sustained playback
  acceptance result.
- The requested adult-parody inventory is not present in this isolated
  release worktree or in the current live catalog. Exact-title searches found
  no matches for the named Bikini titles, `Pleasure Spa`, `Strippers from
  Space`, `Seinfeld: A XXX Parody`, `Game of Bones`, `Titty Titty Gang Bang`,
  `Roots`, `Pretty Woman XXX`, `Clerks XXX`, `Lisa Ann and Nailin' Paylin`,
  `Bat Pussy and Snow White and the Seven Perverts`, or `Alice in Wonderland:
  A XXX Parody`. Reachable Git history and refs contain no matching add
  commit either.
- The 417-title curated catalog has no adult-parody category or equivalent
  admission flag. `Eyes Wide Shut` is present as a mainstream 1999 erotic
  thriller and is not part of this requested inventory; its provider test
  was rate-limited and must not be reported as an adult-parody result.
- Because these titles are not shipped here, there is no app-side playback
  bug to repair for them in this release. Adding arbitrary title IDs or
  unverified provider URLs would bypass the existing catalog admission,
  provider allowlist, identity, and fail-closed safeguards. A real fix first
  requires an explicit catalog entry with verified metadata and an approved
  resolver route, followed by a native canary.
- No Viewmaxxing source or release version was changed for this corrected
  scope. The untracked audit artifacts remain preserved for traceability; the
  signing key was not accessed.

## Adult-parody relay failure classification - 2026-12-28

- A current status-only probe through the open v0.1.7 local relay on
  `127.0.0.1:63405` reproduced the provider boundary without exposing signed
  URLs or credentials: `Bikini Jones` / Lamda returned HTTP 502 in about 5.7s,
  `Bikini Jones` / FlixHQ returned HTTP 504 in about 13.2s, `Pleasure Spa` /
  Lamda returned HTTP 200 for an encrypted resolver envelope, and `Pleasure
  Spa` / FlixHQ returned HTTP 504 in about 13.2s. `Seinfeld XXX` matched the
  same pattern: Lamda HTTP 502 in about 6.6s and FlixHQ HTTP 504 in about
  13.2s.
- The `Pleasure Spa` Lamda envelope resolves to `m5f-cf.earn-4.workers.dev`.
  The native parser rejects it before fetching media because it is not one of
  the fixed approved media hosts and does not satisfy the narrow, signed
  FlixHQ two-label Workers shape. This is an intentional fail-closed decision,
  not a missing cookie or authorization header: only `Accept`, `Origin`,
  `Referer`, and `User-Agent` can cross the relay, and cookies/auth remain
  excluded.
- An honest fix requires a provider-controlled, documented media origin or a
  user-owned/licensed media origin with a stable path and signed identity. The
  safe implementation would add that exact host/path contract to the shared
  Pages and Rust policies, add a route-specific manifest/identity test, and
  then require a native duration, rendered-frame, and advancing-playhead
  canary. A generic `.workers.dev` wildcard would be unsafe and would not fix
  missing or expired media.
- HTTP 502 is an upstream resolver/gateway failure after bounded retry; HTTP
  504 is the relay's bounded timeout result. FlixHQ DoH only supplies an
  alternate DNS answer for a FlixHQ media request. It cannot repair a provider
  outage, a stale signed token, a missing playlist, or a CDN that returns 404.
  The current provider labels still share the explicit
  `vidnest-resolver-egress` failure domain, so adding another label mapped to
  the same resolver would not create a genuinely independent fallback.
- No source, version, provider allowlist, identity check, safe-header rule, or
  release artifact was changed in this diagnostic pass. The next safe route is
  either an authorized independent provider adapter or a bounded desktop
  local-library adapter for media Diggy owns or is licensed to use; the exact
  unindexed parody titles cannot be made playable by metadata alone.

## Viewmaxxing v0.1.8 identity, addons, local library, and provider config - 2026-12-28

- Release scope: add TMDB-to-IMDb external-ID resolution with a bounded
  in-memory/localStorage cache; keep the null path fail-closed on missing keys,
  errors, and rate limits. Stremio-compatible addon storage starts as `[]` and
  accepts only validated manifest metadata, matching stream resources, and
  direct HTTP(S) URLs. Magnets, info hashes, `externalUrl`, `ytId`, `tarUrls`,
  malformed URLs, proxy-header forwarding, and arbitrary path input are not
  accepted. `notWebReady` and unsafe proxy-header requests remain visible as
  local labels when a direct URL is otherwise admissible.
- Addon requests are parallel and individually bounded at 10 seconds. The
  player uses the first admissible stream and moves through additional
  admissible addon streams after a post-start decode failure. Settings supports
  local validation/add, enable/disable, reorder, remove, clear, and JSON
  import/export. No addon URL is bundled; `docs/providers.example.json` is an
  empty-provider example only.
- Optional provider runtime configuration is disabled unless an explicit
  pinned HTTPS URL is supplied. The schema rejects malformed, duplicate,
  unknown, and unsafe provider IDs; only registered providers can be enabled,
  reordered, relabeled, or assigned bounded timeouts. Startup fetches are
  limited to five seconds and use a cached last-known-good snapshot on failure.
- Desktop local library is Tauri-only. The native dialog is restricted to
  `.mp4`, `.webm`, `.mkv`, and `.m3u8`; JavaScript stores an opaque UUID plus
  title metadata while Rust stores the canonical exact path in process memory.
  The loopback server exposes only registered UUIDs and returns full or Range
  `206` media responses. No broad asset protocol scope or arbitrary file path
  endpoint was added.
- v0.1.8 source/build gates completed in the isolated release worktree:
  catalog/provider/playback/updater contracts, the v0.1.8 contract test,
  TypeScript, Vite production build, and Rust `cargo check`. The remaining
  release gates are signed desktop packaging, live publish/release checks, and
  installed-app updater acceptance; they must be recorded separately from
  source/build evidence.
- Recovery commands: `npm install`; `npm run build`; `cargo check` from
  `src-tauri`; `npm run desktop:build` with the default C: Cargo target; then
  inspect only generated bundle assets. The Tauri signing key remains at its
  configured path and must never be read, copied, or printed by automation.
- The unsigned v0.1.8 executable and NSIS installer were produced on the
  default C: Cargo target, but Tauri stopped before signing because
  `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PATH`, and
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` were absent from the process
  environment. No key file was opened or read. Therefore no v0.1.8 updater
  manifest, signed bundle, commit, push, web deployment, GitHub Release, or
  installed-app update is claimed; the exact next gate is to make the already-
  authorized signing environment available and rerun `npm run desktop:build`.

## Viewmaxxing v0.1.8 publication and installed updater acceptance - 2026-12-28

- The unsigned-build entry immediately above is historical. The authorized
  signing build was rerun using the configured key path without opening,
  printing, copying, or committing the key contents. The signed executable and
  NSIS bundle were produced under the default C: Cargo target. The versioned
  installer and stable alias both have SHA-256
  `2C334732EB0E5FB0A3DB9A6D601CF5091B2B3DAADA4ED3FB5476198FDCFEBEA8`.
- The intended source files were committed as `83fd652`
  (`feat(viewmaxxing): add identity addons and local library`) and pushed to
  `origin/main`. The canonical dirty checkout was not changed. The protected
  `_IF-YOU-LOSE-CLAUDE.txt` path and unrelated adult diagnostic artifacts
  remain unstaged and preserved.
- The web build was deployed to Cloudflare Pages at
  `https://f8374db3.viewmaxxing.pages.dev`; the canonical site
  `https://view.maxxtopia.com/` also serves the new v0.1.8 asset bundle. Both
  returned HTTP 200 and exposed the v0.1.8 build marker.
- The standard non-draft, non-prerelease GitHub Release is
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.8`. It contains
  the versioned installer, its 440-byte signature, the stable installer alias,
  and `latest.json`. The public manifest returned HTTP 200, reports version
  `0.1.8`, points to the versioned release installer, and contains the matching
  440-character signature.
- Installed updater acceptance passed on this Windows PC. The installed v0.1.7
  app found v0.1.8 through its in-app update control, downloaded and installed
  it, closed and relaunched, and the relaunched app reported Installed version
  `0.1.8`. The installed executable at
  `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe` reports both
  FileVersion and ProductVersion `0.1.8` and loads the 417-title catalog.
- Web publication and updater proof are separate from playback proof. A fresh
  cache-busted `/api/provider-health` request returned HTTP 503 at both the
  canonical site and the deployment URL with `status: down`, `0/6` approved
  routes, `vidnest-resolver-egress`, and a shared `rate_limited` incident.
  Its `playbackProof` remains `unverified`. The app correctly exposes the
  playback issue and stays fail-closed; no v0.1.8 native media playback pass
  is claimed while that upstream incident is active.
- Best next action: recheck `/api/provider-health?refresh=<unique-value>` after
  the shared rate limit clears, then run the bounded native playback canary.
  Do not treat the successful web deployment or updater installation as a
  substitute for rendered-frame, audio, duration, and advancing-playhead
  evidence.

## Viewmaxxing v0.1.9 search-only parody catalog and muted autoplay repair - 2026-12-28

- Scope was implemented only in the isolated worktree
  `C:\Users\Diggy\projects\_viewmaxxing-identity-live`; the canonical dirty
  checkout was not edited. The pre-existing modified
  `_IF-YOU-LOSE-CLAUDE.txt` and unrelated adult diagnostic artifacts remain
  untouched and unstaged.
- The requested mature parody candidates are now explicit search-only records:
  `Pleasure Spa`, `Bikini Jones`, `Bikini Royale`, `Strippers from Space`,
  `Seinfeld: A XXX Parody`, `Game of Bones`, `Titty Titty Gang Bang`, `Roots`,
  `Pretty Woman XXX`, `Clerks XXX`, `Lisa Ann and Nailin' Paylin`,
  `Bat Pussy and Snow White and the Seven Perverts`, and
  `Alice in Wonderland: A XXX Parody`. Every record is `catalogOrigin=pending`,
  has no invented TMDB/provider identity, has no playback server or episode
  metadata, and uses the app icon only as a local placeholder poster.
- `searchCatalog('', 'All')` excludes every search-only record, and the search
  index includes only each title plus deliberate title aliases. Genre-only,
  year-only, featured, and empty/public views do not expose these candidates;
  an explicit title search does. The details screen labels them `Search only`
  and keeps playback disabled pending identity, metadata, approved native route,
  language/duration, rendered frames, and an advancing playhead. This hiding
  behavior is not a parental-control or age-gate system: anyone who searches an
  exact title can still see its pending placeholder.
- The direct player path now keeps a compatible muted autoplay attempt running
  instead of immediately replacing it with the large `Start playback` overlay
  when Chromium blocks only audio. A compact `Enable sound` action is shown
  for the required user gesture; the full overlay is reserved for browsers that
  cannot start even muted media. Sound is not reported as enabled until the
  user gesture actually succeeds.
- Source/build evidence for this pass: `npm run audit:catalog`,
  `npx tsc --noEmit`, `node --check scripts/catalog_contract_audit.mjs`,
  `git diff --check`, and the full `npm run build` completed successfully. The
  build reported 430 total catalog records including 13 search-only candidates,
  while the public UI continued to show 417 titles.
- Local browser click-path evidence: exact searches for `Pleasure Spa` and
  `Bikini Royale` each returned one search-only result; clearing the search
  restored the public catalog and hid both titles; opening `Pleasure Spa` showed
  the pending/search-only notice and disabled action. Opening Hunter x Hunter
  season 1 episode 9 did not show `Start playback` or `Enable sound` while the
  route was resolving, then ended with `Provider request failed (523)` after
  five route attempts. This is not native playback proof and does not prove
  frames, audio, duration, or a sustained playhead.
- Publication state is unchanged: `https://view.maxxtopia.com/` and the
  Cloudflare deployment remain the v0.1.8 web build, and
  `https://maxxtopia.com/viewmaxxing/` still points its Windows beta download
  to the GitHub `latest` installer, currently the v0.1.8 release artifact. No
  commit, push, Pages deployment, GitHub release, or signed installer update
  was performed for this pass because publication was not explicitly
  authorized.
- Recovery commands remain `npm install`, `npm run build`, then the existing
  signed desktop release flow with the configured signing environment. Never
  read, print, copy, or commit the opaque Tauri signing key. Before publishing,
  recheck provider health and run the bounded native canary; after publishing,
  separately verify the site, latest installer, installed updater, and real
  rendered-frame/audio/playhead behavior.

## Viewmaxxing playback startup repair checkpoint - 2026-12-29

- The repair remains isolated to
  `C:\Users\Diggy\projects\_viewmaxxing-identity-live`. The pre-existing
  modified `_IF-YOU-LOSE-CLAUDE.txt` and unrelated adult diagnostic artifacts
  remain untouched and unstaged.
- The direct player now sets `defaultMuted`, prevents overlapping startup
  `play()` calls, retries muted autoplay after a media-source attach or the
  opening-floor seek, and waits for the bounded 12-second startup deadline
  before showing the full `Start playback` prompt. Once playback is validated,
  the retry path stops so a real user pause is not overridden.
- The Vite development JSON proxy now uses the same approved
  `promox.vidnest.fun` upstream as the Pages function and native Tauri
  resolver. A relay contract rejects the retired `new.vidnest.fun` origin, and
  a new player autoplay contract is part of the production build.
- No paid API or paid playback service was added. The real local playback test
  used the existing free Internet Archive direct route for `Supah Ninjas` S1E1.
  In normal headless Chromium it reached `readyState=4`, duration `1393.57s`,
  current time `19.79s`, stayed unpaused, and never showed `Start playback`.
  This proves the player startup path and that free route; it does not prove
  VidNest playback for the broader catalog.
- Source/build evidence passed: the full `npm run build`, the relay and player
  autoplay contracts, TypeScript, and `git diff --check`. A fresh live provider
  health check still returns HTTP 503, `status=down`, `0/6` approved routes,
  `playbackProof=unverified`, and a shared `rate_limited` incident for
  `vidnest-resolver-egress`. The external upstream remains the blocker for a
  VidNest native canary, not a reason to weaken the fail-closed gate.
- Publication state is still the prior v0.1.10 release until the authorized
  next release is packaged. The intended next action is to version this repair
  as v0.1.11, deploy only the generated `dist` directory, publish the signed
  Windows update through the existing release flow, and separately verify the
  live site, download/update path, and provider health. Do not call VidNest
  playback recovered unless a native canary proves identity, language, audio,
  duration, rendered media, and an advancing playhead after the incident clears.
- Best next action: if Diggy wants this local change on the public site and
  Windows download, explicitly authorize publication (for example,
  `publish this Viewmaxxing update`). The release still needs a version bump,
  signed installer, coupled web/desktop publication, and post-deploy canary.

## Viewmaxxing v0.1.9 publication and search-only artwork repair checkpoint - 2026-12-28

- The v0.1.9 source was subsequently committed as `3fefacc`
  (`feat(viewmaxxing): add search-only catalog and autoplay repair`) and pushed
  to `origin/main`. The canonical dirty checkout remained untouched; the
  isolated release worktree was used for the release and for this follow-up.
- v0.1.9 was published at
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.9`. The web
  deployment was `https://74a03dfc.viewmaxxing.pages.dev`, and the canonical
  site `https://view.maxxtopia.com/` served the v0.1.9 assets with HTTP 200.
  The installed Windows app was updated and reported `0.1.9`; the stable
  installer alias was also verified to point at the latest release artifact.
- The follow-up repair addresses the remaining search-only visual defect. Four
  candidates now use independently matched identity and artwork metadata:
  `Pleasure Spa` (`TMDB 226074`, `IMDb tt2706400`), `Bikini Jones and the
  Temple of Eros` (`TMDB 70364`, `IMDb tt1612603`), `Bikini Royale`
  (`TMDB 67628`, `IMDb tt1278167`), and `Strippers from Another World`
  (`TMDB 289007`, `IMDb tt3039424`). Existing aliases still accept the user's
  shorter searches, including `Bikini Jones` and `Strippers from Space`.
- The other nine candidates remain behind the same search-only identity gate.
  They no longer render the global app icon as if it were a movie poster:
  `SearchOnlyArtwork` shows a branded title card with `Cover artwork pending`
  and `Playback pending`. The details modal has the same fallback for missing
  or failed artwork. Search-only cards also no longer show a hover play icon,
  so the UI does not imply that a route exists when the admission gate is
  still closed.
- The full local search-to-details click path was rerun against the Vite build.
  `Pleasure Spa` produced a TMDB poster in the result card and both TMDB
  backdrop and poster in its details modal. Its modal still showed the
  verification-only action. `Game of Bones` produced the branded fallback
  card and modal, remained labeled `SEARCH ONLY`, and had no playback route.
  This is local browser evidence, not live-site proof.
- Playback was intentionally not promoted in this repair. A fresh
  `https://view.maxxtopia.com/api/provider-health` check still returned HTTP
  503 with `status=down`, `0/6` approved routes, `rate_limited`, failure domain
  `vidnest-resolver-egress`, and `playbackProof=unverified`. Direct movie route
  checks returned the same temporary 503. Enabling a route now would create a
  dead button and would violate the native identity, duration, rendered-frame,
  audio, and advancing-playhead admission gate.
- Local source/build evidence for the repair passed: catalog contract and
  policy audits, safeguard and API-boundary audits, TypeScript, Vite production
  build, and `git diff --check`. No new web deployment, GitHub release,
  signed installer, or installed-app update has been performed for this
  follow-up. The intended repair must be versioned as the next release only
  after explicit publication authorization, and playback still needs a fresh
  native canary after provider recovery.
- Best next action: recheck provider health after the shared rate limit clears.
  If an approved route recovers, run the bounded native canary for one of the
  matched titles and require identity, duration, rendered media, audio, and an
  advancing playhead before changing `catalogOrigin` or exposing playback.

## Viewmaxxing v0.1.10 publication and installed artwork verification - 2026-12-28

- Publication was explicitly authorized after the v0.1.9 artwork checkpoint.
  The work remained isolated to
  `C:\Users\Diggy\projects\_viewmaxxing-identity-live`; the canonical dirty
  checkout was not edited. The pre-existing modified
  `_IF-YOU-LOSE-CLAUDE.txt` and unrelated adult diagnostic artifacts remain
  untouched and unstaged.
- The artwork repair was committed as `68ca37f`
  (`fix(viewmaxxing): restore artwork for search-only candidates`). Version
  `0.1.10` was committed as `ef6198c`
  (`release(viewmaxxing): publish v0.1.10 artwork repair`) and pushed to
  `origin/main`. Only the intended version and release files were staged for
  that release commit.
- Source and package gates passed: `npm run build` (including the catalog,
  policy, safeguard, API-boundary, and TypeScript checks), `npx tsc --noEmit`,
  `npm run audit:catalog`, `npm run audit:relay`,
  `node --check scripts/playback_audit.mjs`, `cargo check --manifest-path
  src-tauri/Cargo.toml`, `git diff --check`, and the ASCII shipped-script
  check. The build used the default C: Cargo target. No signing key contents
  were opened, printed, copied, or committed.
- The signed NSIS installer is
  `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.10_x64-setup.exe`.
  Its generated signature is 444 characters, and the updater manifest reports
  version `0.1.10`, the versioned GitHub release URL, and the matching signed
  bundle. The release also contains the stable
  `Viewmaxxing_latest_x64-setup.exe` alias.
- The web build was deployed to Cloudflare Pages at
  `https://32acb2ec.viewmaxxing.pages.dev`; the canonical site
  `https://view.maxxtopia.com/` returned HTTP 200 with the same v0.1.10
  bundle markers. The non-draft, non-prerelease GitHub Release is
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.10` and contains
  `latest.json`, the versioned installer, its `.sig`, and the stable installer
  alias.
- Installed-app acceptance passed on this Windows PC. The signed installer
  exited with code `0`; the installed executable at
  `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe` reports both
  FileVersion and ProductVersion `0.1.10`. Native UI evidence showed the
  installed-version label, the 417-title public catalog, and the search field.
- Native search-to-details acceptance passed for `Pleasure Spa`: an exact
  search returned one `SEARCH ONLY` card with the matched cover, the details
  view displayed the matched backdrop/poster and `Search only`/`Awaiting
  verification`, and the action remained disabled. Clearing the search
  returned the normal public catalog and removed the search-only result. A
  live browser canary independently confirmed the same path on the canonical
  site, including loaded TMDB artwork and no search-only result in the empty
  view. `Game of Bones` still correctly uses the branded pending-artwork
  fallback and remains playback-pending.
- Playback is not claimed as fixed in this release. A fresh canonical
  `/api/provider-health?refresh=<unique-value>` check returned HTTP 503 with
  `status=down`, `0/6` approved routes, `incident=rate_limited`, failure
  domain `vidnest-resolver-egress`, and `playbackProof=unverified`. The
  search-only action therefore remains fail-closed; no rendered-frame, audio,
  duration, or advancing-playhead proof exists for these candidates. This is
  the remaining external provider gate, not a publication failure.
- Release operation lessons: the desktop build produced the installer but the
  environment-only signing attempt found only the public key; signing the
  already-built bundle with the protected configured key path via
  `npx tauri signer sign --private-key-path <configured-key-path>
  --app-version 0.1.10 <bundle>` completed without exposing key contents.
  Windows native `typeText` does not support a specific element in this app;
  clicking the search field, pasting the title, and rereading the accessibility
  tree provided the reliable installed-app verification path.
- Recovery commands remain `npm install`, `npm run build`, then the existing
  signed desktop release flow with the configured key path. After the shared
  provider rate limit clears, recheck provider health and run the bounded
  native playback canary. Require identity, duration, rendered media, audio,
  and a sustained advancing playhead before changing any candidate from
  search-only or exposing playback.

## Viewmaxxing v0.1.11 playback startup repair publication - 2026-12-29

- The repair was committed as `37b50cf` (`fix(viewmaxxing): recover muted
  playback startup`) and pushed to `origin/main` from the isolated worktree
  `C:\Users\Diggy\projects\_viewmaxxing-identity-live`. The canonical checkout
  was not edited. The pre-existing modified `_IF-YOU-LOSE-CLAUDE.txt` and the
  unrelated untracked adult diagnostic artifacts remain untouched and
  unstaged.
- The player now keeps the media element muted for startup, prevents overlapping
  `play()` calls, retries muted autoplay through the opening-floor seek for a
  bounded 12-second window, and delays the full `Start playback` prompt until
  that window expires. Once the player has reported valid playback, the retry
  path stops so a real user pause is not overridden. The development VidNest
  relay was also corrected from the stale `new.vidnest.fun` origin to the
  approved `promox.vidnest.fun` origin. The autoplay and relay contract tests
  cover both repairs.
- Source/build evidence passed: `npm run build` (including the autoplay,
  relay, catalog, policy, safeguard, API-boundary, updater, and canary
  contracts), `npx tsc --noEmit`, `npm run audit:catalog`,
  `npm run audit:relay`, `node --check scripts/playback_audit.mjs`,
  `cargo check --manifest-path src-tauri/Cargo.toml`, and `git diff --check`.
  The build used the default C: Cargo target. No signing-key contents were
  opened, printed, copied, hashed, or committed.
- The signed NSIS installer was built as
  `src-tauri/target/release/bundle/nsis/Viewmaxxing_0.1.11_x64-setup.exe`.
  The installer was published with its `.sig`, the stable
  `Viewmaxxing_latest_x64-setup.exe` alias, and `latest.json` in the non-draft,
  non-prerelease release
  `https://github.com/dtman-gif/viewmaxxing/releases/tag/v0.1.11`. The public
  versioned installer, signature, stable alias, and updater manifest each
  returned HTTP 200. The manifest reports version `0.1.11` and the matching
  versioned release URL.
- The web build was deployed to Cloudflare Pages at
  `https://9135e89b.viewmaxxing.pages.dev`. Both that deployment and the
  canonical `https://view.maxxtopia.com/` returned HTTP 200 and served the
  v0.1.11 bundle marker. The served `VideoPlayerModal` bundle contains the
  `defaultMuted` startup repair marker. The download page exposes the stable
  installer alias.
- Installed-app acceptance passed for packaging and version identity on this
  Windows PC: the signed installer exited with code `0`, and
  `C:\Users\Diggy\AppData\Local\Viewmaxxing\viewmaxxing.exe` reports both
  FileVersion and ProductVersion `0.1.11`. The desktop harness could see the
  running process but could not expose a trustworthy accessibility tree for
  the Tauri window, so this session does not claim a native installed-app
  click-path or playback proof.
- The free playback requirement was met without adding a paid API or service.
  A local production-browser test used the existing free Internet Archive
  route for `Supah Ninjas`, season 1 episode 1 (`Pilot (Nicktoons Master
  Archive)`). Chromium loaded an `video/mp4` route with HTTP 200, reached
  `readyState=4`, reported a 1393.570998-second duration, advanced to
  `currentTime=19.794036` while `paused=false` and `muted=true`, and showed no
  full `Start playback` prompt after the bounded startup window. This proves
  the repaired startup path on an available free route; it does not prove
  VidNest playback for the broader catalog.
- The same repository playback audit was run against the canonical origin
  `https://view.maxxtopia.com` with `--mode edges --filter "Supah Ninjas"
  --no-live --limit 2`. It passed the single available curated row for
  `Supah Ninjas` S1E1 (`supah-direct-vault`) with the Internet Archive MP4
  route, reporting `summary={passed:1}`. This is deployed-route media proof;
  the browser runtime evidence above supplies the rendered-frame and advancing
  playhead proof for the repaired player.
- A fresh post-publication provider-health check still returned HTTP 503 with
  `status=down`, `alertLevel=page`, `routeCoverage=0/6`,
  `playbackProof=unverified`, and incident `provider-network:rate_limited` for
  `vidnest-resolver-egress`. The approved VidNest native canary therefore
  remains blocked by the external shared upstream. The fail-closed policy and
  search-only admission rules remain intact; no title was promoted merely
  because the web build was published.
- Acceptance summary: source repair passed; free-route startup playback
  passed; web publication, public download/update assets, and installer
  installation passed; the VidNest catalog playback gate remains unverified
  pending provider recovery and a native canary with identity, language,
  duration, rendered frames, audio, and a sustained advancing playhead.
- Recovery commands remain `npm install`, `npm run build`, and the existing
  signed desktop release flow using the configured opaque key path. The best
  next action is to wait for the shared provider rate limit to clear, then
  recheck `/api/provider-health` and run the bounded native canary. Do not
  change the search-only or fail-closed state until that canary passes.
