-- Zodiac Ludo D1 v1.2 additive migration (docs/33, docs/40, ADR-0032).
-- Short-lived state for OAuth/OIDC authorization code + PKCE, one-time
-- authorization-code exchange, and single-use WebSocket account tickets.
-- Additive-only: never rename or drop columns in-place. No secrets are stored:
-- code_verifier is only valid for the pending handshake, and only hashes of
-- exchange codes / WebSocket tickets are persisted.

CREATE TABLE IF NOT EXISTS auth_pending (
  state         TEXT PRIMARY KEY,
  provider      TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  nonce         TEXT NOT NULL,
  guest_id_hash TEXT,
  redirect_uri  TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_pending_expires ON auth_pending(expires_at);

CREATE TABLE IF NOT EXISTS auth_exchange_codes (
  code_hash     TEXT PRIMARY KEY,     -- sha256 of opaque one-time code
  account_id    TEXT NOT NULL,
  guest_id_hash TEXT,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER
);
CREATE INDEX IF NOT EXISTS idx_auth_exchange_expires ON auth_exchange_codes(expires_at);

CREATE TABLE IF NOT EXISTS auth_ws_tickets (
  ticket_hash   TEXT PRIMARY KEY,     -- sha256 of opaque single-use ticket
  account_id    TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER
);
CREATE INDEX IF NOT EXISTS idx_auth_ws_tickets_expires ON auth_ws_tickets(expires_at);
