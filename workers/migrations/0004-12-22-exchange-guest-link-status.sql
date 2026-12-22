-- Zodiac Ludo D1 v1.2 additive migration (docs/33, docs/40, ADR-0032).
-- Distinguishes "no guest id on this sign-in" (none) from "guest id already
-- linked to another account" (conflict) and "guest id linked" (linked) for the
-- OIDC callback -> /api/auth/token exchange. guest_id_hash keeps storing the
-- hash only when the link actually succeeded.
-- Additive-only: never rename or drop columns in-place.

ALTER TABLE auth_exchange_codes ADD COLUMN guest_link_status TEXT;
