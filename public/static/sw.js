// School Manager MG — Service Worker (PWA 100% offline)
// =====================================================================
// Objectifs :
//   • L'application doit fonctionner intégralement HORS LIGNE après la
//     première visite : tous les assets locaux et CDN tiers sont pré-cachés.
//   • Les données utilisateurs vivent dans IndexedDB côté client (db.js) —
//     aucune dépendance réseau pour les opérations CRUD.
//   • Cache-First sur tout ce qui est statique, avec mise à jour silencieuse
//     en arrière-plan (Stale-While-Revalidate).
//   • Navigation preload activé pour accélérer le démarrage en ligne.
//
// Stratégies par type de ressource :
//   - Navigation HTML   : Cache First → Network → Fallback "/"
//   - Assets locaux     : Cache First → Network (et mise en cache)
//   - CDN tiers         : Cache First → Network (Stale-While-Revalidate)
//   - API /api/*        : Network Only (avec réponse "offline" gracieuse)
//   - Autres            : Network First → Cache fallback
// =====================================================================

const CACHE_VERSION = 'smg-v5';
const STATIC_CACHE  = CACHE_VERSION + '-static';
const CDN_CACHE     = CACHE_VERSION + '-cdn';
const RUNTIME_CACHE = CACHE_VERSION + '-runtime';

// === Assets locaux indispensables (pré-cachés à l'install) ===
const LOCAL_ASSETS = [
  '/',
  '/static/style.css',
  '/static/manifest.json',
  '/static/icon.svg',
  '/static/img/logo-men.png',
  '/static/img/men-building.jpg',
  // Core JS
  '/static/db.js',
  '/static/i18n.js',
  '/static/utils.js',
  '/static/journal.js',
  '/static/exports.js',
  '/static/ai.js',
  '/static/app.js',
  // Views
  '/static/views/dashboard.js',
  '/static/views/students.js',
  '/static/views/teachers.js',
  '/static/views/classes.js',
  '/static/views/timetable.js',
  '/static/views/attendance.js',
  '/static/views/grades.js',
  '/static/views/cashier.js',
  '/static/views/hr.js',
  '/static/views/documents.js',
  '/static/views/reports.js',
  '/static/views/journal.js',
  '/static/views/settings.js',
];

// === CDN tiers à pré-cacher ===
// Ces URLs doivent correspondre EXACTEMENT à celles utilisées dans index.tsx
const CDN_ASSETS = [
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.5.1/css/all.min.css',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.1/dist/jspdf.plugin.autotable.min.js',
  'https://cdn.jsdelivr.net/npm/dayjs@1.11.10/dayjs.min.js',
  'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
];

// === Helpers ===
function isLocalAsset(url) {
  return url.origin === self.location.origin;
}
function isCDN(url) {
  const host = url.host;
  return host.includes('cdn.jsdelivr.net')
      || host.includes('cdn.tailwindcss.com')
      || host.includes('cdnjs.cloudflare.com')
      || host.includes('fonts.googleapis.com')
      || host.includes('fonts.gstatic.com')
      || host.includes('unpkg.com');
}
function isAPI(url) {
  return url.pathname.startsWith('/api/');
}
function isNavigation(req) {
  return req.mode === 'navigate'
      || (req.method === 'GET' && (req.headers.get('accept') || '').includes('text/html'));
}

// Met en cache de façon tolérante (un échec n'interrompt pas la chaîne)
async function safeCacheAddAll(cache, urls) {
  await Promise.all(urls.map(async (u) => {
    try {
      const req = new Request(u, { credentials: 'same-origin' });
      const resp = await fetch(req, { cache: 'reload' });
      if (resp && (resp.ok || resp.type === 'opaque')) {
        await cache.put(u, resp.clone());
      }
    } catch (e) {
      // Tolérant — l'asset sera tenté plus tard au runtime
      console.warn('[SW] Pré-cache échoué pour:', u);
    }
  }));
}

async function safeCacheCDN(cache, urls) {
  await Promise.all(urls.map(async (u) => {
    try {
      // Tente d'abord en CORS (pour pouvoir lire la réponse),
      // puis fallback en no-cors (opaque) si refusé.
      let resp = null;
      try {
        resp = await fetch(u, { mode: 'cors', credentials: 'omit', cache: 'reload' });
      } catch (e) {
        resp = await fetch(u, { mode: 'no-cors', credentials: 'omit', cache: 'reload' });
      }
      if (resp) await cache.put(u, resp.clone());
    } catch (e) {
      console.warn('[SW] CDN non pré-cachable:', u);
    }
  }));
}

// === INSTALL ===
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const staticCache = await caches.open(STATIC_CACHE);
      await safeCacheAddAll(staticCache, LOCAL_ASSETS);
    } catch (e) {
      console.warn('[SW] install local cache error:', e);
    }
    try {
      const cdnCache = await caches.open(CDN_CACHE);
      await safeCacheCDN(cdnCache, CDN_ASSETS);
    } catch (e) {
      console.warn('[SW] install cdn cache error:', e);
    }
    // Force l'activation immédiate (sans attendre que les onglets ferment)
    self.skipWaiting();
  })());
});

// === ACTIVATE ===
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Active navigation preload pour accélérer les requêtes HTML
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.enable(); } catch(e) {}
    }
    // Nettoie les anciens caches
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k !== STATIC_CACHE && k !== CDN_CACHE && k !== RUNTIME_CACHE)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

// === FETCH ===
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 1) API : Network only, ne pas bloquer en offline (réponse JSON gracieuse)
  if (isAPI(url)) {
    event.respondWith(
      fetch(req).catch(() => new Response(
        JSON.stringify({ ok: false, error: 'OFFLINE', message: 'Hors-ligne — fonctionnalité indisponible.' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ))
    );
    return;
  }

  // 2) Navigation HTML : Cache First → Preload/Network → Fallback "/"
  if (isNavigation(req)) {
    event.respondWith((async () => {
      // a) Cache match (URL exacte)
      let cached = await caches.match(req, { ignoreSearch: false });
      if (!cached) cached = await caches.match('/'); // fallback racine
      // Revalidation silencieuse (n'attend pas la fin)
      const networkUpdate = (async () => {
        try {
          const preload = event.preloadResponse ? await event.preloadResponse : null;
          const resp = preload || await fetch(req);
          if (resp && resp.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put(req, resp.clone()).catch(() => {});
            // Met aussi à jour la racine si on a navigué vers '/'
            if (url.pathname === '/' || url.pathname === '') {
              cache.put('/', resp.clone()).catch(() => {});
            }
          }
          return resp;
        } catch (e) { return null; }
      })();

      if (cached) {
        // Lance la mise à jour en arrière-plan
        event.waitUntil(networkUpdate);
        return cached;
      }
      // Pas de cache → on attend le réseau
      const fresh = await networkUpdate;
      if (fresh) return fresh;
      // Aucun fallback disponible
      return new Response(
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>School Manager MG</title>'
        + '<meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<style>body{font-family:system-ui,sans-serif;padding:40px;text-align:center;color:#1e293b}h1{color:#1e40af}</style></head>'
        + '<body><h1>School Manager MG</h1>'
        + '<p>Ouvrez l\'application au moins une fois en ligne pour préparer le fonctionnement hors-ligne.</p>'
        + '<p><a href="/">Réessayer</a></p></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    })());
    return;
  }

  // 3) Assets locaux statiques : Cache First (+ remplissage à la volée)
  if (isLocalAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(req);
      if (cached) {
        // Stale-while-revalidate : on rafraîchit en arrière-plan
        event.waitUntil((async () => {
          try {
            const resp = await fetch(req);
            if (resp && resp.ok) await cache.put(req, resp.clone());
          } catch(e) {}
        })());
        return cached;
      }
      try {
        const resp = await fetch(req);
        if (resp && resp.ok) cache.put(req, resp.clone()).catch(() => {});
        return resp;
      } catch (e) {
        // Tente sans query string
        const noQuery = await caches.match(url.pathname);
        if (noQuery) return noQuery;
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    })());
    return;
  }

  // 4) CDN tiers : Cache First puis Stale-While-Revalidate
  if (isCDN(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const cached = await cache.match(req);
      if (cached) {
        event.waitUntil((async () => {
          try {
            const resp = await fetch(req, { mode: 'cors', credentials: 'omit' });
            if (resp) await cache.put(req, resp.clone());
          } catch (e) {
            try {
              const resp2 = await fetch(req, { mode: 'no-cors', credentials: 'omit' });
              if (resp2) await cache.put(req, resp2.clone());
            } catch(_) {}
          }
        })());
        return cached;
      }
      try {
        let resp;
        try {
          resp = await fetch(req, { mode: 'cors', credentials: 'omit' });
        } catch (e) {
          resp = await fetch(req, { mode: 'no-cors', credentials: 'omit' });
        }
        if (resp) cache.put(req, resp.clone()).catch(() => {});
        return resp;
      } catch (e) {
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    })());
    return;
  }

  // 5) Autres GET : Network First → Cache fallback
  event.respondWith((async () => {
    try {
      const resp = await fetch(req);
      if (resp && resp.ok && url.origin === self.location.origin) {
        const cache = await caches.open(RUNTIME_CACHE);
        cache.put(req, resp.clone()).catch(() => {});
      }
      return resp;
    } catch (e) {
      const cached = await caches.match(req);
      if (cached) return cached;
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});

// === Message handler (clear / skipWaiting / précache à la demande) ===
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'CLEAR_CACHE') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    })());
  }
  if (data.type === 'WARM_CACHE') {
    // Permet à l'app de demander un re-précache après update
    event.waitUntil((async () => {
      try {
        const staticCache = await caches.open(STATIC_CACHE);
        await safeCacheAddAll(staticCache, LOCAL_ASSETS);
        const cdnCache = await caches.open(CDN_CACHE);
        await safeCacheCDN(cdnCache, CDN_ASSETS);
      } catch(e) {}
    })());
  }
});
