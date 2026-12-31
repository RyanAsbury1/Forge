// Offline support: app files are cached; food database calls always go to the network.
// Bump VERSION when you deploy changes so phones pick up the new files.
const VERSION = 'forge-v6.5';
const ASSETS = [
  './',
  './css/app.css',
  './fonts/Archivo.woff2',
  './index.html',
  './js/app.js',
  './js/health.js',
  './js/lib.js',
  './js/motivation.js',
  './js/nutrition/ai.js',
  './js/nutrition/algo.js',
  './js/nutrition/builtin.js',
  './js/nutrition/foods.js',
  './js/store.js',
  './js/theme.js',
  './js/training/engine.js',
  './js/training/library.js',
  './js/ui/art.js',
  './js/ui/builder.js',
  './js/ui/charts.js',
  './js/ui/checkin.js',
  './js/ui/components.js',
  './js/ui/dashboard.js',
  './js/ui/exercise.js',
  './js/ui/food.js',
  './js/ui/foodlog.js',
  './js/ui/help.js',
  './js/ui/insights.js',
  './js/ui/more.js',
  './js/ui/motivate.js',
  './js/ui/onboarding.js',
  './js/ui/progress.js',
  './js/ui/quick.js',
  './js/ui/strategy.js',
  './js/ui/today.js',
  './js/ui/train.js',
  './js/ui/workout.js',
  './js/vendor/preact-htm.js',
  './js/vendor/zxing.min.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/icon-mono-512.png',
];

self.addEventListener('install', (e) => {
  // Each file on its own, so one missing file can't stop the new version installing.
  // cache: 'reload' skips the browser's HTTP cache so a new version never installs stale files.
  e.waitUntil(caches.open(VERSION)
    .then((c) => Promise.all(ASSETS.map((u) => fetch(new Request(u, { cache: 'reload' }))
      .then((res) => (res.ok ? c.put(u, res) : null))
      .catch(() => null))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first, so every launch gets the files you uploaded, all from the same version.
// The saved copy is used when offline, or when the network takes longer than 3 seconds.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // Fetch by URL: a navigate-mode Request can't be re-issued with options.
    const network = fetch(e.request.url, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    const slow = new Promise((r) => { setTimeout(r, 3000); });
    try {
      const res = await Promise.race([network, slow]);
      if (res) return res;
    } catch (err) { /* offline */ }
    const cached = await cache.match(e.request, { ignoreSearch: true });
    return cached || network.catch(() => Response.error());
  })());
});
