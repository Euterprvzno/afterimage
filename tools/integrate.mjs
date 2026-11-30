// 归档：按计划表把「02 已处理-未整合」里挑中的稿子复制进「03 整合后」，续号、记账
// 用法：node tools/integrate.mjs plan.json          预演（只打印，不动文件）
//       node tools/integrate.mjs plan.json --run    真复制
//       node tools/integrate.mjs plan.json --run --day 2026-11-29
//
// plan.json 长这样：
// [
//   { "src": "FIX_04_DSC00625.jpg", "cat": "nature", "subject": "DSC00625" },
//   { "src": "FIX_71_walk-01.jpg",  "cat": "street", "subject": "walk-01" }
// ]
// cat 用 slug（city/water/street/nature/arch/still），subject 就是文件名最后那段原名。
// 日期取文件名的日期段；序号接着 03 里同一天同一类往下排。02 里的过程稿不动。
import fs from 'node:fs/promises';
import path from 'node:path';

const LIB = path.join(process.env.HOME, 'Library/Mobile Documents/com~apple~CloudDocs/The photo i took');
const CATDIR = {
  city: '01 城市夜景与灯光',
  water: '02 桥与水岸',
  street: '04 街拍与雨天',
  nature: '05 自然与天空',
  arch: '06 建筑与城市几何',
  still: '07 静物与细节',
};
const CODE = { city: 'CITY', water: 'WATER', street: 'STREET', nature: 'NATURE', arch: 'ARCH', still: 'STILL' };

const args = process.argv.slice(2);
const planPath = args[0];
const RUN = args.includes('--run');
const dayArg = args.indexOf('--day');
const DAY = dayArg >= 0 ? args[dayArg + 1] : '2026-11-29';
if (!planPath) {
  console.error('用法：node tools/integrate.mjs plan.json [--run] [--day YYYY-MM-DD]');
  process.exit(1);
}

const SRC_DIR = path.join(LIB, '02 已处理-未整合', DAY);
const CSV = path.join(LIB, '_整理索引', `moves-${DAY.replaceAll('-', '')}.csv`);
const plan = JSON.parse(await fs.readFile(planPath, 'utf8'));

async function nextSeq(cat) {
  const dir = path.join(LIB, '03 整合后', CATDIR[cat], DAY.slice(0, 4));
  const files = await fs.readdir(dir).catch(() => []);
  const nums = files
    .filter((f) => f.startsWith(`${DAY}_`))
    .map((f) => parseInt(f.split('_')[2], 10))
    .filter(Number.isFinite);
  return (nums.length ? Math.max(...nums) : 0) + 1;
}

const seqs = {};
for (const cat of Object.keys(CATDIR)) seqs[cat] = await nextSeq(cat);

const rows = [];
for (const item of plan) {
  if (!CATDIR[item.cat]) throw new Error(`不认识的 cat：${item.cat}`);
  const src = path.join(SRC_DIR, item.src.startsWith(DAY) ? item.src : `${DAY}_${item.src}`);
  await fs.access(src);
  const seq = seqs[item.cat]++;
  const name = `${DAY}_${CODE[item.cat]}_${String(seq).padStart(2, '0')}_${item.subject}.jpg`;
  const dst = path.join(LIB, '03 整合后', CATDIR[item.cat], DAY.slice(0, 4), name);
  if (await fs.access(dst).then(() => true, () => false)) throw new Error(`目标已存在：${dst}`);
  rows.push({ src, dst, name, cat: item.cat });
  console.log(`${RUN ? 'copy' : '[dry]'} ${item.cat.padEnd(7)} ${path.basename(src).padEnd(26)} → ${name}`);
}

if (!RUN) {
  console.log(`\n预演 ${rows.length} 张，没问题就加 --run。`);
  process.exit(0);
}

for (const r of rows) {
  await fs.mkdir(path.dirname(r.dst), { recursive: true });
  await fs.copyFile(r.src, r.dst);
}
const lines = rows.map((r) =>
  [path.relative(LIB, r.src), path.relative(LIB, r.dst), 'copy']
    .map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
    .join(','),
);
const old = await fs.readFile(CSV, 'utf8').catch(() => '');
await fs.writeFile(CSV, (old && !old.endsWith('\n') ? old + '\n' : old) + lines.join('\n') + '\n');
console.log(`\n复制 ${rows.length} 张，记到 ${path.relative(LIB, CSV)}`);
