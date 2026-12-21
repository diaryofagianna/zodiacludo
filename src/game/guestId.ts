/**
 * Local guest identity (ac-02 / req-prod-002 / ADR-0032).
 *
 * Generates and persists a UUID v4 in localStorage on first visit.
 * Never sent over the network in bot/local modes, and never treated as seat ownership
 * proof in online mode (that is strictly the server-issued resume token).
 */

export const GUEST_ID_STORAGE_KEY = 'zodiacludo.guestId.v1';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type GuestIdStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function isValidUuidV4(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_REGEX.test(value);
}

/** Generate a cryptographically random RFC 4122 UUID v4 (no Math.random / Date.now). */
export function generateGuestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('WebCrypto API is unavailable to generate a UUID v4 guest id');
  }
  // RFC 4122 section 4.4: version 4 + variant 10xx
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Read an existing valid UUID v4 guest id from storage, or create and persist a new one. */
export function loadOrCreateGuestId(storage?: GuestIdStorage | null): string {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (target) {
    try {
      const existing = target.getItem(GUEST_ID_STORAGE_KEY);
      if (isValidUuidV4(existing)) {
        return existing.toLowerCase();
      }
    } catch {
      // Storage blocked or unavailable — fall through to generating an in-memory id.
    }
  }

  const fresh = generateGuestId();
  if (target) {
    try {
      target.setItem(GUEST_ID_STORAGE_KEY, fresh);
    } catch {
      // Storage full or blocked — keep id in memory for this session.
    }
  }
  return fresh;
}
