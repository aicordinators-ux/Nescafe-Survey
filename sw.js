// بيخلي الموقع يفتح من غير نت بعد أول مرة. النت الأول، والنسخة المحفوظة احتياطي.
const CACHE = 'price-survey-2';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'firebase-config.js',
  'readex-pro-arabic-wght-normal.woff2', 'readex-pro-latin-wght-normal.woff2',
  ...['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/13.5.1/firebase-${n}.js`)];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  const ours = u.origin === location.origin;
  const sdk = u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/');
  if (e.request.method !== 'GET' || !(ours || sdk)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (sdk) { const hit = await cache.match(e.request); if (hit) return hit; }
    try {
      // no-cache: يسأل GitHub كل مرة هل فيه نسخة جديدة، علشان التحديثات توصل على طول
      // صفحة الموقع نفسها ما ينفعش تتبعت بإعدادات زيادة، فبنطلب العنوان من جديد
      const res = await (ours ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request));
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
