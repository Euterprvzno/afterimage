import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
const SRC = process.argv[2], OUT = process.argv[3], COLS = +(process.argv[4]||2);
const files = (await fs.readdir(SRC)).filter(f=>/\.jpe?g$/i.test(f)).sort();
const CW=620, CH=430, LAB=30;
const rows=Math.ceil(files.length/COLS); const comps=[];
for(let i=0;i<files.length;i++){
  const x=(i%COLS)*CW, y=Math.floor(i/COLS)*(CH+LAB);
  const buf=await sharp(path.join(SRC,files[i])).resize(CW-14,CH-14,{fit:'inside'}).jpeg({quality:86}).toBuffer();
  const m=await sharp(buf).metadata();
  comps.push({input:buf,left:x+Math.round((CW-m.width)/2),top:y+Math.round((CH-m.height)/2)});
  comps.push({input:Buffer.from(`<svg width="${CW}" height="${LAB}"><rect width="100%" height="100%" fill="#f4f2ed"/><text x="8" y="21" font-family="PingFang SC" font-size="19" fill="#161513">${files[i].replace('2026-11-29_','').replace('.jpg','')}</text></svg>`),left:x,top:y+CH});
}
await sharp({create:{width:CW*COLS,height:rows*(CH+LAB),channels:3,background:'#e8e4da'}}).composite(comps).jpeg({quality:88}).toFile(OUT);
console.log(files.length);
