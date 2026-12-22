-- Zodiac Ludo D1 v1.2 additive migration (docs/33, docs/40, ADR-0042).
-- Auth session/refresh-token family, guest -> account link, signing-key rotation
-- metadata, and participant token hash on archived matches for replay auth.
-- Additive-only: never rename or drop columns in-place.

CREATE TABLE IF NOT EXISTS auth_sessions (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL,
  family_id       TEXT NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,  -- sha256 of opaque 256-bit refresh token
  created_at      INTEGER NOT NULL,
  expires_at      INTEGER NOT NULL,      -- created_at + 30 days
  rotated_at      INTEGER,               -- set when this token is exchanged for a successor
  revoked_at      INTEGER,               -- set on rotation or family-wide reuse revocation
  replaced_by     TEXT,                  -- id of the successor session
  last_seen_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_family ON auth_sessions(family_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_account ON auth_sessions(account_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS guest_account_links (
  guest_id_hash   TEXT PRIMARY KEY,      -- sha256 of client-local guest id (uuid v4)
  account_id      TEXT NOT NULL,
  linked_at       INTEGER NOT NULL,
  unlinked_at     INTEGER
);
CREATE INDEX IF NOT EXISTS idx_gal_account ON guest_account_links(account_id);

CREATE TABLE IF NOT EXISTS signing_keys (
  kid             TEXT PRIMARY KEY,
  status          TEXT NOT NULL DEFAULT 'active',  -- active | retiring | retired
  public_jwk      TEXT NOT NULL,          -- public half only; private key stays in secrets store
  created_at      INTEGER NOT NULL,
  rotate_at       INTEGER NOT NULL,       -- created_at + 90 days
  retired_at      INTEGER
);
CREATE INDEX IF NOT EXISTS idx_signing_keys_status ON signing_keys(status);

-- Replay authorization (ADR-0042, risk-012, q-009): hash of the seat's resume
-- token, so GET /api/matches/:id/replay can verify "người trong ván" via the
-- Authorization header without ever putting a token in the URL.
ALTER TABLE match_players ADD COLUMN participant_token_hash TEXT;

-- Account deletion (docs/40 §xoá tài khoản): soft-delete timestamp plus the
-- requested time, so personal data is hard-purged within 30 days.
ALTER TABLE accounts ADD COLUMN delete_requested_at INTEGER;
