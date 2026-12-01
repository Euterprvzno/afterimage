// 从 iCloud 的「03 整合后」导入母版：长边 2400、剥 EXIF、做成 photos/ 里的结构
// 用法：npm run import                 只处理新的/改过的，顺手清掉 03 里已经删掉的母版
//       npm run import -- --force      全部重做
//       npm run import -- --jobs 8     并行数（默认 4）
//       npm run import -- --no-prune   只进不出，不删母版
//       npm run import -- --from "/path/to/03 整合后"
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'photos');
const DEFAULT_SRC = path.join(
  process.env.HOME,
  'Library/Mobile Documents/com~apple~CloudDocs/The photo i took/03 整合后',
);

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const force = args.includes('--force');
const prune = !args.includes('--no-prune');

// 不上站的清单：data/exclude.txt（一行一个文件名，不带 .jpg）
const EXCLUDE = new Set();
const exFile = path.join(ROOT, 'data/exclude.txt');
if (await fs.stat(exFile).catch(() => null)) {
  for (const line of (await fs.readFile(exFile, 'utf8')).split('\n')) {
    const name = line.split('#')[0].trim();
    if (name) EXCLUDE.add(name.replace(/\s+/g, '-'));
  }
}
const JOBS = Math.max(1, parseInt(argOf('--jobs', '4'), 10) || 4);
const SRC = argOf('--from', DEFAULT_SRC);

// 目录编号 → slug。03 人像与生活整类不上站（人像为主体），08 视频这版先不进。
const CATS = [
  { dir: '01 城市夜景与灯光', slug: 'city' },
  { dir: '02 桥与水岸', slug: 'water' },
  { dir: '04 街拍与雨天', slug: 'street' },
  { dir: '05 自然与天空', slug: 'nature' },
  { dir: '06 建筑与城市几何', slug: 'arch' },
  { dir: '07 静物与细节', slug: 'still' },
];

const LONG_EDGE = 2400;
const report = [];
const expected = new Map(); // slug → Set(<年>/<文件名>)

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

const tasks = [];
for (const cat of CATS) {
  const catDir = path.join(SRC, cat.dir);
  if (!(await fs.stat(catDir).catch(() => null))) {
    console.warn('跳过（不存在）:', cat.dir);
    continue;
  }
  const set = new Set();
  expected.set(cat.slug, set);
  for await (const file of walk(catDir)) {
    if (!/\.(jpe?g|png)$/i.test(file)) continue;
    const year = path.basename(path.dirname(file));
    if (!/^\d{4}$/.test(year)) continue;
    const base = path.basename(file).replace(/\.(jpe?g|png)$/i, '');
    if (EXCLUDE.has(base.replace(/\s+/g, '-'))) {
      report.push({ rel: path.relative(SRC, file), action: 'exclude' });
      continue;
    }
    const relOut = path.join(year, path.basename(file));
    set.add(relOut);
    const dest = path.join(OUT, cat.slug, relOut);
    const srcStat = await fs.stat(file);
    const destStat = await fs.stat(dest).catch(() => null);
    if (destStat && !force && destStat.mtimeMs >= srcStat.mtimeMs) {
      report.push({ rel: path.relative(SRC, file), action: 'skip' });
      continue;
    }
    tasks.push({ file, dest, rel: path.relative(SRC, file) });
  }
}

// 配文：母版旁边同名 .json（{ "title": "...", "note": "..." }）一起搬进 photos/
const sidecars = [];
for (const t of tasks) {
  const json = t.dest.replace(/\.jpe?g$|\.png$/i, '.json');
  const srcJson = t.file.replace(/\.jpe?g$|\.png$/i, '.json');
  if (await fs.stat(srcJson).catch(() => null)) {
    await fs.mkdir(path.dirname(json), { recursive: true });
    await fs.copyFile(srcJson, json);
    sidecars.push(path.relative(ROOT, json));
  }
}

// 母版要的长边 2400；相机是 42MP，一次只解几张大图，默认并行 4 刚好
await pool(tasks, JOBS, async (t) => {
  await fs.mkdir(path.dirname(t.dest), { recursive: true });
  const img = sharp(t.file, { failOn: 'none' }).rotate();
  const meta = await img.metadata();
  const long = Math.max(meta.width, meta.height);
  if (long > LONG_EDGE) {
    img.resize({
      width: meta.width >= meta.height ? LONG_EDGE : undefined,
      height: meta.height > meta.width ? LONG_EDGE : undefined,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }
  await img
    .toColourspace('srgb')
    .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:2:0' })
    .toFile(t.dest);
  report.push({ rel: t.rel, out: path.relative(ROOT, t.dest), w: meta.width, h: meta.height, action: 'write' });
  console.log('✓', t.rel);
});

// 03 里删掉的、或改过名的，母版跟着清掉（不然站上会多出已经不存在的照片）
let removed = 0;
if (prune) {
  for (const [slug, set] of expected) {
    const dir = path.join(OUT, slug);
    if (!(await fs.stat(dir).catch(() => null))) continue;
    for await (const file of walk(dir)) {
      if (!/\.(jpe?g|png)$/i.test(file)) continue;
      const relOut = path.relative(dir, file);
      if (!set.has(relOut)) {
        await fs.rm(file);
        report.push({ rel: path.relative(ROOT, file), action: 'remove' });
        removed++;
        console.log('−', path.join(slug, relOut));
      }
    }
    // 配文跟着母版走：母版没了，同名 .json 也别留在 photos/
    for await (const file of walk(dir)) {
      if (!file.endsWith('.json')) continue;
      const jpg = file.replace(/\.json$/i, '.jpg');
      if (!(await fs.stat(jpg).catch(() => null))) {
        await fs.rm(file);
        console.log('−', path.relative(ROOT, file));
      }
    }
    for (const y of await fs.readdir(dir)) {
      const p = path.join(dir, y);
      if ((await fs.readdir(p)).length === 0) await fs.rmdir(p);
    }
  }
}

await fs.mkdir(path.join(ROOT, 'data'), { recursive: true });
await fs.writeFile(
  path.join(ROOT, 'data/import-report.json'),
  JSON.stringify(report, null, 2) + '\n',
);
const wrote = report.filter((r) => r.action === 'write').length;
const skipped = report.filter((r) => r.action === 'skip').length;
console.log(`\n导入完成：写入 ${wrote}，跳过 ${skipped}，清理 ${removed}，配文 ${sidecars.length}`);
