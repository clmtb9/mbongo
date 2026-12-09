const CACHE_NAME = "mbongo-pwa-v47";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./favicon.ico",
  "./favicon-16x16.png",
  "./favicon-32x32.png",
  "./icons/icon-dark-48x48.png",
  "./icons/icon-light-48x48.png",
  "./icons/logo-white-96x96.png",
  "./icons/logo-black-96x96.png",
  "./icons/icon-192x192.png",
  "./icons/icon-512x512.png",
  "./icons/maskable-dark-192x192.png",
  "./icons/maskable-dark-512x512.png",
  "./icons/apple-touch-icon.png",
  "./css/laruche.css",
  "./js/app.js",
  "./js/api.js",
  "./js/store.js",
  "./js/csv.js",
  "./js/engine.js",
  "./js/icons.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => cache.add(url))
        )
      )
    )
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

// Network-First pour HTML, manifest, JS & CSS (évite de rester bloqué sur une ancienne version),
// Stale-While-Revalidate pour les icônes et autres ressources statiques.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith("http")) return;
  const url = new URL(event.request.url);
  const isNetworkFirst =
    event.request.mode === "navigate" ||
    url.pathname.endsWith("/manifest.json") ||
    url.pathname.endsWith("/index.html") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css");

  if (isNetworkFirst) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(event.request, { cache: "no-cache" })
          .then((response) => {
            if (response && response.status === 200) {
              cache.put(event.request, response.clone());
            }
            return response;
          })
          .catch(() =>
            cache.match(event.request, { ignoreSearch: true }).then((cached) =>
              cached || (event.request.mode === "navigate" ? cache.match("./index.html") : undefined)
            )
          )
      )
    );
    return;
  }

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
