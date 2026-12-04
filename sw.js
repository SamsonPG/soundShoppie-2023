// sw.js (Service Worker): keeps the landing page available offline.
//
// Network first: the landing page always comes from the server when online, and the saved copy is
// only a fallback for offline. (The old version served its saved copy forever, so returning
// visitors kept seeing the catalogue from their first visit.) Renaming the cache deletes old copies.
const landingPageCacheVersion = "v3";

self.addEventListener("install", function (event) {
  self.skipWaiting(); // replace the old cache-forever worker on the next page load
  event.waitUntil(caches.open(landingPageCacheVersion).then((cache) => cache.add("/")));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== landingPageCacheVersion).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", function (event) {
  const url = new URL(event.request.url);
  // Everything else (cart, payments, products, assets) goes to the network as normal.
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname !== "/") return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && !response.redirected) {
          const copy = response.clone();
          caches.open(landingPageCacheVersion).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
