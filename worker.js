const prefix = "rook:" + self.registration.scope;
const key = prefix + files.join(",");
let pending;
function ensureFiles() {
  return (pending ??= (async () => {
    const cache = await caches.open(key);
    const existing = new Set((await cache.keys()).map((r) => r.url));
    const missing = files
      .map((f) => new URL(f, self.registration.scope).href)
      .filter((url) => !existing.has(url));
    if (missing.length)
      await cache.addAll(
        missing.map((url) => new Request(url, { cache: "no-cache" })),
      );
  })().finally(() => {
    pending = undefined;
  }));
}
self.oninstall = (e) =>
  e.waitUntil(ensureFiles().then(() => self.skipWaiting()));
self.onmessage = (e) => {
  if (e.data === "verify" && e.ports[0])
    e.waitUntil(
      ensureFiles().then(
        () => e.ports[0].postMessage(true),
        () => e.ports[0].postMessage(false),
      ),
    );
};
self.onactivate = (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(prefix) && k !== key)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => clients.claim()),
  );
self.onfetch = (e) => {
  if (!e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(key);
      const r =
        (await cache.match(
          e.request.mode === "navigate" ? "index.html" : e.request,
          { ignoreSearch: true },
        )) || (await fetch(e.request));
      const h = new Headers(r.headers);
      h.set("Cross-Origin-Opener-Policy", "same-origin");
      h.set("Cross-Origin-Embedder-Policy", "require-corp");
      return new Response(r.body, { headers: h, status: r.status });
    })(),
  );
};
