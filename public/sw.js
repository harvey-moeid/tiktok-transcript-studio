/**
 * Service worker Transcript Studio.
 * - Pra-cache kerangka aplikasi (HTML, CSS, JS, manifest, offline.html).
 * - Navigasi: network-first, offline -> kerangka tersimpan -> offline.html.
 * - Aset statis sama-origin: network-first dengan fallback cache.
 * - TIDAK PERNAH menyentuh /api/* (auth, job, hasil), metode non-GET, Range, atau lintas origin.
 * Naikkan VERSION setiap kali daftar CORE_ASSETS berubah.
 */
const VERSION = 'v1';
const CACHE = `transcript-studio-${VERSION}`;
const NETWORK_TIMEOUT_MS = 6000;
const CORE_ASSETS = ['/', '/offline.html', '/manifest.webmanifest', '/style.css', '/app.js', '/pwa.js'];
const OPTIONAL_ASSETS = ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png'];

async function clean(response) {
  if (!response.redirected) return response;
  const body = await response.blob();
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

async function precache(cache, path) {
  const request = new Request(path, { cache: 'reload' });
  const response = await fetch(request);
  if (!response.ok) throw new Error('Pra-cache gagal: ' + path + ' (' + response.status + ')');
  await cache.put(request.url, await clean(response));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE_ASSETS.map(path => precache(cache, path)));
    await Promise.allSettled(OPTIONAL_ASSETS.map(path => precache(cache, path)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('transcript-studio-') && name !== CACHE).map(name => caches.delete(name)));
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.enable(); } catch { /* abaikan */ }
    }
    await self.clients.claim();
  })());
});

function store(event, request, response) {
  const job = caches.open(CACHE).then(cache => cache.put(request, response)).catch(() => {});
  try { event.waitUntil(job); } catch { /* abaikan */ }
}

async function handleNavigation(event) {
  let response = null;
  try {
    const preloaded = event.preloadResponse ? await event.preloadResponse : undefined;
    response = preloaded || await fetch(event.request);
  } catch {
    response = null;
  }
  const url = new URL(event.request.url);
  if (response && response.status < 500) {
    if (response.ok && response.type === 'basic' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const copy = response.clone();
      event.waitUntil((async () => {
        try { const cache = await caches.open(CACHE); await cache.put('/', await clean(copy)); } catch { /* abaikan */ }
      })());
    }
    return response;
  }
  const cache = await caches.open(CACHE);
  return (await cache.match('/', { ignoreSearch: true }))
    || (await cache.match('/offline.html'))
    || response
    || Response.error();
}

async function networkFirst(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  const network = fetch(request).then(response => {
    if (response.ok && response.status === 200 && response.type === 'basic' && !new URL(request.url).search) {
      store(event, request, response.clone());
    }
    return response;
  });
  if (!cached) return network;
  network.catch(() => {});
  try {
    const response = await Promise.race([
      network,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS))
    ]);
    return response.status >= 500 ? cached : response;
  } catch {
    return cached;
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  if (request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/sw.js') return;
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }
  event.respondWith(networkFirst(event));
});
