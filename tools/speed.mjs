// 测速：取线上清单里若干张中档图，量 TTFB 与总耗时
// 用法：node tools/speed.mjs                      默认量线上 GitHub Pages
//       node tools/speed.mjs --host https://xxx   换一个源对比（比如 Cloudflare Pages）
//       node tools/speed.mjs --n 8
const args = process.argv.slice(2);
const argOf = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const BASE = argOf('--host', 'https://euterprvzno.github.io/afterimage/').replace(/\/?$/, '/');
const N = Math.max(1, Math.min(12, parseInt(argOf('--n', '6'), 10) || 6));

const req = async (url) => {
  const t0 = Date.now();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    const firstByte = Date.now() - t0;
    const buf = await r.arrayBuffer();
    return { ok: r.ok, ttfb: firstByte, total: Date.now() - t0, kb: Math.round(buf.byteLength / 1024) };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'timeout' : e.message, ttfb: 0, total: Date.now() - t0, kb: 0 };
  } finally { clearTimeout(t); }
};

const htmlRes = await fetch(BASE, { cache: 'no-store' });
const html = await htmlRes.text();
const mf = /data\/photos-[0-9a-f]{8}\.json/.exec(html)?.[0] || 'data/photos.json';
const manifest = await (await fetch(BASE + mf, { cache: 'no-store' })).json();

const samples = manifest.photos.filter((p) => p.variants?.some((v) => v.w === 760)).slice(0, N);
const rows = [];
for (const p of samples) {
  const v = p.variants.find((x) => x.w === 760);
  const r = await req(BASE + v.avif);
  rows.push({ id: p.id, ...r });
  console.log(`${r.ok ? '✓' : '✗'} ${p.id}  TTFB ${r.ttfb}ms  总计 ${r.total}ms  ${r.kb}KB${r.error ? '  ' + r.error : ''}`);
}

const ok = rows.filter((r) => r.ok);
if (!ok.length) { console.error('一张都没拿到，网络或地址有问题。'); process.exit(1); }
const med = (arr) => arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)];
console.log(`\n${BASE}`);
console.log(`抽样 ${ok.length}/${rows.length} 张 760 档：TTFB 中位 ${med(ok.map((r) => r.ttfb))}ms，总计中位 ${med(ok.map((r) => r.total))}ms，最慢 ${Math.max(...ok.map((r) => r.total))}ms`);
