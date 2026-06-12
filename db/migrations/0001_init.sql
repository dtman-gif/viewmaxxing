-- viewmaxxing initial schema
-- All tables vm_* prefixed for maxxerhub merge-friendliness
-- All IDs are TEXT UUIDs (uuid4) so cross-product DB merge has no collisions

CREATE TABLE IF NOT EXISTS vm_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL DEFAULT 'personal',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vm_batches (
  id TEXT PRIMARY KEY,
  method_recipe TEXT NOT NULL,            -- JSON: signup time-of-day, UA cluster, email pattern, naming, follow-curve
  created_at TEXT NOT NULL,
  account_count INTEGER NOT NULL DEFAULT 0,
  lifespan_signal REAL,                   -- aggregate ban-rate so far
  retired_at TEXT
);

CREATE TABLE IF NOT EXISTS vm_accounts (
  id TEXT PRIMARY KEY,
  twitch_login TEXT NOT NULL UNIQUE,
  twitch_password_enc BLOB NOT NULL,      -- AES-256-GCM
  twitch_email TEXT NOT NULL,
  oauth_token_enc BLOB,                   -- nullable until first login
  status TEXT NOT NULL DEFAULT 'cold',    -- cold | warm | active | retired | banned
  batch_id TEXT NOT NULL,
  fingerprint_seed TEXT NOT NULL,          -- deterministic seed for fingerprint generator
  pfp_hash TEXT,                          -- SHA-256 of PFP image (no-collision check)
  pfp_path TEXT,
  favorite_streamers TEXT,                 -- JSON array of streamer logins
  has_phone INTEGER NOT NULL DEFAULT 0,    -- 1 if phone-verified (speaker)
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  last_probed_at TEXT,
  next_probe_at TEXT,                     -- jittered randomized cadence
  total_sessions INTEGER NOT NULL DEFAULT 0,
  age_bucket TEXT,                         -- computed: 0-30, 30-90, 90-180, 180-365, 365+
  FOREIGN KEY(batch_id) REFERENCES vm_batches(id)
);

CREATE INDEX IF NOT EXISTS idx_accounts_status ON vm_accounts(status);
CREATE INDEX IF NOT EXISTS idx_accounts_batch ON vm_accounts(batch_id);
CREATE INDEX IF NOT EXISTS idx_accounts_age ON vm_accounts(age_bucket);
CREATE INDEX IF NOT EXISTS idx_accounts_next_probe ON vm_accounts(next_probe_at);

CREATE TABLE IF NOT EXISTS vm_egress_pools (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                      -- mobile_hotspot | vpn | home | tailscale_friend | paid_resi
  label TEXT NOT NULL,
  current_ip TEXT,
  last_rotated_at TEXT,
  status TEXT NOT NULL DEFAULT 'available',
  notes TEXT
);

CREATE TABLE IF NOT EXISTS vm_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT,
  target_stream TEXT NOT NULL,
  target_stream_hash TEXT NOT NULL,        -- sha256 for forensic redaction
  real_viewer_baseline INTEGER NOT NULL,
  target_multiplier REAL NOT NULL,         -- enforced ≤ 1.3 in V1
  ramp_profile TEXT NOT NULL,              -- JSON: poisson_lambda, jitter_min, jitter_max, etc.
  started_at TEXT,
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | running | completed | aborted
  created_at TEXT NOT NULL,
  FOREIGN KEY(owner_id) REFERENCES vm_users(id)
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON vm_jobs(status);

CREATE TABLE IF NOT EXISTS vm_sessions (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  egress_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT,                         -- planned | ban | sentinel_intervention | error
  behavior_trace TEXT,                     -- JSON, encrypted at rest if sensitive
  FOREIGN KEY(job_id) REFERENCES vm_jobs(id),
  FOREIGN KEY(account_id) REFERENCES vm_accounts(id),
  FOREIGN KEY(egress_id) REFERENCES vm_egress_pools(id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_job ON vm_sessions(job_id);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON vm_sessions(account_id);

CREATE TABLE IF NOT EXISTS vm_traces (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  signal_type TEXT NOT NULL,                -- hls_segment | irc_join | irc_msg | quality_change | ban | shadowban_suspect | ratio_breach | ip_cluster_flag | geo_anomaly
  signal_data BLOB NOT NULL,                -- AES-256-GCM JSON
  ts TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES vm_sessions(id),
  FOREIGN KEY(account_id) REFERENCES vm_accounts(id)
);

CREATE INDEX IF NOT EXISTS idx_traces_session ON vm_traces(session_id);
CREATE INDEX IF NOT EXISTS idx_traces_signal ON vm_traces(signal_type, ts);

CREATE TABLE IF NOT EXISTS vm_retired (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE,
  ban_signature TEXT,                      -- forensic: what fingerprint pattern likely triggered
  batch_id TEXT NOT NULL,
  retired_at TEXT NOT NULL,
  FOREIGN KEY(account_id) REFERENCES vm_accounts(id),
  FOREIGN KEY(batch_id) REFERENCES vm_batches(id)
);

CREATE TABLE IF NOT EXISTS vm_supervisor_state (
  -- single-row table; supervisor's per-install jitter seed for amendment #7
  id INTEGER PRIMARY KEY CHECK (id = 1),
  jitter_seed TEXT NOT NULL,
  initialized_at TEXT NOT NULL
);
