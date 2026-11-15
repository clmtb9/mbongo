// Service Worker PWA pour Mbongo (cache des ressources applicatives, données 100 % locales en IndexedDB)
const CACHE_NAME = "mbongo-pwa-v1";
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
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Stratégie Network-First pour les fichiers Python (pour toujours avoir la dernière version en ligne,
// avec repli hors-ligne sur le cache du téléphone/PC).
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

