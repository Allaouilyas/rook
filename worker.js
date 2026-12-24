const prefix = "rook:" + self.registration.scope;
const key = prefix + files.join(",");
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(key)
      .then((c) =>
        c.addAll(
          files.map(
            (file) =>
              new Request(new URL(file, self.registration.scope), {
                cache: "no-cache",
              }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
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
