# Viewmaxxing web resilience

This file records the failure boundaries for the PC web player. It is a release
checklist, not a promise that third-party providers will remain available.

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
