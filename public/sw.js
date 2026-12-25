// Offline shell: static assets are cached for good, pages and API reads fall back to the last copy.
const STATIC = 'sf-static-v1', DATA = 'sf-data-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (![STATIC, DATA].includes(k)) await caches.delete(k); await self.clients.claim(); })()));
const trim = async (name, max) => { const c = await caches.open(name), k = await c.keys(); for (const r of k.slice(0, Math.max(0, k.length - max))) await c.delete(r); };
const offlinePage = () => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline</title><body style="font:16px system-ui;padding:15vh 24px;text-align:center"><h1 style="font-size:22px">You are offline</h1><p>This page has not been opened on this device before. Entries you saved are kept and will be sent when you are online.</p><p><a href="/dashboard">Dashboard</a> &nbsp; <a href="/attendance">Check in / out</a> &nbsp; <a href="/tasks">My tasks</a></p>', { status: 503, headers: { 'Content-Type': 'text/html' } });
async function networkFirst(req, key) {
  const c = await caches.open(DATA);
  try {
    const r = await fetch(req);
    // Login redirects and errors must never replace a good copy.
    if (r.ok && !r.redirected) { await c.put(key, r.clone()); trim(DATA, 400); }
    return r;
  } catch (err) {
    const hit = await c.match(key);
    if (hit) { const h = new Headers(hit.headers); h.set('X-From-Cache', '1'); return new Response(hit.body, { status: hit.status, headers: h }); }
    if (req.mode === 'navigate') return offlinePage();
    throw err;
  }
}
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const p = u.pathname;
  if (p.startsWith('/_next/static/') || /^\/(icon|manifest)/.test(p)) { e.respondWith((async () => { const c = await caches.open(STATIC), hit = await c.match(r); if (hit) return hit; const res = await fetch(r); if (res.ok) { c.put(r, res.clone()); trim(STATIC, 300); } return res; })()); return; }
  if (p === '/login' || p === '/setup' || /^\/api\/(backup|setup|cron|auth\/(login|logout))/.test(p) || p.endsWith('/export') || u.searchParams.get('format') === 'csv' || r.headers.has('range')) return;
  if (r.mode === 'navigate') { e.respondWith(networkFirst(r, p + u.search)); return; }
  if (p.startsWith('/api/')) { e.respondWith(networkFirst(r, p + u.search)); return; }
  // Client-side navigation payloads: keep one copy per page.
  if (r.headers.get('RSC') === '1' && !r.headers.has('Next-Router-Prefetch')) { u.searchParams.delete('_rsc'); e.respondWith(networkFirst(r, '/__rsc' + p + u.search)); }
});
