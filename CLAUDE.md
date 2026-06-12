# Viewmaxxing — Plan v1.0 (2026-04-30)

**One-liner:** UD (undetectable) Twitch viewbot for personal use. Auto-detects when OBS goes live, ramps a fingerprint-diverse pool of lurker viewers + chat-presence accounts, holds at a conservative multiplier of your real audience, and rotates accounts naturally over the stream — all while looking like a real audience to Twitch's anti-bot stack and to third-party audit tools (Sully Gnome, FrankerFaceZ user-list).

**Slot:** Maxxer suite #5. Folder: `projects/viewmaxxing/`. Sister folder `projects/watchmaxxer/` (personal APK, code in `vseebox-apk`) is unrelated.

**Patient infra:** V1 is $0. V2 paid-upgrade unlocks when aimmaxxer or another maxxer monetizes. V3 = multi-platform (Kick / YouTube Live / TikTok Live).

---

## Decision tree — locked

| # | Decision | Locked answer |
|---|---|---|
| Q1 | Use case / win condition | Personal-first → polish until "perfect" → optional consumer launch with tiers + ironclad TOS shifting risk to user |
| Q2 | Mechanic | Concurrent-viewer inflation **+** chat-presence as logged-in lurkers (paired, not optional). End-state (e) bundled platform; (b)/(d) add later as modules |
| Q3 | Account supply | In-house lurker factory. Email-only, no phone — phone-verification not needed for *appearing* in chatter list |
| Q4 | Platform priority | Twitch first. PlatformAdapter abstraction comes when V3 fans out |
| Q5 | Viewer architecture | **Independent Chromium processes** per viewer (NOT shared-context — see Amendment #4) |
| Q6 | Egress strategy | Mix free sources (mobile hotspot + cycled free VPN trials) + per-viewer fingerprint diversity is the moat |
| Q7 | Orchestration UX | Local web dashboard (Vite/React/TS/Tailwind) + OBS WebSocket auto-detect + ability to target any stream URL + maxxerhub-portable API |
| Q8 | Account lifecycle | Full automated factory; behavioral aging (passive lurk 1-2hr/day + 2-5 follows); batches of 100 with method-rotation per batch; jittered token probes; PFP library |
| Q9 | Behavior realism | (d) committed; ship-order (b) → (c) → (d) gated by accumulated ban-trace data; viewer rotation/churn first-class behavior |
| Q10 | Sentinels | Predictive + reactive, **slow-jittered + decoy-laden** (see Amendment #7), centralized supervisor, full trace logging from day 1 |
| Q11 | Stack | Vite/React/TS/Tailwind + FastAPI + Python engine + Playwright + SQLite, all `vm_*`-prefixed, UUIDs everywhere, JWT-shaped auth |

---

## Amendments from reverse-brainstorm (the actual moat)

These are NOT optional design suggestions — they are the difference between viewmaxxing being indistinguishable from open-source-viewbot baseline (gets swept) and viewmaxxing being a real product. Apply during initial implementation, not as later improvements.

### #1 — Age-distributed cohorts per egress (calendar-time problem)
The gardener maintains aged inventory at multiple buckets: 0-30d, 30-90d, 90-180d, 180-365d+. Per-egress-IP assignment pulls from MULTIPLE buckets to construct a "household" of mixed-age accounts (real households have accounts spanning years, not all created in March 2026).

**Implication:** start the gardener creating accounts NOW even though the engine isn't ready. Every day of delay = a day of missing inventory. By V1.0 ship, target ≥100 accounts at 60+ days aged.

### #2 — Decouple ramp from `Live` flip
Auto-detect via OBS WebSocket fires the *intent*, not the *immediate action*. Random jitter -2min to +15min on actual ramp start. ~10% of "viewers" pre-arrive 5-30min BEFORE OBS goes live (real fans with notifications enabled do this). Use a pre-populated scheduled-join queue with realistic Poisson arrival across the first 30 min, slow trickle thereafter.

### #4 — Independent Chromium processes (no shared context)
Shared-context Chromium leaks GPU device, audio driver, font cache, canvas hash, AudioContext fingerprint, WebGL renderer string across all "viewers." Per-context randomization is theater if hardware fingerprints are inherited.

**Solution:** spawn N independent Chromium processes, each with own `--user-data-dir`. Higher RAM cost (~150MB/viewer × 30 viewers = ~4-5GB) but the streaming PC has only OBS running, so headroom is fine. Lowers V1 ceiling slightly (~25 concurrent vs 40); acceptable.

Containers / lightweight VMs (LXC, Docker with vGPU passthrough) are V1.5 if process-level isolation proves insufficient.

### #5 — Quarterly signal census
Once a quarter, capture full network traffic + JS API call log from (a) a real Twitch session in vanilla Chromium and (b) a viewmaxxing viewer on the same machine. Diff every JS API call Twitch's player makes. Anything different = a fingerprint we're missing — file as a backlog item.

Schedule: Q3 2026, Q4 2026, Q1 2027, etc. Make the diff a checked-in artifact in `signal_census/<quarter>.md` so V1.x sessions can compare against V1.0 baseline.

### #6 — PFP sourcing with provenance noise
Don't use a clean pre-curated 2000-image library. Sources to mix:
- Public Discord avatar scraping (bulk, varied, real users)
- Public GitHub avatar API
- Abandoned TikTok account avatars
- AI-generated faces processed through low-quality JPEG → micro-crop → micro-rotate (defeats Hive AI / FAL detector)
- ~30% no-PFP / Twitch default-egg (real lurkers are 60% no-PFP — bias slightly above to avoid the no-PFP cluster)

No image-hash collisions across accounts. Library lives at `gardener/pfp_library/` (gitignored).

### #7 — Slow-react, jittered, decoy-laden supervisor
**Critical insight:** reactive sentinels are themselves a fingerprint. Twitch shadow-burns accounts to time your reaction; fast/consistent retire = signal-rich for adversarial fingerprinting.

**Policy (lock before writing supervisor code):**
- Hard-ban detected → wait `Uniform(4hr, 48hr)` random delay before any retire action
- When retiring: only retire `Normal(0.4, 0.15)` fraction of affected batch (not all)
- Add D `Uniform(1, 4)` random decoy retirements from UNRELATED batches
- Continue using "burned" batch at 0.5× throughput for ~7 days before fully retiring
- Each install has unique `supervisor_jitter_seed` so multiple viewmaxxing users have different reaction profiles

The supervisor is the moat *only if* the supervisor itself is invisible to adversarial fingerprinting.

### #9 — Encrypted traces.db + retention policy
`traces.db` is high-risk. Treat as evidence kit:
- AES-256 at rest with key NOT stored on machine (key prompted at supervisor startup; key lives on Diggy's phone)
- Auto-delete traces > 30 days unless flagged for adversarial-learning corpus
- Hash all third-party stream URLs (you boost a friend's stream → URL goes in as `sha256(url)` not plain)
- `panic_delete.py` script — manually-triggered, irreversible, wipes traces.db + accounts.db secrets + cleanup
- Plan the C&D-letter response *before* receiving one

### #10 — Account stickiness via "favorite streamers"
Each warm account is assigned 3-5 "favorite streamers" at warm-time. When one of those goes live, the account preferentially attends. Net effect: consecutive streams have ~30-40% returning accounts — matches real audience-retention metric (Twitch tracks "% of last stream's audience that returns" as a discovery-algorithm input). Pure rotation/churn → 0% return rate → flag.

### #11 (V1 fallback) — Conservative multiplier + chatter-activity guard
V1 cannot afford the speaker sub-pool ($5 SMS-PVA budget deferred to V2). V1 mitigations:
- **Cap multiplier at 1.3x** of measured real-viewer baseline (NOT 1.8x). Lower multiplier = less discovery-surfacing = fewer real-viewer bounces = less ratio-penalty
- Job config requires `real_viewer_baseline` (measured from Twitch Insights) and rejects targets > baseline × 1.3
- Best-effort speakers: scavenge 1-3 phone-verified accounts using Diggy's phone + Google Voice attempts + 1 family number (with consent). Engine uses these for occasional low-key chatter ("LOL", "gg", emote-only) to maintain organic ratio
- **V2 unlocks:** $5 SMS-PVA budget → 10 speakers → multiplier can ramp to 1.5-1.8x

---

## Architecture

### Three long-running daemons + frontend
1. **`gardener`** — account factory + behavioral aging loop. Creates 5-10 fresh accounts/day, ages them via passive lurking + follows, applies batch method-rotation every 100 accounts.
2. **`supervisor`** — runtime sentinel + dispatcher + slow-react intervention engine. One process; owns the warm-pool dispatcher.
3. **`api`** — FastAPI HTTP server for the dashboard (and future maxxerhub proxy).

Plus the **frontend** (Vite/React/TS dashboard) running on whatever port (5173 dev / 4173 preview).

### Engine = composable behavior middlewares
```python
viewer = ViewerSession(account, egress, fingerprint)
  .with(HLSKeepAlive)
  .with(IRCPresence)              # JOINs chat as logged-in lurker
  .with(WatchDurationFromSurvivalCurve)
  .with(RatioGuard)               # chatter:viewer ratio enforcer (both directions)
  .with(QualityTierDistribution)
  .with(BehaviorTraceLogger)      # always on, fuels (d)
  # V1.1+
  .with(PlayerInteractionEvents)
  .with(ChannelHopProbability)
  # V1.2+
  .with(AdversarialFeedback)
```

Each middleware independently disable-able + testable. (d) adversarial loop activates when ban-trace corpus reaches ~1k events.

---

## Stack

- **Frontend:** Vite + React 18 + TypeScript + Tailwind (matches clipmaxxer / suite merge canon)
- **API:** FastAPI (Python) — REST, JWT-shaped auth, ready for maxxerhub proxy
- **Engine:** Python + Playwright Python (independent Chromium processes per viewer; per-process fingerprint randomization)
- **Browser stealth:** `playwright-stealth` (Python port of `puppeteer-extra-plugin-stealth`) + custom fingerprint overlays
- **DB:** SQLite, all tables `vm_*`-prefixed, UUIDs everywhere, encrypted-at-rest for `vm_traces` and `vm_account_secrets`
- **OBS integration:** `obs-websocket-py` on port 4455
- **Telegram (later):** reuse Diggy's existing bot infra (see `reference_telegram_claude_bot` memory)

---

## Database schema (sketch)

All tables `vm_*`-prefixed for namespace-safe maxxerhub merge.

- `vm_users(id UUID PK, email, plan, created_at)` — single-row for V1; lifts cleanly into maxxerhub `users` table
- `vm_accounts(id UUID PK, twitch_login, twitch_password_enc, oauth_token_enc, status, batch_id FK, fingerprint_seed, pfp_hash, age_bucket, favorite_streamers JSON, created_at, last_used_at, total_sessions)`
- `vm_batches(id UUID PK, method_recipe JSON, created_at, lifespan_signal, retired_at)`
- `vm_egress_pools(id UUID PK, kind enum[mobile_hotspot|vpn|home|tailscale_friend|paid_resi], current_ip, last_rotated_at, status)`
- `vm_jobs(id UUID PK, target_stream, real_viewer_baseline, target_multiplier, ramp_profile, started_at, ended_at, status, owner UUID FK)`
- `vm_sessions(id UUID PK, job_id FK, account_id FK, egress_id FK, started_at, ended_at, end_reason, behavior_trace JSON)`
- `vm_traces(id UUID PK, session_id FK, account_id FK, signal_type, signal_data JSON, ts)` — encrypted at rest
- `vm_retired(id UUID PK, account_id FK, ban_signature, batch_id FK, retired_at)` — forensics

Migrations: `db/migrations/0001_init.sql`, `0002_*.sql` ...

---

## Folder layout

```
viewmaxxing/
├── src/                  # Vite + React + TS frontend (dashboard)
├── api/                  # FastAPI app — REST for frontend, maxxerhub-shaped
├── engine/
│   ├── viewer.py
│   ├── behaviors/        # HLSKeepAlive, IRCPresence, WatchDuration, RatioGuard, QualityTier, BehaviorTrace, ...
│   └── fingerprint/      # Per-viewer TLS/DNS/browser fingerprint generation
├── gardener/
│   ├── factory.py        # Twitch signup automation (Playwright + stealth)
│   ├── ager.py           # Passive lurk + follow loop
│   ├── batches.py        # Batch method-rotation
│   ├── pfp_library/      # Real-provenance + processed AI PFPs (gitignored)
│   └── stickiness.py     # Favorite-streamer assignment
├── supervisor/
│   ├── sentinels/        # hard_ban.py, shadowban.py, ratio.py, geo.py, ip_cluster.py, stream_nuke.py
│   ├── dispatcher.py     # Matches viewers → accounts × egresses with age-bucket diversity
│   └── interventions.py  # Slow-react, jittered, decoyed
├── pool/                 # Warm-pool query + selection
├── egress/               # Mobile hotspot / VPN / friend connection management
├── obs/                  # OBS WebSocket auto-detect + jittered ramp scheduler
├── traces/               # Encrypted trace storage + (V1.2) adversarial loop
├── signal_census/        # Quarterly diff artifacts (V1.0 baseline + later)
├── db/
│   └── migrations/
├── fixtures/             # Test data (gitignored)
├── scripts/
│   ├── gardener_minimal.py   # Standalone bootstrap — STARTS THE CLOCK
│   ├── pool_status.py
│   ├── retire_batch.py
│   └── panic_delete.py
├── package.json
├── requirements.txt
├── vite.config.ts
├── tailwind.config.js
├── tsconfig.json
├── .env.example
├── .gitignore
└── CLAUDE.md
```

---

## Phased implementation

- **Phase 0 (today)** — `gardener_minimal.py` bootstrap. Creates 1-5 accounts/day, stores in encrypted SQLite. Calendar-time clock starts. Runs while the rest of viewmaxxing is built.
- **Phase 1** — DB schema + FastAPI scaffolding + frontend skeleton + OBS WebSocket connect.
- **Phase 2** — Engine MVP: independent Chromium processes, HLS keep-alive + IRC presence, basic watch-duration distribution. Single test viewer.
- **Phase 3** — Gardener full version: factory + ager + batches + PFP library + stickiness assignment.
- **Phase 4** — Supervisor v1: sentinels (hard-ban + ratio + IP cluster), slow-react interventions, dispatcher with age-bucket diversity.
- **Phase 5** — Job orchestration: ramp scheduler with Poisson arrivals + jittered start, viewer rotation/churn from survival curve, OBS auto-detect end-to-end.
- **Phase 6** — Frontend job UX: stream selector, baseline measurement helper, multiplier slider (capped 1.3x), pool health view.
- **V1.0 ship gate:** ≥100 accounts at 60+ days aged, end-to-end test on Diggy's own stream lasting full session without any sentinel triggering retirement.

V1.1 (post-data): player interactions, channel hops, micro-interactions.
V1.2 (post-data): adversarial-learning loop activated.
V2 (paid): residential proxies, second-carrier SIM, Tailscale friend exits, $5 speaker sub-pool, multiplier ramp to 1.5-1.8x.
V3: PlatformAdapter for Kick → YouTube Live → TikTok Live.

---

## Open questions / TODOs

- [ ] Confirm Twitch signup automation works in 2026 (hCaptcha + email verify) — first gardener_minimal run will tell us
- [ ] Measure Diggy's real-viewer baseline on 2 streams via Twitch Insights → set initial `real_viewer_baseline` config
- [ ] Locate suitable PFP scraping sources (public Discord, public GitHub avatars) — confirm legality of each
- [ ] Choose AES key delivery: phone-prompted at supervisor startup OR hardware key (YubiKey) — phone is cheaper, YubiKey is V2
- [ ] Confirm OBS WebSocket auto-detect against Diggy's actual OBS install
- [ ] Quarterly signal census schedule — first one happens before V1.0 ships (baseline)

---

## Context pointers

- **Plan inception session:** grill-me + reverse-brainstorm, 2026-04-30
- **Maxxer suite plan:** `memory/project_maxxer_suite_plan.md`
- **Maxxer suite members:** `memory/project_maxxer_suite_members.md`
- **Aimmaxxer (V2 funding source):** `memory/project_aimmaxxer.md`
- **Clipmaxxer stack reference (suite-merge canon):** `projects/clipmaxxing/CLAUDE.md`
- **Telegram bot reuse for later remote control:** `memory/reference_telegram_claude_bot.md`

(`memory/` = `~/.claude/projects/C--Users-Diggy-projects/memory/`.)

---

## Hard rules — do not violate

1. **$0 budget for V1.** Every paid amendment is deferred to V2 (post-aimmaxxer-monetization). No SMS-PVA, no second SIM, no Tailscale friends, no residential proxies.
2. **Never run viewer egress through the streaming PC's home WAN** — IP correlation with broadcaster = instant flag.
3. **Multiplier cap at 1.3× real baseline** — going higher without speakers triggers discovery-bounce penalty.
4. **Slow-react supervisor only** — never react to a ban faster than Uniform(4hr, 48hr).
5. **traces.db encrypted at rest** — key never stored on machine.
6. **Maxxerhub-portable from day 1** — UUIDs, `vm_*` table prefix, JWT-shaped auth, lifted users table.
7. **Independent Chromium processes only** — never shared BrowserContexts (hardware fingerprint inheritance).
