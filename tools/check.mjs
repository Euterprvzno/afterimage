// 发布前自检：构建产物对不对、缺不缺，别把坏站推上线
// 用法：npm run check（deploy.sh 会先跑它）
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SITE = path.join(ROOT, '_site');
const problems = [];

const exists = async (rel) => {
  try {
    const st = await fs.stat(path.join(SITE, rel));
    return st.isFile() && (st.size > 0 || rel === '.nojekyll');
  } catch {
    return false;
  }
};

let data;
try {
  data = JSON.parse(await fs.readFile(path.join(SITE, 'data/photos.json'), 'utf8'));
} catch (e) {
  console.error('读不到 _site/data/photos.json，先 npm run build。');
  process.exit(1);
}

const { photos, categories, hero } = data;
if (data.schema !== 1) problems.push(`清单 schema 是 ${data.schema}，这个版本只认 1`);
if (!Array.isArray(photos) || !photos.length) problems.push('清单里一张照片都没有');

const ids = new Set();
const catSlugs = new Set(categories.map((c) => c.slug));

for (const p of photos) {
  if (ids.has(p.id)) problems.push(`id 重复：${p.id}`);
  ids.add(p.id);
  if (!catSlugs.has(p.cat)) problems.push(`${p.id} 的类 ${p.cat} 不在类目表里`);
  if (!p.alt || !String(p.alt).trim()) problems.push(`${p.id} 没有 alt 文案`);
  if (!String(p.lqip || '').startsWith('data:image/webp')) problems.push(`${p.id} 的 LQIP 不对`);
  if (!/^#[0-9a-f]{6}$/i.test(p.color || '')) problems.push(`${p.id} 的主色不是 #rrggbb`);
  if (!(p.w > 0 && p.h > 0)) problems.push(`${p.id} 缺尺寸`);
  if (!p.variants?.length) problems.push(`${p.id} 一个尺寸都没生成`);
  for (const v of p.variants || []) {
    if (!(await exists(v.src))) problems.push(`缺文件：${v.src}`);
    if (!v.avif) problems.push(`${p.id} 的 ${v.w}w 没配 avif`);
    else if (!(await exists(v.avif))) problems.push(`缺文件：${v.avif}`);
  }
  if (p.title != null && String(p.title).length > 40) problems.push(`${p.id} 的标题太长（${String(p.title).length} 字）`);
  if (p.note != null && String(p.note).length > 140) problems.push(`${p.id} 的说明太长（${String(p.note).length} 字）`);
  const ar = p.w / p.h;
  if (Math.abs(ar - p.ar) > 0.01) problems.push(`${p.id} 的宽高比对不上（${p.ar} vs ${ar.toFixed(4)}）`);
}

for (const c of categories) {
  const n = photos.filter((p) => p.cat === c.slug).length;
  if (c.count !== n) problems.push(`类 ${c.slug} 标的是 ${c.count} 张，实际 ${n} 张`);
  if (!c.count) problems.push(`类 ${c.slug} 是空的，要么删配置要么补片`);
  if (c.cover && !ids.has(c.cover)) problems.push(`类 ${c.slug} 的封面 ${c.cover} 不存在`);
  if (c.cover && !(await exists(`assets/p/${c.cover}-480.webp`))) problems.push(`类 ${c.slug} 的封面文件缺了`);
  if (c.cover) {
    const cp = photos.find((x) => x.id === c.cover);
    if (cp && (cp.ar < 0.5 || cp.ar > 2)) problems.push(`类 ${c.slug} 的封面比例 ${cp.ar.toFixed(2)} 太偏，换一张`);
  }
}

if (!hero?.length) problems.push('首页横卷没有图');
for (const id of hero || []) if (!ids.has(id)) problems.push(`横卷里的 ${id} 不存在`);
const heroYears = new Set((hero || []).map((id) => photos.find((p) => p.id === id)?.year).filter(Boolean));
const allYears = new Set(photos.map((p) => p.year));
if (allYears.size > 1 && heroYears.size < 2) problems.push('首页横卷全是一年的，应该跨年轮转');

for (const f of ['index.html', '404.html', '.nojekyll', 'assets/style.css', 'assets/app.js', 'assets/og.jpg', 'assets/favicon.svg']) {
  if (!(await exists(f))) problems.push(`产物缺文件：${f}`);
}

// index.html 里引的本地资源都得在
if (await exists('index.html')) {
  const html = await fs.readFile(path.join(SITE, 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"#?]+\.(?:css|js|svg|jpg|webp))(?:\?[^"]*)?"/g)) {
    const rel = m[1].replace(/^\.?\//, '');
    if (rel.startsWith('http')) continue;
    if (!(await exists(rel))) problems.push(`index.html 引的 ${rel} 不存在`);
  }
  if (!(await exists('sw.js'))) problems.push('少了 sw.js（Service Worker）');
  const hv = /data\/photos-([0-9a-f]{8})\.json/.exec(html)?.[1];
  if (!hv) problems.push('index.html 里没有带指纹的清单文件名');
  else {
    const a = await fs.readFile(path.join(SITE, 'data/photos.json'), 'utf8');
    const b = await fs.readFile(path.join(SITE, `data/photos-${hv}.json`), 'utf8').catch(() => null);
    if (b === null) problems.push(`清单版本文件 photos-${hv}.json 不存在`);
    else if (a !== b) problems.push('photos.json 与 photos-<hash>.json 内容不一致');
  }
  if (!/rel="icon"/.test(html)) problems.push('index.html 没有 favicon');
  if (!/property="og:image"/.test(html)) problems.push('index.html 没有 og:image');
}

// ---- 文案：一句为限、白描、别用套话和行话 ----
const NO_GO = ['岁月静好', '治愈', '美好', '惊艳', '绝美', '氛围感', '光影', '故事感', '长曝', '大光圈', '滤镜', '镜头语言'];
const copyProblems = [];
const checkCopy = (label, text, max) => {
  if (!text) return;
  const t = String(text);
  if ([...t].length > max) copyProblems.push(`${label} ${[...t].length} 字，超过 ${max}（一句为限）`);
  if (/[！!]/.test(t)) copyProblems.push(`${label} 有感叹号`);
  for (const w of NO_GO) if (t.includes(w)) copyProblems.push(`${label} 里有"${w}"（套话或行话）`);
  if ((t.match(/——/g) || []).length > 0) copyProblems.push(`${label} 有破折号`);
};
checkCopy('副题', data.site?.sub, 14);
checkCopy('首页引子', data.site?.intro, 30);
for (const c of categories) checkCopy(`「${c.zh}」简介`, c.blurb, 26);
for (const p of photos) {
  if (p.note) checkCopy(`${p.id} 配文`, p.note, 140);
}

if (copyProblems.length) {
  console.error(`\n文案不对，${copyProblems.length} 条：`);
  for (const c of copyProblems) console.error('  · ' + c);
  console.error('\n按 README「文案的写法」改，改完再发。');
  process.exit(1);
}

if (problems.length) {
  console.error(`\n自检没过，${problems.length} 个问题：`);
  for (const p of problems.slice(0, 40)) console.error('  · ' + p);
  if (problems.length > 40) console.error(`  …还有 ${problems.length - 40} 条`);
  process.exit(1);
}

const variants = photos.reduce((n, p) => n + p.variants.length, 0);
const withNote = photos.filter((p) => p.note).length;
console.log(`自检通过：${photos.length} 张、${categories.length} 类、${variants} 个变体、${variants * 2} 个文件、配文 ${withNote} 张、横卷 ${hero.length} 张跨 ${heroYears.size} 年。`);
