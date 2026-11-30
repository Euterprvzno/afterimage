// 一条命令跑完整条流水线：导入 → 构建 → 自检 → 发布
// 用法：npm run update                 有新图就发，没新图就几秒结束
//       npm run update -- --no-deploy  只到自检为止，不推线上
//       npm run update -- --no-import  母版已经导过了，直接从构建开始
//       npm run update -- --force      导入时全部重做
//       npm run update -- --jobs 8     并行数，一路透传给 import / build
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const passthrough = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--jobs' && args[i + 1]) passthrough.push('--jobs', args[++i]);
}

const jobs = passthrough.length ? passthrough : ['--jobs', '6'];
const steps = [];

if (!has('--no-import')) steps.push(['导入母版', 'node', ['tools/import.mjs', ...jobs, ...(has('--force') ? ['--force'] : [])]]);
steps.push(['构建站点', 'node', ['tools/build.mjs', ...jobs]]);
steps.push(['自检产物', 'node', ['tools/check.mjs']]);
if (!has('--no-deploy')) steps.push(['发布上线', 'bash', ['tools/deploy.sh', '--no-build']]);

const times = [];
const t0 = Date.now();
for (const [label, cmd, cmdArgs] of steps) {
  const t = Date.now();
  console.log(`\n── ${label} ──`);
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
  const secs = ((Date.now() - t) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.error(`\n✗ ${label}失败（${secs}s），后面不跑了。`);
    process.exit(r.status || 1);
  }
  times.push([label, secs]);
}

const total = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n用时 ${total}s：` + times.map(([l, s]) => `${l} ${s}s`).join(' · '));
