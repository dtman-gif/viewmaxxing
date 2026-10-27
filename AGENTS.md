# Viewmaxxing continuity and agent guardrails

This checkout is the Viewmaxxing web catalog and native playback player at
`https://view.maxxtopia.com/`. The older Twitch viewbot plan in `CLAUDE.md`
is preserved historical material and is not the current product definition.

Before consequential work, read `RESILIENCE.md`, inspect `git status` and recent
history, and preserve unrelated dirty or untracked work. Treat build, typecheck,
audit, deploy, and verified-live playback as separate claims. Do not reset,
clean, broadly stage, publish, or deploy without explicit user approval.

Playback changes must preserve the approved-provider allow-lists, identity and
language checks, native media probe, bounded retries, provider cooldown, and
fail-closed behavior. A title or episode may be added to the visible catalog
only after the catalog contract, strict admission audit through the target
relay, and a native canary are green. Keep failed candidates in a report or
short-lived quarantine; do not invent fallback URLs or silently relabel them.

Future catalog additions must start as browse-only candidates: use
`catalogOrigin: 'pending'` for a new title and `playbackAvailable: false` for
new episodes. `scripts/catalog_admission_baseline.json` records the last
admitted title/episode shape. The catalog audit fails if a new title or
appended episode is made playable before strict route admission and native
playback proof; update the baseline only as part of that evidence-backed
admission step.

Keep shipped PowerShell, batch, and command scripts ASCII-safe. Do not add
co-authorship trailers to commits. Update `RESILIENCE.md` after meaningful
repair work with the current state, verification boundary, unfinished work,
and the next safe action.

## Build, publish, and verify

Run the production build from this checkout with `npm run build`. Before
publishing, also run `node --check scripts/playback_audit.mjs`,
`npm run audit:catalog`, `npm run audit:relay`, and `git diff --check`.

Publish only the generated `dist` directory to the Cloudflare Pages project;
do not deploy the repository root or a working-tree directory containing
continuity files. The established command is:

`npx wrangler pages deploy dist --project-name viewmaxxing --branch main --commit-dirty=true`

After publishing, record the deployment URL and verify the cache-busted
deployment URL, `https://view.maxxtopia.com/`, the served bundle marker, and
`/api/provider-health?refresh=<unique-value>` separately. A successful HTTP
response is not playback proof: finish with a native browser canary that
confirms the expected identity, language, duration, rendered media, and
advancing playhead. Direct Pages publishing does not imply a Git push.
