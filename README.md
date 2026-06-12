# viewmaxxing

UD Twitch viewbot for personal use — auto-detects when OBS goes live, ramps a fingerprint-diverse pool of lurker viewers + chat-presence accounts.

Part of the [Maxxtopia](https://maxxtopia.com) suite — native gaming utilities for the players who count frame times. Product page: **[maxxtopia.com/viewmaxxing](https://maxxtopia.com/viewmaxxing)** (pre-launch).

**See `CLAUDE.md` for the full plan, decision tree, and amendments.**

---

## Setup (one-time)

### 1. Python deps

```bash
cd C:\Users\Diggy\projects\viewmaxxing
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
playwright install chromium
```

### 2. Frontend deps

```bash
npm install
```

### 3. Email setup (CRITICAL for gardener)

You need a domain you control with **catch-all email forwarding**. Recommended:

- Buy a cheap domain on Namecheap or Porkbun (~$8-12/yr) — this is the only V1 cost; it's so cheap I'm calling it allowable infrastructure
- In your domain DNS, add an MX record + email forwarding catch-all: `*@yourdomain.com -> your.real@gmail.com`
- This way every gardener-generated email lands in your real inbox; you click verify links manually until V2 unlocks automated mailtm

If you really want zero-domain, use `EMAIL_PROVIDER=mailtm` (less reliable) — but the catch-all path is the right move.

### 4. Configure

```bash
cp .env.example .env
# Edit .env — set EMAIL_DOMAIN, OBS_WS_PASSWORD, etc.
```

### 5. Initialize database

```bash
python -m db.connection
# -> applied 0001_init.sql
# -> db ready at .../accounts.db
```

### 6. Set encryption passphrase

The first run prompts you for a DB passphrase. **Memorize it or store on your phone.** It is NEVER written to disk. If you lose it, all encrypted account credentials and traces are unrecoverable (which is the point — see amendment #9 / panic_delete).

For dev/testing, set `VM_DB_KEY_DEV_ONLY` in `.env`. Do NOT use this in production.

---

## Run

### Phase 0: start the calendar clock TODAY

The single most important thing right now is starting the gardener so accounts age while you build the rest:

```bash
python -m gardener.factory
```

The browser will launch visibly. **Manually solve the hCaptcha when it appears.** Verify the email link. The script stores the credential and moves on. Run this nightly until V2.

Schedule via Windows Task Scheduler:
- Action: `python C:\Users\Diggy\projects\viewmaxxing\scripts\gardener_minimal.py`
- Trigger: daily at e.g. 02:00 UTC
- Start in: `C:\Users\Diggy\projects\viewmaxxing`

### Frontend dashboard

```bash
npm run dev
# -> http://localhost:5173
```

### API (FastAPI)

```bash
python -m api.main
# -> http://127.0.0.1:8765
```

### Supervisor (sentinels + slow-react interventions)

```bash
python -m supervisor.main
```

---

## Hard rules (from CLAUDE.md)

1. **$0 V1 budget.** No SMS-PVA, no second SIM, no Tailscale friends, no residential proxies until V2.
2. **Never egress through streaming PC's home WAN** — IP correlation = instant flag.
3. **Multiplier cap 1.3× real baseline.**
4. **Slow-react supervisor only** — no reaction faster than Uniform(4hr, 48hr).
5. **traces.db encrypted at rest** — key never on disk.
6. **Maxxerhub-portable from day 1** — UUIDs, `vm_*` prefix, JWT.
7. **Independent Chromium processes only** — never shared BrowserContexts.

---

## Phases

- [x] Phase 0: gardener_minimal — start the calendar clock
- [ ] Phase 1: DB schema + FastAPI scaffolding + frontend skeleton + OBS WebSocket connect (mostly done — wiring tasks remain)
- [ ] Phase 2: Engine MVP — single test viewer joins a stream end-to-end
- [ ] Phase 3: Gardener full — factory + ager + batches + PFP library + stickiness
- [ ] Phase 4: Supervisor v1 — sentinels + slow-react interventions wired
- [ ] Phase 5: Job orchestration — ramp scheduler + viewer rotation + OBS auto-detect end-to-end
- [ ] Phase 6: Frontend job UX
- [ ] V1.0 ship gate: ≥100 accounts at 60+ days aged, end-to-end test on Diggy's own stream

---

## Common ops

```bash
# Pool status
python -c "from db.connection import get_conn; c=get_conn(); print(c.execute('SELECT status,COUNT(*) FROM vm_accounts GROUP BY status').fetchall())"

# Refresh age buckets
python -c "from pool.dispatcher import update_age_buckets; from db.connection import get_conn; update_age_buckets(get_conn())"

# Panic delete (irreversible — only on C&D / compromise)
python scripts/panic_delete.py --confirm "I MEAN IT"
```

---

## Troubleshooting

**Gardener fails on signup form** — Twitch's DOM changes. Update selectors in `gardener/factory.py`. The hCaptcha pause is intentional in V1.

**Supervisor prompts for passphrase every run** — that's by design (amendment #9). For development, set `VM_DB_KEY_DEV_ONLY` in `.env`.

**OBS auto-detect not firing** — confirm OBS WebSocket is enabled (Tools → WebSocket Server Settings → Enable). Default port 4455.

**No viewers spawning despite job** — check pool/dispatcher logs. Likely cause: not enough WARM accounts. Run gardener more nights.
