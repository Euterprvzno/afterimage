// 联系表：把一个目录的照片拼成几张大图，方便一眼挑片（替代一张张打开）
// 用法：node tools/contact-sheet.mjs <目录> <输出前缀> [--cols 4] [--per 12] [--cell 460]
// 输出：<前缀>-0.jpg、<前缀>-12.jpg…每张带文件名标签
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2);
const argOf = (name, d) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const dir = args[0];
const prefix = args[1];
if (!dir || !prefix) {
  console.error('用法：node tools/contact-sheet.mjs <目录> <输出前缀> [--cols 4] [--per 12] [--cell 460]');
  process.exit(1);
}
const COLS = +argOf('--cols', 4);
const PER = +argOf('--per', 12);
const CELL_W = +argOf('--cell', 460);
const CELL_H = Math.round(CELL_W * 0.74);
const PAD = 10;
const LABEL = Math.round(CELL_W * 0.07);

const files = (await fs.readdir(dir)).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort();
const pages = Math.ceil(files.length / PER);

for (let page = 0; page < pages; page++) {
  const chunk = files.slice(page * PER, (page + 1) * PER);
  const rows = Math.ceil(chunk.length / COLS);
  const composites = [];
  for (let i = 0; i < chunk.length; i++) {
    const x = (i % COLS) * CELL_W;
    const y = Math.floor(i / COLS) * (CELL_H + LABEL);
    const buf = await sharp(path.join(dir, chunk[i]))
      .resize(CELL_W - PAD * 2, CELL_H - PAD * 2, { fit: 'inside' })
      .jpeg({ quality: 82 })
      .toBuffer();
    const meta = await sharp(buf).metadata();
    composites.push({
      input: buf,
      left: x + Math.round((CELL_W - meta.width) / 2),
      top: y + Math.round((CELL_H - meta.height) / 2),
    });
    const label = chunk[i].replace(/\.jpg$/i, '').replace(/^\d{4}(-\d{2}-\d{2})?_/, '');
    const svg = `<svg width="${CELL_W}" height="${LABEL}"><rect width="100%" height="100%" fill="#f4f2ed"/><text x="8" y="${Math.round(LABEL * 0.72)}" font-family="PingFang SC, sans-serif" font-size="${Math.round(LABEL * 0.62)}" fill="#161513">${label.replace(/&/g, '&amp;')}</text></svg>`;
    composites.push({ input: Buffer.from(svg), left: x, top: y + CELL_H });
  }
  const out = `${prefix}-${page * PER}.jpg`;
  await sharp({ create: { width: CELL_W * COLS, height: rows * (CELL_H + LABEL), channels: 3, background: '#e8e4da' } })
    .composite(composites)
    .jpeg({ quality: 86 })
    .toFile(out);
  console.log(out);
}
console.log(`共 ${files.length} 张，${pages} 张表`);
