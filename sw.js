/* ============================================================
   CrediRuta · Service Worker
   - App shell en caché: la app abre al instante, con o sin internet.
   - Páginas (index.html): se muestran desde la caché y, si hay señal,
     se actualizan en segundo plano (stale-while-revalidate) con tiempo
     límite, para que la señal baja nunca deje la pantalla en blanco.
   - Archivos locales (íconos, manifest): Cache-First.
   - Caché versionada: al cambiar APP_VERSION se limpian las anteriores.
   IMPORTANTE: cambia APP_VERSION cada vez que subas cambios a GitHub.
   ============================================================ */

const APP_VERSION = '1.38.0';
const CACHE_PREFIX = 'crediruta-';
const CACHE_NAME = CACHE_PREFIX + 'v' + APP_VERSION;
const NET_TIMEOUT = 4000; // ms máximos esperando la red con señal baja

const SCOPE = self.registration.scope;
const INDEX_URL = new URL('./index.html', SCOPE).href;
const ROOT_URL = new URL('./', SCOPE).href;

/* Obligatorios: sin ellos la app no abre offline. Opcionales: si fallan, se reintentan luego. */
const REQUIRED = ['./index.html'];
const OPTIONAL = [
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

function fetchTimeout(req, ms, opts) {
  return new Promise((resolve, reject) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = setTimeout(() => { if (ctrl) ctrl.abort(); reject(new Error('timeout')); }, ms);
    fetch(req, Object.assign({}, opts || {}, ctrl ? { signal: ctrl.signal } : {}))
      .then(r => { clearTimeout(t); resolve(r); }, e => { clearTimeout(t); reject(e); });
  });
}

/* ---------- Instalación ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    /* index.html es obligatorio: si no se puede descargar completo, la instalación
       falla y se conserva la versión anterior (que sigue funcionando offline). */
    for (const url of REQUIRED) {
      let ok = false;
      for (let intento = 0; intento < 3 && !ok; intento++) {
        try {
          const res = await fetchTimeout(new Request(url, { cache: 'reload' }), 15000);
          if (res && res.ok) {
            await cache.put(new URL(url, SCOPE).href, res.clone());
            await cache.put(ROOT_URL, res);
            ok = true;
          }
        } catch (e) { /* reintenta */ }
      }
      if (!ok) throw new Error('No se pudo guardar ' + url);
    }
    await Promise.all(OPTIONAL.map(async (url) => {
      try {
        const res = await fetchTimeout(new Request(url, { cache: 'reload' }), 15000);
        if (res && res.ok) await cache.put(new URL(url, SCOPE).href, res);
      } catch (e) { /* opcional */ }
    }));
  })());
  /* No se llama skipWaiting(): la app muestra "Actualizar" y el usuario decide. */
});

/* ---------- Activación: limpia cachés antiguas ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map(k => caches.delete(k)));
    if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.disable(); } catch (e) {} }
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

/* ---------- Peticiones ---------- */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  const sameOrigin = url.origin === self.location.origin;

  if (req.mode === 'navigate' || (sameOrigin && (url.href === INDEX_URL || url.href === ROOT_URL || url.pathname.endsWith('/index.html')))) {
    event.respondWith(paginaApp(event));
    return;
  }
  if (sameOrigin) { event.respondWith(cacheFirst(req)); return; }
  /* Otros sitios (p. ej. WhatsApp): no se interceptan; el navegador los maneja. */
});

/* Página: caché al instante + actualización silenciosa si hay red */
async function paginaApp(event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = (await cache.match(INDEX_URL)) || (await cache.match(ROOT_URL));
  const actualizar = (async () => {
    try {
      const res = await fetchTimeout(new Request(INDEX_URL, { cache: 'no-cache' }), cached ? 20000 : NET_TIMEOUT);
      if (res && res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
        await cache.put(INDEX_URL, res.clone());
        await cache.put(ROOT_URL, res.clone());
        return res;
      }
    } catch (e) { /* sin señal: se queda la copia guardada */ }
    return null;
  })();
  if (cached) { event.waitUntil(actualizar); return cached; }
  const fresh = await actualizar;
  return fresh || paginaSinConexion();
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetchTimeout(req, NET_TIMEOUT * 2);
    if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  } catch (e) {
    return new Response('', { status: 503, statusText: 'Sin conexión' });
  }
}

function paginaSinConexion() {
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="theme-color" content="#071936"><title>CrediRuta · Sin conexión</title>
<style>html,body{margin:0;height:100%;overscroll-behavior:none}body{display:flex;align-items:center;justify-content:center;
background:#F3F5F8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#071936;padding:20px;box-sizing:border-box}
.c{background:#fff;border-radius:18px;padding:28px 24px;max-width:320px;text-align:center;box-shadow:0 6px 24px rgba(7,25,54,.08)}
h1{font-size:20px;margin:0 0 8px}p{font-size:15px;color:#5b6577;line-height:1.45;margin:0 0 18px}
button{font-size:16px;border:0;border-radius:12px;padding:12px 20px;background:#071936;color:#fff}</style>
</head><body><div class="c"><h1>Sin conexión</h1>
<p>Abre CrediRuta una vez con internet para dejarla guardada en el teléfono. Después funcionará sin datos ni señal.</p>
<button onclick="location.reload()">Reintentar</button></div></body></html>`;
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
