import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
const SRC = process.argv[2], OUT = process.argv[3], COLS = +(process.argv[4]||4);
const files = (await fs.readdir(SRC)).filter(f=>/\.jpe?g$/i.test(f)).sort();
const CELL_W=460, CELL_H=340, PAD=10, LAB=32;
const rows=Math.ceil(files.length/COLS);
const comps=[];
for(let i=0;i<files.length;i++){
  const x=(i%COLS)*CELL_W, y=Math.floor(i/COLS)*(CELL_H+LAB);
  const buf=await sharp(path.join(SRC,files[i])).resize(CELL_W-PAD*2,CELL_H-PAD*2,{fit:'inside'}).jpeg({quality:82}).toBuffer();
  const m=await sharp(buf).metadata();
  comps.push({input:buf,left:x+Math.round((CELL_W-m.width)/2),top:y+Math.round((CELL_H-m.height)/2)});
  const label=files[i].replace(/^2026-11-29_(WATER|NATURE)_/,'').replace(/\.jpg$/,'');
  comps.push({input:Buffer.from(`<svg width="${CELL_W}" height="${LAB}"><rect width="100%" height="100%" fill="#f4f2ed"/><text x="8" y="22" font-family="PingFang SC" font-size="22" fill="#161513">${label}</text></svg>`),left:x,top:y+CELL_H});
}
await sharp({create:{width:CELL_W*COLS,height:rows*(CELL_H+LAB),channels:3,background:'#e8e4da'}}).composite(comps).jpeg({quality:86}).toFile(OUT);
console.log(OUT, files.length);
