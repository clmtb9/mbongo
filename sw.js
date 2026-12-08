// Service Worker PWA pour Mbongo (cache des ressources applicatives, données 100 % locales en IndexedDB)
const CACHE_NAME = "mbongo-pwa-v3";
const RUNTIME_CACHE = "mbongo-runtime-v3";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg",
  "./app.py",
  "./config.py",
  "./storage.py",
  "./categorize.py",
  "./cleaning.py",
  "./colors.py",
  "./context.py",
  "./loader.py",
  "./pipeline.py",
  "./queries.py",
  "./recurrence.py",
  "./report.py",
  "./analytics.py",
  "./charts.py",
  "./tabs/__init__.py",
  "./tabs/_ui.py",
  "./tabs/_categories.py",
  "./tabs/overview.py",
  "./tabs/budgets.py",
  "./tabs/subscriptions.py",
  "./tabs/analyses.py",
  "./tabs/settings.py"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = new Set([CACHE_NAME, RUNTIME_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Cache-First pour les CDN/wheels/WASM (Stlite, Pyodide, PyPI) : démarrage rapide sans re-télécharger 40+ Mo.
// Stale-While-Revalidate pour les fichiers locaux de l'app : ouverture instantanée + mise à jour en arrière-plan.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;

  if (!isSameOrigin) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((response) => {
            if (response && (response.status === 200 || response.type === "opaque")) {
              cache.put(event.request, response.clone());
            }
            return response;
          });
        })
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

