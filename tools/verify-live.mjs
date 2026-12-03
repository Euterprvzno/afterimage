// 发布后核对线上：清单张数、分类计数、指纹资源都得对上，不然就是 CDN 还没跟上
// 用法：node tools/verify-live.mjs
//       node tools/verify-live.mjs --url https://euterprvzno.github.io/afterimage/ --tries 12 --wait 15
// deploy.sh 会在 push 之后自动跑；--no-verify 可跳过
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const BASE = argOf('--url', 'https://euterprvzno.github.io/afterimage/');
const tries = Math.max(1, parseInt(argOf('--tries', '12'), 10) || 12);
const wait = Math.max(1, parseInt(argOf('--wait', '15'), 10) || 15);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const local = JSON.parse(await fs.readFile(path.join(ROOT, '_site/data/photos.json'), 'utf8'));
const want = {
  photos: local.photos.length,
  hero: local.hero.length,
  notes: local.photos.filter((p) => p.note).length,
  categories: Object.fromEntries(local.categories.map((c) => [c.slug, c.count])),
};

const get = async (url, opts = {}) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal, cache: 'no-store' });
  } finally {
    clearTimeout(t);
  }
};

const mismatch = (why) => ({ ok: false, why });

async function checkOnce() {
  const bust = `?t=${Date.now()}`;
  const htmlRes = await get(BASE + bust);
  if (!htmlRes.ok) return mismatch(`首页 ${htmlRes.status}`);
  const html = await htmlRes.text();

  const assets = [...html.matchAll(/assets\/([\w.-]+\.(?:css|js|svg))(\?v=[0-9a-f]{8})?/g)].map((m) => m[0]);
  for (const a of new Set(assets)) {
    const r = await get(BASE + a);
    if (!r.ok) return mismatch(`${a} ${r.status}`);
  }

  // 清单地址带内容版本号（构建时写进 app.js）；拿不到版本号说明脚本还没跟上
  const jsRes = await get(BASE + (assets.find((a) => /app(-[0-9a-f]{8})?\.js/.test(a)) || 'assets/app.js'));
  if (!jsRes.ok) return mismatch(`app.js ${jsRes.status}`);
  const jsText = await jsRes.text();
  const v = /photos-([0-9a-f]{8})\.json/.exec(jsText)?.[1];
  if (!v) return mismatch('app.js 里没有清单版本号（旧脚本？）');

  const mfRes = await get(`${BASE}data/photos-${v}.json${bust}`);
  if (!mfRes.ok) return mismatch(`清单 ${mfRes.status}`);
  const live = await mfRes.json();
  const liveNotes = live.photos.filter((p) => p.note).length;
  if (liveNotes !== want.notes) return mismatch(`配文 ${liveNotes} 张，本地 ${want.notes} 张`);

  if (live.photos.length !== want.photos) return mismatch(`清单 ${live.photos.length} 张，本地 ${want.photos} 张`);
  if ((live.hero || []).length !== want.hero) return mismatch(`横卷 ${(live.hero || []).length} 张，本地 ${want.hero} 张`);
  for (const [slug, n] of Object.entries(want.categories)) {
    const got = live.categories.find((c) => c.slug === slug)?.count;
    if (got !== n) return mismatch(`${slug} 线上 ${got} 张，本地 ${n} 张`);
  }

  // 抽最大档一张，确认它真能取到（新图换指纹后最容易在这里 404）
  const sample = live.photos[0];
  const big = sample.variants[sample.variants.length - 1];
  const r = await get(BASE + big.src);
  if (!r.ok) return mismatch(`抽检大图 ${big.src} ${r.status}`);

  // 抽 5 张中档图量一下：只报数，不拿它卡发布（网络抖动太大）
  const samples = live.photos.filter((p) => p.variants.some((v) => v.w === 760)).slice(0, 5);
  const timings = [];
  for (const p of samples) {
    const v = p.variants.find((x) => x.w === 760);
    const t0 = Date.now();
    const rr = await get(BASE + v.avif, { cache: 'no-store' });
    if (rr.ok) timings.push(Date.now() - t0);
  }
  timings.sort((a, b) => a - b);
  const med = timings.length ? timings[Math.floor(timings.length / 2)] : 0;
  if (timings.length) console.log(`抽样 ${timings.length} 张 760 档：中位 ${med}ms，最慢 ${timings[timings.length - 1]}ms`);

  return { ok: true, html, count: live.photos.length };
}

for (let i = 1; i <= tries; i++) {
  try {
    const r = await checkOnce();
    if (r.ok) {
      console.log(`线上核对通过：${r.count} 张、${Object.keys(want.categories).length} 类、资源与抽检大图都在。`);
      process.exit(0);
    }
    console.log(`第 ${i}/${tries} 次：${r.why}${i < tries ? `，${wait} 秒后再看` : ''}`);
  } catch (e) {
    console.log(`第 ${i}/${tries} 次：${e.name === 'AbortError' ? '请求超时' : e.message}`);
  }
  if (i < tries) await sleep(wait * 1000);
}

console.error('\n线上和本地对不上。可能是 Pages 还在建，也可以隔两分钟再跑一次 npm run verify。');
process.exit(1);
