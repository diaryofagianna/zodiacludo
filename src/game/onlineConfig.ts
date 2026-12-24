/**
 * Online runtime configuration (v1.1). The online UI is compiled in but stays off
 * unless the deploy explicitly sets `VITE_ONLINE_ENABLED=1` and a Worker base URL.
 * Ngoài Vite (Node test) `import.meta.env` không tồn tại nên mọi giá trị mặc định tắt.
 * This keeps the v1.0 local/bot build byte-identical in behaviour.
 */

export const ONLINE_ENABLED = import.meta.env?.VITE_ONLINE_ENABLED === '1';

/** WebSocket/HTTP base of the deployed Worker, e.g. `https://zodiac-ludo-worker.<account>.workers.dev`. */
export const ONLINE_WS_BASE = String(import.meta.env?.VITE_ONLINE_WS_BASE ?? '').replace(/\/+$/, '');

/** HTTP base used by room-code lookup in OnlineEntryScreen. Empty means same origin. */
export const ONLINE_API_BASE = String(
  import.meta.env?.VITE_ONLINE_API_BASE ?? ONLINE_WS_BASE
).replace(/\/+$/, '');

export const ONLINE_CONFIG_READY = ONLINE_ENABLED && ONLINE_WS_BASE.length > 0;
