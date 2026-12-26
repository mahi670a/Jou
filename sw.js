// JournalMe service worker — full offline shell (app, fonts, icons and libraries)
// Whenever any local asset changes, bump VERSION here and the ?v= query strings in the HTML files.
const VERSION = 'journalme-v16.13';

const FONT_WEIGHTS = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black'];
const VAZIRMATN = FONT_WEIGHTS.map(w => `fonts/webfonts/Vazirmatn-${w}.woff2`);

const CORE = [
  'pro.css?v=16.13', 'pro.js?v=16.12',
  // pages
  './', 'index.html',
  'calculator/', 'calculator/index.html',
  // styles, scripts and manifest
  'style.css?v=16.0', 'ui.css?v=16.0',
  'calculator/calc.css?v=16.0',
  'fonts/fonts.css?v=16.0',
  'vendor/fontawesome/css/all.min.css?v=16.0',
  'fees.js?v=16.0', 'script.js?v=16.10', 'sync.js?v=16.0',
  'manifest.json',
  // third-party libraries, now self-hosted
  'vendor/chart.umd.min.js?v=16.0',
  'vendor/jszip.min.js?v=16.0',
  // fonts
  ...VAZIRMATN,
  'vendor/fontawesome/webfonts/fa-solid-900.woff2',
  'vendor/fontawesome/webfonts/fa-regular-400.woff2',
  'vendor/fontawesome/webfonts/fa-brands-400.woff2',
  // icons
  'apple-touch-icon.png',
  'icons/favicon.svg', 'icons/favicon-96x96.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'calculator/apple-touch-icon.png',
  'calculator/ton/favicon.svg', 'calculator/ton/favicon-96x96.png'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // `reload` bypasses the HTTP cache so a new SW version never precaches stale files.
    await cache.addAll(CORE.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Everything the app needs is same-origin. Other origins are left to the network.
  if (url.origin !== self.location.origin) return;
  // Sync data must never be cached.
  if (url.pathname.includes('/api/')) return;

  // Navigations: cache first, so the app opens instantly even on a weak or filtered connection.
  // New versions arrive when sw.js changes (VERSION bump).
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      if (url.pathname.endsWith('/calculator')) return Response.redirect(url.pathname + '/', 302);
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (err) {
        const shell = await cache.match('index.html');
        if (shell) return shell;
        return new Response('شما آفلاین هستید و نسخه کش‌شده در دسترس نیست.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Static assets: cache-first (all required files are precached); anything else is fetched and cached at runtime.
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req) || await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
