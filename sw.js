/* 残影的 Service Worker：第二次打开就不必再跟 GitHub 的 CDN 打交道
   策略照抄常见做法：
   - 带内容指纹的资源（assets/、data/photos-<hash>.json）：cache-first
   - 页面本身（/、index.html）：network-first，3 秒不来就用缓存
   - 其他同源 GET：stale-while-revalidate
*/
const V = '96f3b1eb';
// 两套缓存：外壳随版本换（html/css/js/清单），图片按内容指纹长期留着。
// 之前的写法是同一个缓存名，每次发布都把图片一起清了，所以"改一次、慢一次"。
const CACHE = `afterimage-shell-${V}`;
const IMG_CACHE = 'afterimage-img-v1';
const PRECACHE = [
  "./",
  "./index.html",
  "./assets/favicon-614fa8ad.svg",
  "./assets/style-a4e86b6e.css",
  "./assets/app-e565cd6f.js",
  "./data/photos-127ae5a6.json"
];
const IMG_RE = /\/assets\/p\/[^/]+\.(?:avif|webp)$/;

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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('afterimage-shell-') && k !== CACHE).map((k) => caches.delete(k))))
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

async function cacheFirst(req, name) {
  const cache = await caches.open(name || CACHE);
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

  if (IMG_RE.test(url.pathname)) {
    // 图片：内容指纹当键，永久缓存；换图会换文件名，所以不会串版本
    e.respondWith(cacheFirst(req, IMG_CACHE));
  } else if (isFingerprinted(url)) {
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
