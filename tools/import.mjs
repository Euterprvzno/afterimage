// 从 iCloud 的「03 整合后」导入母版：长边 2400、剥 EXIF、做成 photos/ 里的结构
// 用法：npm run import             （默认读 iCloud 库）
//       npm run import -- --force  （重做已有文件）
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
const force = args.includes('--force');
const srcArg = args.indexOf('--from');
const SRC = srcArg >= 0 ? args[srcArg + 1] : DEFAULT_SRC;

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

async function* walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

for (const cat of CATS) {
  const catDir = path.join(SRC, cat.dir);
  if (!(await fs.stat(catDir).catch(() => null))) {
    console.warn('跳过（不存在）:', cat.dir);
    continue;
  }
  for await (const file of walk(catDir)) {
    if (!/\.(jpe?g|png)$/i.test(file)) continue;
    const rel = path.relative(SRC, file); // 01 城市…/2025/xxx.jpg
    const year = path.basename(path.dirname(file));
    if (!/^\d{4}$/.test(year)) continue;
    const destDir = path.join(OUT, cat.slug, year);
    const dest = path.join(destDir, path.basename(file));
    const srcStat = await fs.stat(file);
    const destStat = await fs.stat(dest).catch(() => null);
    if (destStat && !force && destStat.mtimeMs >= srcStat.mtimeMs) {
      report.push({ rel, action: 'skip' });
      continue;
    }
    await fs.mkdir(destDir, { recursive: true });
    const img = sharp(file, { failOn: 'none' }).rotate();
    const meta = await img.metadata();
    const long = Math.max(meta.width, meta.height);
    if (long > LONG_EDGE) {
      img.resize({ width: meta.width >= meta.height ? LONG_EDGE : undefined, height: meta.height > meta.width ? LONG_EDGE : undefined, fit: 'inside', withoutEnlargement: true });
    }
    await img
      .toColourspace('srgb')
      .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:2:0' })
      .toFile(dest);
    report.push({ rel, out: path.relative(ROOT, dest), w: meta.width, h: meta.height, action: 'write' });
    console.log('✓', path.relative(SRC, file));
  }
}

await fs.mkdir(path.join(ROOT, 'data'), { recursive: true });
await fs.writeFile(
  path.join(ROOT, 'data/import-report.json'),
  JSON.stringify(report, null, 2) + '\n',
);
const wrote = report.filter((r) => r.action === 'write').length;
console.log(`\n导入完成：写入 ${wrote}，跳过 ${report.length - wrote}`);
