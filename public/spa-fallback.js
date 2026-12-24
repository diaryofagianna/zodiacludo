/**
 * GitHub Pages SPA fallback (risk-004, DIA-171).
 *
 * Pages serves 404.html when a shared deep link (/zodiacludo/room/XXXXXX?room=XXXXXX)
 * misses a static file. Redirect to the app root while preserving the query string
 * (e.g. `?room=XXXXXX`, read by src/components/screens/roomCode.ts) and hash, so
 * invitation links and direct loads work without a custom server.
 */
(function () {
  var base = new URL(document.baseURI).pathname;
  if (!base.endsWith('/')) base = base.slice(0, base.lastIndexOf('/') + 1);
  if (location.pathname === base) return; // already at root — avoid a redirect loop
  location.replace(base + location.search + location.hash);
})();
