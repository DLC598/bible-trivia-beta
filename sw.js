/* Bible Trivia offline support.
   - Page, scripts and styles: network first, so a deploy is picked up on the next online visit;
     the saved copy is used only when the network fails.
   - Images and fonts: saved copy first (their file names change when the picture changes).
   - Supabase requests are never touched here; questions are saved by app.js.
   Change VERSION on any deploy that replaces an image or font under the same name. */
const VERSION = 'bt-shell-20270102-1';
// Same addresses index.html uses, so the install is served from the browser's own cache (no second download).
// Keep the ?v= values in step with index.html; a mismatch only costs one extra small download.
const SHELL = [
  './', 'style.css?v=20261229-1', 'learning.css?v=20261229-1', 'class-night.css?v=20270102-1',
  'core.js?v=20261229-1', 'books.js?v=20261229-1', 'class-night.js?v=20270102-1', 'app.js?v=20261229-1', 'class-night-ui.js?v=20270102-1',
  'assets/fonts/cinzel-latin.woff2', 'assets/fonts/eb-garamond-latin.woff2',
  ...['doctrine', 'geography', 'gospels', 'history', 'people', 'writings'].map(s => `assets/shields/${s}-216.webp`)
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache =>
    // One missing file must not stop the install, so add them one at a time.
    Promise.all(SHELL.map(url => cache.add(url).catch(() => null)))
  ).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('bt-shell-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function isCode(request) {
  return request.mode === 'navigate' || ['document', 'script', 'style', 'manifest', ''].includes(request.destination);
}

async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const saved = await cache.match(request) || await cache.match(request, { ignoreSearch: true })
      || (request.mode === 'navigate' ? await cache.match('./') : undefined);
    if (saved) return saved;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase and anything else: browser default
  if (/admin/i.test(url.pathname)) return; // the Studio (admin.html, admin-*.js) is left alone
  event.respondWith(isCode(request) ? networkFirst(request) : cacheFirst(request));
});
