/* 残影的 Service Worker：第二次打开就不必再跟 GitHub 的 CDN 打交道
   策略照抄常见做法：
   - 带内容指纹的资源（assets/、data/photos-<hash>.json）：cache-first
   - 页面本身（/、index.html）：network-first，3 秒不来就用缓存
   - 其他同源 GET：stale-while-revalidate
*/
const V = 'ca7148b7';
const CACHE = `afterimage-${V}`;
const PRECACHE = [
  "./",
  "./index.html",
  "./assets/favicon-614fa8ad.svg",
  "./assets/style-a4e86b6e.css",
  "./assets/app-7b741b9a.js",
  "./data/photos-9f3e64aa.json"
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('afterimage-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isFingerprinted = (url) => /\/assets\//.test(url.pathname) || /\/data\/photos-[0-9a-f]{8}\.json$/.test(url.pathname);

async function networkFirst(req, ms = 3000) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
    ]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const network = fetch(req).then((res) => {
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  return hit || network;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (isFingerprinted(url)) {
    e.respondWith(cacheFirst(req));
  } else if (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    e.respondWith(networkFirst(req));
  } else {
    e.respondWith(staleWhileRevalidate(req));
  }
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});
