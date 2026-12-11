/* ============================================================
   CrediRuta · Service Worker
   Estrategia: Cache-First para archivos locales (app shell),
   caché versionada con limpieza de versiones antiguas y
   fallback offline sin depender de la red.
   IMPORTANTE: cambia APP_VERSION cada vez que subas cambios
   a GitHub Pages para que los teléfonos reciban la nueva versión.
   ============================================================ */

const APP_VERSION = '1.12.1';
const CACHE_PREFIX = 'crediruta-';
const CACHE_NAME = CACHE_PREFIX + 'v' + APP_VERSION;

/* Archivos del app shell (rutas relativas: funciona en /usuario.github.io/repo/) */
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

const INDEX_URL = new URL('./index.html', self.registration.scope).href;

/* ---------- Instalación: precache del app shell ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      /* Se descarga cada archivo por separado: si un ícono falla,
         el resto igual queda guardado y la app sigue funcionando. */
      await Promise.all(
        APP_SHELL.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: 'reload' }));
            if (res && res.ok) await cache.put(url, res);
          } catch (e) { /* sin red: se reintenta en la próxima visita */ }
        })
      );
    })
  );
  /* No se llama skipWaiting() aquí: la app muestra "Actualizar"
     y el usuario decide cuándo aplicar la nueva versión. */
});

/* ---------- Activación: limpia cachés antiguas ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
        .map((k) => caches.delete(k))
    );
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.disable(); } catch (e) {}
    }
    await self.clients.claim();
  })());
});

/* ---------- Mensajes desde la página ---------- */
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: APP_VERSION, cache: CACHE_NAME });
  }
});

/* ---------- Fetch: Cache-First ---------- */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  /* Navegaciones (abrir la app, recargar, deep links con ?hash): siempre index.html desde caché */
  if (req.mode === 'navigate') {
    event.respondWith(handleNavigation(req));
    return;
  }

  /* Archivos locales: Cache-First */
  if (sameOrigin) {
    event.respondWith(cacheFirst(req));
    return;
  }

  /* Recursos externos (p. ej. WhatsApp, fuentes): se intenta red y,
     si existe, la copia guardada. Nunca bloquea la app. */
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).catch(() => offlineResponse()))
  );
});

async function handleNavigation(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached =
    (await cache.match(INDEX_URL)) ||
    (await cache.match('./index.html')) ||
    (await cache.match('./')) ||
    (await cache.match(req, { ignoreSearch: true }));
  if (cached) return cached;

  /* Primera visita sin caché: ir a la red y guardar */
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(INDEX_URL, res.clone());
    return res;
  } catch (e) {
    return offlinePage();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  } catch (e) {
    return offlineResponse();
  }
}

function offlineResponse() {
  return new Response('', { status: 503, statusText: 'Sin conexión' });
}

function offlinePage() {
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#071936"><title>CrediRuta · Sin conexión</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#F3F5F8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#071936}
.c{background:#fff;border-radius:18px;padding:28px 24px;max-width:320px;text-align:center;
box-shadow:0 6px 24px rgba(7,25,54,.08)}h1{font-size:20px;margin:0 0 8px}
p{font-size:15px;color:#5b6577;line-height:1.45;margin:0 0 18px}
button{font-size:16px;border:0;border-radius:12px;padding:12px 20px;background:#071936;color:#fff}</style>
</head><body><div class="c"><h1>Sin conexión</h1>
<p>Abre CrediRuta una vez con internet para dejarla guardada en el teléfono. Después funcionará sin datos.</p>
<button onclick="location.reload()">Reintentar</button></div></body></html>`;
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
