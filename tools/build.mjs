// 构建：photos/ 母版 → _site/（多尺寸 WebP、LQIP、清单、静态页）
// 用法：npm run build
//       npm run build -- --jobs 8      并行数（默认 6）
//       npm run build -- --lenient     命名有问题也硬着头皮出站
//
// 只做增量：母版没变的变体不重压，LQIP/主色缓存在 .cache/build-cache.json。
// 从 51 张到 82 张这种小改动，几秒钟就完，不再整库重压。
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'photos');
const SITE = path.join(ROOT, '_site');
const CACHE_FILE = path.join(ROOT, '.cache/build-cache.json');
const WIDTHS = [240, 480, 760, 960, 1600, 2048];
const Q = 82;
const AVIF_Q = 52;   // 同画质下 avif 比 webp 小三四成，老浏览器退回 webp

const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'data/categories.json'), 'utf8'));

const RE = /^(\d{4}(?:-\d{2}-\d{2})?)_([A-Z]+)_(\d+)(?:_(.+))?$/;
const CODE = { CITY: 'city', WATER: 'water', STREET: 'street', NATURE: 'nature', ARCH: 'arch', STILL: 'still' };
const LENIENT = process.argv.includes('--lenient');
const JOB_ARG = process.argv.indexOf('--jobs');
const JOBS = Math.max(1, parseInt(JOB_ARG >= 0 ? process.argv[JOB_ARG + 1] : '6', 10) || 6);

async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  });
  await Promise.all(workers);
}

const photos = [];
const byCat = new Map(cfg.categories.map((c) => [c.slug, []]));
const problems = [];   // 命名/目录对不上：攒够了一起报错，别静默跳过
const seenId = new Set();
const variantTasks = [];   // 缺的/过期的 webp / avif
const metaTasks = [];      // 要重算 LQIP + 主色的

// ---- 1. 扫母版、校验、登记什么要重做 ----
for await (const file of walk(SRC)) {
  if (!/\.(jpe?g|png)$/i.test(file)) continue;
  const rel = path.relative(SRC, file).split(path.sep);
  if (rel.length !== 3) {
    problems.push(`层级不对（要 <类>/<年>/<文件>）：${rel.join('/')}`);
    continue;
  }
  const [catSlug, year, name] = rel;
  if (!/^\d{4}$/.test(year)) {
    problems.push(`年份目录不对：${rel.join('/')}`);
    continue;
  }
  const base = path.basename(name, path.extname(name));
  const m = RE.exec(base);
  if (!m) {
    problems.push(`文件名不合规（要 日期_类别_序号_原名.jpg）：${rel.join('/')}`);
    continue;
  }
  const [, date, code, seq, orig] = m;
  // id 进 URL，不能带空格（"Night road" → "Night-road"）
  const id = base.replace(/\s+/g, '-');
  const cat = cfg.categories.find((c) => c.slug === catSlug);
  if (!cat) {
    problems.push(`照片放进没登记的类：${rel.join('/')}（先去 data/categories.json 加这个 slug）`);
    continue;
  }
  if (date.slice(0, 4) !== year) {
    problems.push(`日期和年份目录对不上（${date} 放在 ${year}/）：${rel.join('/')}`);
    continue;
  }
  if (!CODE[code]) {
    problems.push(`类别码 ${code} 不认识（CITY/WATER/STREET/NATURE/ARCH/STILL）：${rel.join('/')}`);
    continue;
  }
  if (CODE[code] && CODE[code] !== catSlug) {
    problems.push(`类别码和目录不一致（${code} 应该在 ${CODE[code]}/）：${rel.join('/')}`);
    continue;
  }
  if (seenId.has(id)) {
    problems.push(`id 撞车：${id}`);
    continue;
  }
  seenId.add(id);

  const srcStat = await fs.stat(file);
  const meta = await sharp(file).metadata();
  // 配文：同目录同名 .json，{ "title": "...", "note": "..." }
  let sidecar = {};
  try {
    sidecar = JSON.parse(await fs.readFile(path.join(path.dirname(file), `${base}.json`), 'utf8'));
  } catch {}
  const ar = +(meta.width / meta.height).toFixed(4);

  // 变体：超过母版宽度的跳过，不放大。每档同时出 webp 和 avif。
  const variants = [];
  for (const w of WIDTHS) {
    if (w > meta.width) continue;
    variants.push({ w, src: `assets/p/${id}-${w}.webp`, avif: `assets/p/${id}-${w}.avif` });
    for (const kind of ['webp', 'avif']) {
      const out = path.join(SITE, 'assets/p', `${id}-${w}.${kind}`);
      const outStat = await fs.stat(out).catch(() => null);
      if (!outStat || outStat.mtimeMs < srcStat.mtimeMs) variantTasks.push({ file, out, w, kind });
    }
  }

  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const photo = {
    id,
    cat: cat.slug,
    year: +year,
    date,
    seq: +seq,
    code,
    title: clean(sidecar.title, 40),
    ar,
    w: meta.width,
    h: meta.height,
    lqip: '',
    color: '',
    note: clean(sidecar.note, 140),
    variants,
    alt: '',
    // 下面这些只在内存里用，写清单前删掉
    _file: file,
    _orig: orig,
    _mtime: srcStat.mtimeMs,
    _size: srcStat.size,
    _cat: cat,
  };
  photos.push(photo);
  byCat.get(cat.slug).push(photo);
}

// 目录级校验：photos/ 下不能有没登记的类目录
for (const e of await fs.readdir(SRC, { withFileTypes: true })) {
  if (e.isDirectory() && !byCat.has(e.name)) {
    problems.push(`photos/ 下有没登记的类目录：${e.name}/（去 data/categories.json 加 slug，或把目录挪走）`);
  }
}

if (problems.length) {
  console.error(`\n找到 ${problems.length} 个问题：`);
  for (const p of problems) console.error('  · ' + p);
  if (!LENIENT) {
    console.error('\n先改好再构建（要硬撑着出站可以加 --lenient）。');
    process.exit(1);
  }
  console.error('\n（--lenient：带着问题继续构建）\n');
}

// ---- 2. 变体图：只压缺的，并行跑 ----
const started = Date.now();
await fs.mkdir(path.join(SITE, 'assets/p'), { recursive: true });
await pool(variantTasks, JOBS, async (t) => {
  const img = sharp(t.file).resize({ width: t.w, withoutEnlargement: true });
  if (t.kind === 'avif') await img.avif({ quality: AVIF_Q, effort: 3 }).toFile(t.out);
  else await img.webp({ quality: Q, effort: 4 }).toFile(t.out);
});

// ---- 3. LQIP + 主色：母版没变就吃缓存 ----
let cache = {};
try {
  cache = JSON.parse(await fs.readFile(CACHE_FILE, 'utf8'));
} catch {}

const cacheKey = (p) => `${p._mtime}:${p._size}`;
for (const p of photos) {
  const hit = cache[p.id];
  if (hit && hit.k === cacheKey(p)) {
    p.lqip = hit.lqip;
    p.color = hit.color;
  } else {
    metaTasks.push(p);
  }
}

const freshCache = {};
await pool(metaTasks, JOBS, async (p) => {
  const lqipBuf = await sharp(p._file).resize({ width: 24 }).webp({ quality: 30 }).toBuffer();
  p.lqip = `data:image/webp;base64,${lqipBuf.toString('base64')}`;
  const { dominant } = await sharp(p._file).resize({ width: 64 }).stats();
  p.color = '#' + [dominant.r, dominant.g, dominant.b].map((v) => v.toString(16).padStart(2, '0')).join('');
});

for (const p of photos) {
  freshCache[p.id] = { k: cacheKey(p), lqip: p.lqip, color: p.color };
  // 没有配文时，从文件名尾巴猜个标题（hashi4_1、DSC00619、Rainwalk-01 这种就空着）
  if (!p.title) {
    const raw = p._orig ? p._orig.replace(/[-_]+/g, ' ').trim() : '';
    p.title = !raw ? '' : (/[\u4e00-\u9fa5]/.test(raw) || /^[A-Za-z]+(?: [A-Za-z]+)+$/.test(raw) ? raw : '');
  }
  const said = p.title || p.note;
  p.alt = said ? `${said}，${p._cat.zh}，${p.date}` : `${p._cat.zh}，${p.date}`;
}

await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
await fs.writeFile(CACHE_FILE, JSON.stringify(freshCache));

// 变体图孤儿：母版删了/改名了，旧 webp 别留着占地方
{
  const keep = new Set(photos.flatMap((p) => p.variants.flatMap((v) => [path.basename(v.src), path.basename(v.avif)])));
  let removed = 0;
  for (const f of await fs.readdir(path.join(SITE, 'assets/p')).catch(() => [])) {
    if (!keep.has(f)) {
      await fs.rm(path.join(SITE, 'assets/p', f), { force: true });
      removed++;
    }
  }
  if (removed) console.log(`清掉 ${removed} 个用不上的旧变体`);
}

// ---- 4. 清单 ----
const sortFn = (a, b) => b.date.localeCompare(a.date) || a.seq - b.seq || a.id.localeCompare(b.id);
photos.sort(sortFn);
for (const list of byCat.values()) list.sort(sortFn);

// 封面：data/covers.json 里指定哪张就用哪张，没写就退回第一张
const coverCfg = await fs.readFile(path.join(ROOT, 'data/covers.json'), 'utf8')
  .then(JSON.parse).catch(() => ({}));

const categories = cfg.categories.map((c) => {
  const list = byCat.get(c.slug);
  const years = [...new Set(list.map((p) => p.year))].sort((a, b) => b - a);
  const want = coverCfg[c.slug];
  const cover = list.some((p) => p.id === want) ? want : (list[0]?.id ?? null);
  return { ...c, count: list.length, years, cover };
}).filter((c) => c.count > 0);

// hero：每年每类挑一张，年份轮流取，最多 8 张（免得一整排都是同一年的）
const heroYears = [...new Set(photos.map((p) => p.year))].sort((a, b) => b - a);
const perYear = heroYears.map((y) => {
  const seen = new Set();
  return photos.filter((p) => p.year === y && !seen.has(p.cat) && seen.add(p.cat));
});
const hero = [];
for (let i = 0; hero.length < 8; i++) {
  let added = false;
  for (const list of perYear) {
    if (!list[i]) continue;
    hero.push(list[i].id);
    added = true;
    if (hero.length >= 8) break;
  }
  if (!added) break;
}

const manifest = {
  schema: 1,
  site: cfg.site,
  generated: new Date().toISOString().slice(0, 10),
  categories,
  photos: photos.map(({ _file, _orig, _mtime, _size, _cat, ...rest }) => rest),
  hero,
};

await fs.mkdir(path.join(SITE, 'data'), { recursive: true });
const manifestJSON = JSON.stringify(manifest);
const manifestV = (await import('node:crypto')).createHash('sha1').update(manifestJSON).digest('hex').slice(0, 8);
await fs.writeFile(path.join(SITE, 'data/photos.json'), manifestJSON);
await fs.writeFile(path.join(SITE, 'data', `photos-${manifestV}.json`), manifestJSON);
// 旧版本的清单别留着
for (const f of await fs.readdir(path.join(SITE, 'data'))) {
  if (/^photos-[0-9a-f]{8}\.json$/.test(f) && f !== `photos-${manifestV}.json`) {
    await fs.rm(path.join(SITE, 'data', f), { force: true });
  }
}

// 分享卡：拿首页第一张的最大变体裁成 1200×630
{
  const ogPhoto = photos.find((p) => p.id === hero[0]) || photos[0];
  const ogSrcFile = ogPhoto.variants.at(-1).src;
  await sharp(path.join(SITE, ogSrcFile))
    .resize(1200, 630, { fit: 'cover', position: 'centre' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toFile(path.join(SITE, 'assets/og.jpg'));
}

// 静态壳
await fs.cp(path.join(ROOT, 'src/index.html'), path.join(SITE, 'index.html'));
await fs.cp(path.join(ROOT, 'src/assets'), path.join(SITE, 'assets'), { recursive: true });

// 给样式/脚本带内容指纹，改了立刻生效（GitHub Pages 的 CDN 会缓存十分钟）
{
  // 脚本里清单的版本号也换掉，清单一变 URL 就变，绕开 CDN 的缓存
  const jsPath = path.join(SITE, 'assets/app.js');
  await fs.writeFile(jsPath, (await fs.readFile(jsPath, 'utf8')).replaceAll('__MANIFEST_V__', manifestV));

  // GitHub Pages 的 CDN 不看 ?v=，只认路径：所以指纹进文件名，改一次就换一条新地址。
  // 旧的 app.js / style.css 原样留着，万一还有人拿着缓存的 HTML，也不会 404。
  const htmlPath = path.join(SITE, 'index.html');
  let html = await fs.readFile(htmlPath, 'utf8');
  // 清单预载也指向带指纹的那份，别预载一份用不上的
  html = html.replaceAll('data/photos.json', `data/photos-${manifestV}.json`);
  const crypto = await import('node:crypto');
  for (const [f, ext] of [['style.css', 'css'], ['app.js', 'js'], ['favicon.svg', 'svg']]) {
    const buf = await fs.readFile(path.join(SITE, 'assets', f));
    const v = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
    await fs.writeFile(path.join(SITE, 'assets', `${f.replace('.', `-${v}.`)}`), buf);
    html = html.split(`assets/${f}`).join(`assets/${f.replace('.', `-${v}.`)}`);
  }
  await fs.writeFile(htmlPath, html);

  // 指纹文件留最近几版：万一有人还拿着缓存的 HTML，也不至于 404 白屏。
  {
    const groups = {};
    for (const f of await fs.readdir(path.join(SITE, 'assets'))) {
      const m = /^([\w-]+)-([0-9a-f]{8})\.(css|js|svg)$/.exec(f);
      if (!m) continue;
      (groups[`${m[1]}.${m[3]}`] ||= []).push(f);
    }
    for (const list of Object.values(groups)) {
      const extra = list.filter((f) => !html.includes(f)).sort().reverse();
      for (const f of extra.slice(1)) await fs.rm(path.join(SITE, 'assets', f), { force: true });
    }
  }
}
// 生成 Service Worker：版本号用 index.html 的指纹，预缓存同版本的关键文件
{
  const crypto = await import('node:crypto');
  const html = await fs.readFile(path.join(SITE, 'index.html'), 'utf8');
  const buildV = crypto.createHash('sha1').update(html).digest('hex').slice(0, 8);
  const refs = [...html.matchAll(/assets\/([\w.-]+\.(?:css|js|svg))/g)].map((m) => `./assets/${m[1]}`);
  const dataRef = (html.match(/data\/photos-[0-9a-f]{8}\.json/) || [])[0];
  const precache = [...new Set(['./', './index.html', ...refs, ...(dataRef ? [`./${dataRef}`] : [])])];
  const sw = (await fs.readFile(path.join(ROOT, 'src/sw.js'), 'utf8'))
    .replaceAll('__BUILD_V__', buildV)
    .replace('__PRECACHE__', JSON.stringify(precache, null, 2));
  await fs.writeFile(path.join(SITE, 'sw.js'), sw);
}
await fs.cp(path.join(SITE, 'index.html'), path.join(SITE, '404.html'));
await fs.writeFile(path.join(SITE, '.nojekyll'), '');

const secs = ((Date.now() - started) / 1000).toFixed(1);
console.log(`\n构建完成：${photos.length} 张，${categories.length} 类，清单 ${(JSON.stringify(manifest).length / 1024).toFixed(0)} KB`);
const avifCount = variantTasks.filter((t) => t.kind === 'avif').length;
console.log(`新压 ${variantTasks.length - avifCount} 个 webp + ${avifCount} 个 avif，重算 ${metaTasks.length} 张的 LQIP/主色，用了 ${secs}s`);
