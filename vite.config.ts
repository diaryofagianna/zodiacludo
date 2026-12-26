import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * Mã nhận diện bản build, hiện ở HUD `?perf=1` và trong snapshot pc-002 để không đo
 * nhầm bản PWA còn cache. CI dùng commit SHA; build tay dùng mốc thời gian.
 */
const buildId =
  (process.env.VITE_BUILD_ID && process.env.VITE_BUILD_ID.trim()) ||
  (process.env.GITHUB_SHA
    ? process.env.GITHUB_SHA.slice(0, 12)
    : `local-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`);

function extractAllowedOrigin(raw: string | undefined, protocols: readonly string[]): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!protocols.includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function buildProductionCsp(env: Record<string, string>): string {
  const connectSources = new Set<string>(["'self'", 'blob:']);
  const apiOrigin = extractAllowedOrigin(env.VITE_API_BASE, ['https:', 'http:']);
  if (apiOrigin) connectSources.add(apiOrigin);
  const wsOrigin = extractAllowedOrigin(env.VITE_WS_BASE, ['wss:', 'ws:']);
  if (wsOrigin) connectSources.add(wsOrigin);

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self'",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    "font-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function buildDevCsp(env: Record<string, string>): string {
  const connectSources = new Set(["'self'", 'blob:', 'ws:', 'wss:']);
  // v1.2 auth/leaderboard/replay are HTTPS fetches, not only WebSocket upgrades.
  // Dev/test builds must allow the exact Worker origins from .env.test.
  for (const key of ['VITE_API_BASE', 'VITE_ONLINE_API_BASE', 'VITE_WS_BASE', 'VITE_ONLINE_WS_BASE']) {
    const origin = extractAllowedOrigin(env[key], ['https:', 'http:', 'wss:', 'ws:']);
    if (origin) connectSources.add(origin);
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self'",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

// Inject strict CSP meta tag into production dist/index.html (GitHub Pages has no custom HTTP headers).
// Applied only on build so Vite's dev React Refresh preamble continues to work cleanly.
// When online mode is enabled with VITE_API_BASE / VITE_WS_BASE, their exact origins are added to connect-src.
function injectProductionCspPlugin(csp: string): Plugin {
  return {
    name: 'inject-production-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: csp,
          },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

// Static build for GitHub Pages: relative base so the app works from any sub-path.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const productionCsp = buildProductionCsp(env);
  const devCsp = buildDevCsp(env);

  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(`v${pkg.version}`),
      __BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      injectProductionCspPlugin(productionCsp),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifestFilename: 'manifest.webmanifest',
      // globPatterns already precaches the manifest icons; including them again creates duplicate entries.
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: 'Zodiac Ludo',
        short_name: 'Zodiac Ludo',
        description: 'A little horse race, a lot of fun — 3D zodiac ludo.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#080E24',
        theme_color: '#321E14',
        icons: [
          {
            src: './icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: './icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: './icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // woff2 only: every browser that runs the service worker supports woff2.
        // .woff (233.7 kB of dead weight in the old precache) stays in dist but is not fetched at install.
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,webp,avif,svg,woff2}'],
        // Lazy 3D chunks are fetched on demand and cached by the runtime route below,
        // so the service worker does not download the whole 3D bundle during install.
        // Only images that no running screen requests stay out of the install-time
        // precache (DIA-186): social preview/OG image, unused public game icons and the
        // <picture> JPEG fallback. `404.html`, `spa-fallback.js` and
        // `apple-touch-icon.png` are precached: offline deep links need the Pages
        // fallback pair and iOS needs its home-screen icon without a network.
        globIgnores: [
          '**/ThreeBoardCanvas-*.js',
          '**/zodiacModels-*.js',
          '**/clayEarthBootScene-*.js',
          'social-preview.jpg',
          'game-icon.jpg',
          'game-icon.webp',
          '**/game_icon-*.jpg',
        ],
        runtimeCaching: [
          {
            // Hashed lazy chunks are immutable per build: cache them the first time the app imports them.
            urlPattern:
              /\/assets\/(?:ThreeBoardCanvas|zodiacModels|clayEarthBootScene)-[^/]+\.js(?:\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'zodiac-lazy-3d-js',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              // Hashed assets are origin-independent; ignore Vary: Origin so module-script
              // requests still hit the cache when the response was stored by a plain fetch.
              matchOptions: { ignoreVary: true },
            },
          },
          {
            // GLB URLs carry ?v=<buildId> (DIA-168), so the pattern must allow a query string.
            urlPattern: /\/assets\/zodiac\/.*\.glb(?:\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'zodiac-glb-cache',
              expiration: {
                maxEntries: 24,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              matchOptions: { ignoreVary: true },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1400,
    // CSP `font-src 'self'` blocks data: fonts. Keep every font as a real precached
    // file so the browser uses woff2 instead of falling back to the non-precached .woff.
    assetsInlineLimit: (filePath) =>
      filePath.endsWith('.woff2') || filePath.endsWith('.woff') ? false : undefined,
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
      headers: {
        'Content-Security-Policy': devCsp,
      },
    },
  };
});
