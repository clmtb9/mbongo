const CACHE_NAME = "mbongo-pwa-v26";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./favicon.ico",
  "./favicon-16x16.png",
  "./favicon-32x32.png",
  "./icons/icon-dark-48x48.png",
  "./icons/icon-light-48x48.png",
  "./icons/icon-192x192.png",
  "./icons/icon-512x512.png",
  "./icons/maskable-dark-192x192.png",
  "./icons/maskable-dark-512x512.png",
  "./icons/apple-touch-icon.png",
  "./css/laruche.css",
  "./js/app.js",
  "./js/store.js",
  "./js/csv.js",
  "./js/engine.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Stale-While-Revalidate : ouverture instantanée (< 50 ms) + mise à jour silencieuse
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith("http")) return;
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        const networkFetch = fetch(event.request)
          .then((response) => {
            if (response && response.status === 200) {
              cache.put(event.request, response.clone());
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    )
  );
});
