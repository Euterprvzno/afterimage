// 版面体检：用 headless Chrome 打开几个宽度，量页面有没有横向溢出
// 用法：先 npm run serve（另开一个终端），再
//       node tools/layout-check.mjs                       默认查首页、水岸页
//       node tools/layout-check.mjs --url http://127.0.0.1:4173/ --widths 1440,768,390
// 判定：document.scrollWidth 不许大于 viewport 宽度（超过就是右边被切了）
import { spawn } from 'node:child_process';

const CH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const BASE = argOf('--url', 'http://127.0.0.1:4173/');
const widths = argOf('--widths', '1440,768,390').split(',').map(Number);
const routes = ['#/', '#/c/city', '#/c/water', '#/c/street', '#/c/nature', '#/c/arch', '#/c/still', '#/about'];
const port = 9333 + Math.floor(Math.random() * 200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CH, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/layout-${Date.now()}`, 'about:blank',
]);

for (let i = 0; i < 80; i++) {
  try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {}
  await sleep(200);
}
const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send('Page.enable');

let bad = 0;
for (const route of routes) {
  for (const w of widths) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 500 });
    await send('Page.navigate', { url: BASE + route });
    await sleep(3500);
    const r = await send('Runtime.evaluate', {
      // 拿布局视口（innerWidth）当尺子：clientWidth 会因为滚动条少几像素，误报
      expression: `JSON.stringify({sw: document.documentElement.scrollWidth, cw: innerWidth})`,
      returnByValue: true,
    });
    const { sw, cw } = JSON.parse(r.result.result.value);
    const ok = sw <= cw;
    if (!ok) bad++;
    console.log(`${ok ? '✓' : '✗'} ${String(w).padStart(4)}px ${route.padEnd(12)} scrollWidth ${sw} / 视口 ${cw}${ok ? '' : `（溢出 ${sw - cw}px）`}`);
  }
}
ws.close();
chrome.kill();
if (bad) {
  console.error(`\n${bad} 处横向溢出，改完再发。`);
  process.exit(1);
}
console.log('\n版面干净：没有横向溢出。');
