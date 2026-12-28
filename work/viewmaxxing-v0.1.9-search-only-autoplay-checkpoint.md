# Viewmaxxing v0.1.9 search-only/autoplay checkpoint

Date: 2026-12-28

## Scope

- Add the requested mature parody title candidates as explicit search-only catalog records.
- Keep those records out of empty/public catalog views and out of featured/live ranking.
- Keep every new candidate `catalogOrigin: 'pending'` with no playback route until metadata, identity, and native playhead proof are independently verified.
- Repair the native player path shown in the attached screenshot so muted autoplay is not converted into a blocking `Start playback` overlay when only audio needs a user gesture.
- Verify the source/build contracts and inspect the live website/download target without publishing this change yet.

## Recovered evidence

- Current isolated worktree: `C:\Users\Diggy\projects\_viewmaxxing-identity-live`.
- Current release source is v0.1.8; the canonical site is live and the latest GitHub Windows installer is the v0.1.8 artifact.
- `https://maxxtopia.com/viewmaxxing/` currently links directly to the GitHub latest Windows installer; the new source change is not live until an explicitly authorized publish.
- The requested parody titles are absent from the current source/live catalog audit.
- Existing relay probes show no safe, verified provider/native route for those titles; inventing IDs or URLs would violate the catalog admission safeguards.
- Screenshot path: muted autoplay advances to about 0:15, saved sound is released automatically, the browser pauses, and the health check shows the large gesture overlay.

## Decisions

- Search-only records are metadata placeholders, not playable catalog admissions. They use a local fallback poster, `year: 0` rendered as `Search only`, a generic status synopsis, no TMDB/provider URL, and `catalogOrigin: 'pending'`.
- Search indexing for search-only records contains only the exact title and deliberate title aliases. Empty queries, genre queries, featured rotation, and live ranking do not expose them.
- The player may autoplay muted; it will not claim that sound is on until a direct user action successfully unlocks audio. If only audio is blocked, playback remains running and a small sound action is shown. The full overlay remains reserved for browsers that cannot autoplay even muted media.

## Next action

Implementation and local verification are complete. `npm run audit:catalog`,
`npx tsc --noEmit`, `node --check scripts/catalog_contract_audit.mjs`,
`git diff --check`, and the full `npm run build` passed. Local browser checks
found `Pleasure Spa` and `Bikini Royale` only by exact search, hid them again
when the search was cleared, and showed the pending/search-only notice. Hunter
x Hunter S01E09 reached the player without the old overlay, then the provider
returned `Provider request failed (523)` after five route attempts; native
frames, audio, duration, and sustained playhead proof remain unavailable.

The public site, site download link, GitHub release, and installed app remain
at the already-published v0.1.8 state. No commit, push, deployment, release,
or signed installer was made for this pass. Do not publish until Diggy gives
explicit authorization. Once authorized, bump the release, run the signed
desktop flow without reading the opaque key, publish the coupled web/desktop
artifacts, and run separate post-deploy site, updater, and native playback
canaries. The exact title candidates still need approved/licensed metadata and
native route/playhead proof before they can become playable.
