// Mikra Mensajes — service worker (para instalarla como app)
// La página SIEMPRE se baja de internet (así nunca queda una versión vieja);
// la copia guardada se usa solo si no hay conexión. ML y la nube (workers.dev) no se tocan.
const CACHE = 'mikra-mensajes-v5';   // z71: navegación con tope de 6 s
const ARCHIVOS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'mm-badge').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 🔔 Avisos (los manda mikra-historial: mensajes sin leer / preguntas sin responder).
// d.n = cuántos hay pendientes → numerito en el ícono de la app (PC y celu, donde se pueda).
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  const tareas = [self.registration.showNotification(d.title || '💬 Mikra Mensajes', {
    body: d.body || '', icon: 'icon-192.png', badge: 'badge-96.png',
    tag: d.tag || 'mensajes', renotify: true, data: { url: d.url || './' },
  })];
  // numerito solo si cambia (borrarlo en Windows hace que Chrome muestre la foto del perfil); se anota para la página
  if (typeof d.n === 'number' && self.navigator && self.navigator.setAppBadge)
    tareas.push(caches.open('mm-badge').then(async c => {
      const r = await c.match('/n'), ant = r ? await r.text() : null;
      if (ant === String(d.n) || (ant === null && !d.n)) return;
      await c.put('/n', new Response(String(d.n)));
      await (d.n ? self.navigator.setAppBadge(d.n) : self.navigator.clearAppBadge());
    }).catch(() => {}));
  event.waitUntil(Promise.all(tareas));
});

// Tocar el aviso → abre la app (o la trae al frente si ya estaba abierta), recarga la lista y, si el aviso es de
// una sola charla, la abre directo
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ tipo: 'aviso-tocado', url }); return w.focus(); }     // url: ?abrir=Cuenta|venta si es UNA charla
    return self.clients.openWindow(url);
  }));
});

// z71: si internet está trabado (el pedido no contesta ni falla) la app quedaba en NEGRO sin fin. Ahora, al abrir la
// app (navegación), si en 6 s no llegó la página se muestra la copia guardada; la de internet se guarda igual cuando llega.
const guardada = (req, url) => caches.match(req).then(r => r || caches.match(url.origin + url.pathname)).then(r => r || caches.match('./index.html'));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const red = fetch(e.request, { cache: 'no-store' }).then(r => {
    // z52: se guarda SIN el ?v=… (antes cada control de versión guardaba otra copia entera de la página, sin fin)
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(url.search ? url.origin + url.pathname : e.request, copia)); }
    return r;
  });
  if (e.request.mode !== 'navigate') { e.respondWith(red.catch(() => guardada(e.request, url))); return; }
  e.respondWith(new Promise(res => {
    let listo = false;
    const dar = r => { if (!listo && r) { listo = true; res(r); } };
    red.then(dar, () => guardada(e.request, url).then(r => dar(r || Response.error())));
    setTimeout(() => guardada(e.request, url).then(dar), 6000);
  }));
});
