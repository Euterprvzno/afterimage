// 构建：photos/ 母版 → _site/（多尺寸 WebP、LQIP、清单、静态页）
// 用法：npm run build
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'photos');
const SITE = path.join(ROOT, '_site');
const WIDTHS = [480, 960, 1600, 2400];
const Q = 82;

const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'data/categories.json'), 'utf8'));

const RE = /^(\d{4}(?:-\d{2}-\d{2})?)_([A-Z]+)_(\d+)(?:_(.+))?$/;
const CODE = { CITY: 'city', WATER: 'water', STREET: 'street', NATURE: 'nature', ARCH: 'arch', STILL: 'still' };
const LENIENT = process.argv.includes('--lenient');

async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

const photos = [];
const byCat = new Map(cfg.categories.map((c) => [c.slug, []]));
const problems = [];   // 命名/目录对不上：攒够了一起报错，别静默跳过
const seenId = new Set();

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

  const img = sharp(file);
  const meta = await img.metadata();
  const ar = +(meta.width / meta.height).toFixed(4);

  // 变体：超过母版宽度的跳过，不放大
  const variants = [];
  for (const w of WIDTHS) {
    if (w > meta.width) continue;
    const outDir = path.join(SITE, 'assets/p');
    const out = path.join(outDir, `${id}-${w}.webp`);
    const outStat = await fs.stat(out).catch(() => null);
    const srcStat = await fs.stat(file);
    if (!outStat || outStat.mtimeMs < srcStat.mtimeMs) {
      await fs.mkdir(outDir, { recursive: true });
      await sharp(file)
        .resize({ width: w, withoutEnlargement: true })
        .webp({ quality: Q, effort: 4 })
        .toFile(out);
    }
    variants.push({ w, src: `assets/p/${id}-${w}.webp` });
  }

  // LQIP：24px 的 webp 内联
  const lqipBuf = await sharp(file).resize({ width: 24 }).webp({ quality: 30 }).toBuffer();
  const lqip = `data:image/webp;base64,${lqipBuf.toString('base64')}`;

  // 主色，给灯箱背景用
  const { dominant } = await sharp(file).resize({ width: 64 }).stats();
  const color = '#' + [dominant.r, dominant.g, dominant.b].map((v) => v.toString(16).padStart(2, '0')).join('');

  // 文件名尾巴多数是相机/序号垃圾（hashi4_1、DSC00619、Rainwalk-01），
  // 只留真正像人话的：中文，或两个以上纯字母的词。
  const raw = orig ? orig.replace(/[-_]+/g, ' ').trim() : '';
  const title = !raw ? '' : (/[\u4e00-\u9fa5]/.test(raw) || /^[A-Za-z]+(?: [A-Za-z]+)+$/.test(raw) ? raw : '');
  const photo = {
    id,
    cat: cat.slug,
    year: +year,
    date,
    seq: +seq,
    code,
    title,
    ar,
    w: meta.width,
    h: meta.height,
    lqip,
    color,
    variants,
    alt: title ? `${title}，${cat.zh}，${date}` : `${cat.zh}，${date}`,
  };
  photos.push(photo);
  byCat.get(cat.slug).push(photo);
  console.log('✓', id);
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

// 排序：年份新→旧，同年按日期、序号
const sortFn = (a, b) => b.date.localeCompare(a.date) || a.seq - b.seq || a.id.localeCompare(b.id);
photos.sort(sortFn);
for (const list of byCat.values()) list.sort(sortFn);

const categories = cfg.categories.map((c) => {
  const list = byCat.get(c.slug);
  const years = [...new Set(list.map((p) => p.year))].sort((a, b) => b - a);
  return { ...c, count: list.length, years, cover: list[0]?.id ?? null };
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
  site: cfg.site,
  generated: new Date().toISOString().slice(0, 10),
  categories,
  photos,
  hero,
};

await fs.mkdir(path.join(SITE, 'data'), { recursive: true });
await fs.writeFile(path.join(SITE, 'data/photos.json'), JSON.stringify(manifest));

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
  const htmlPath = path.join(SITE, 'index.html');
  let html = await fs.readFile(htmlPath, 'utf8');
  for (const f of ['style.css', 'app.js', 'favicon.svg']) {
    const buf = await fs.readFile(path.join(SITE, 'assets', f));
    const v = (await import('node:crypto')).createHash('sha1').update(buf).digest('hex').slice(0, 8);
    html = html.split(`assets/${f}`).join(`assets/${f}?v=${v}`);
  }
  await fs.writeFile(htmlPath, html);
}
await fs.cp(path.join(SITE, 'index.html'), path.join(SITE, '404.html'));
await fs.writeFile(path.join(SITE, '.nojekyll'), '');

console.log(`\n构建完成：${photos.length} 张，${categories.length} 类，清单 ${(JSON.stringify(manifest).length / 1024).toFixed(0)} KB`);
