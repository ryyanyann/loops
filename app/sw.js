// Offline cache. Bump VERSION whenever any file changes so phones pick up the update.
const VERSION = 'loops-v2';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/ui.js', 'js/router.js', 'js/sessions.js', 'js/guide.js', 'js/counter.js',
  'js/wakelock.js', 'js/pdfview.js', 'js/chart.js', 'js/models.js',
  'js/views/home.js', 'js/views/projects.js', 'js/views/project.js', 'js/views/patterns.js',
  'js/views/stash.js', 'js/views/stats.js', 'js/views/settings.js',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Cache-first (works fully offline); falls back to network for anything not cached.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).catch(() => caches.match('index.html'))));
});
