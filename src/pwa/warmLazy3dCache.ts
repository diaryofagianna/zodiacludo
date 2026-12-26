/**
 * DIA-186: the lazy 3D chunks (`ThreeBoardCanvas`, `zodiacModels`, `clayEarthBootScene`)
 * stay out of the install-time precache and are cached by the service worker's runtime
 * route instead. On a first visit they are fetched before the new service worker controls
 * the page, so the runtime route misses them. Re-fetching the already-loaded chunk URLs
 * once the service worker is in control lets CacheFirst return cached chunks for free and
 * store the ones that were fetched before it took over, so the app still works offline
 * right after the first load.
 */
const LAZY_3D_ASSET_RE =
  /\/assets\/(?:ThreeBoardCanvas|zodiacModels|clayEarthBootScene)-[^/]+\.js(?:\?.*)?$/i;

async function waitForController(): Promise<boolean> {
  if (!('serviceWorker' in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return true;
    return await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 3000);
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => {
          window.clearTimeout(timer);
          resolve(true);
        },
        { once: true }
      );
    });
  } catch {
    return false;
  }
}

export function warmLazy3dRuntimeCache(): void {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PerformanceObserver' in window)
  ) {
    return;
  }

  const seen = new Set<string>();
  let controlled: Promise<boolean> | null = null;
  const warm = (url: string) => {
    if (seen.has(url)) return;
    seen.add(url);
    controlled ??= waitForController();
    void controlled.then((ok) => {
      if (!ok) {
        seen.delete(url);
        return;
      }
      // The SW runtime route is CacheFirst: a hit costs no network, a miss is fetched and stored.
      void fetch(url, { credentials: 'same-origin' }).catch(() => {});
    });
  };
  const scan = (entries: PerformanceEntryList) => {
    for (const entry of entries) {
      if (entry.entryType === 'resource' && LAZY_3D_ASSET_RE.test(entry.name)) {
        warm(entry.name);
      }
    }
  };

  scan(performance.getEntriesByType('resource'));
  const observer = new PerformanceObserver((list) => scan(list.getEntries()));
  observer.observe({ type: 'resource' });
}
