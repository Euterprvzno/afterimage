// 冒烟测试：开一个 headless Chrome，把「看得见的功能」一条条量一遍
// 用法：npm run dev（另一个终端）→ node tools/smoke.mjs
//       node tools/smoke.mjs --url https://euterprvzno.github.io/afterimage/ --widths 1440,390
// 断言：控制台无错、无 4xx/5xx、图都加载出来、灯箱开合、键盘翻图、二次访问图片请求为 0
// 退出码非 0 表示有失败项，工作流拿它当门。
import { spawn } from 'node:child_process';

const CH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const BASE = argOf('--url', 'http://127.0.0.1:4173/');
const widths = argOf('--widths', '1440,390').split(',').map(Number);
const port = 9500 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const add = (name, ok, note = '') => out.push({ name, ok, note });

const chrome = spawn(CH, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/smoke-${Date.now()}`, 'about:blank',
]);
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch {}
  await sleep(200);
}
const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const listeners = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  for (const fn of listeners) fn(m);
};
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const on = (fn) => listeners.push(fn);
const evalJS = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};
const go = async (url, wait = 2200) => { await send('Page.navigate', { url }); await sleep(wait); };

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Network.enable');

// 每次导航前清空观测
let consoleErrors = [];
let badStatus = [];
let imgRequests = 0;
on((m) => {
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  }
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrors.push(m.params.entry.text);
  if (m.method === 'Network.responseReceived') {
    const { status, url } = m.params.response;
    if (status >= 400) badStatus.push(`${status} ${url}`);
    // 只数真正走网络的图片请求：磁盘缓存与 Service Worker 命中的不算
    if (/\/assets\/p\/[^/]+\.(avif|webp)$/.test(url) && !m.params.response.fromDiskCache && !m.params.response.fromServiceWorker) imgRequests++;
  }
});
const reset = () => { consoleErrors = []; badStatus = []; imgRequests = 0; };

// 等图真的解码完（最多 8 秒）
async function waitImages(ms = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const done = await evalJS(`[...document.querySelectorAll('.spread img, .river img, .card img')].every(i => i.complete && i.naturalWidth > 0)`);
    if (done) return true;
    await sleep(250);
  }
  return false;
}

for (const w of widths) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 500 });

  // 1) 首页
  reset();
  await go(BASE, 2500);
  add(`[${w}] 首页无脚本错误`, consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 160));
  add(`[${w}] 首页无 4xx/5xx`, badStatus.length === 0, badStatus.join(' | ').slice(0, 160));
  const homeImgs = await waitImages();
  add(`[${w}] 首页图都出来了`, homeImgs);

  // 2) 分类页 + 灯箱 + 键盘
  reset();
  await go(BASE + '#/c/nature', 2600);
  add(`[${w}] 分类页无脚本错误`, consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 160));
  const albumImgs = await waitImages();
  add(`[${w}] 相册图都出来了`, albumImgs);

  await evalJS(`document.querySelector('.idx-row')?.click()`);
  await sleep(900);
  // 分卷后：目次 → 年份卷首（没有照片），再翻一页才是照片
  await evalJS(`document.querySelector('.pg[data-dir="1"]')?.click()`);
  await sleep(900);
  const opened = await evalJS(`(() => {
    const a = document.querySelector('.spread .leaf a'); if (a) a.click();
    return location.hash;
  })()`);
  await sleep(900);
  const lbOpen = await evalJS(`!!document.querySelector('.lb.is-open')`);
  add(`[${w}] 灯箱能打开`, lbOpen && String(opened).startsWith('#/p/'), String(opened));

  const beforeHash = await evalJS(`location.hash`);
  const beforeCount = await evalJS(`document.querySelector('.lb-count')?.textContent || ''`);
  await evalJS(`document.querySelector('.lb-next')?.click()`);
  await sleep(700);
  const afterHash = await evalJS(`location.hash`);
  const afterCount = await evalJS(`document.querySelector('.lb-count')?.textContent || ''`);
  add(`[${w}] 灯箱能换下一张`, afterHash !== beforeHash && afterCount !== beforeCount, `${beforeHash.split('/').pop()} → ${afterHash.split('/').pop()}`);

  await evalJS(`document.querySelector('.lb-close')?.click()`);
  await sleep(600);
  const closed = await evalJS(`!document.querySelector('.lb.is-open')`);
  add(`[${w}] 灯箱能关`, closed);

  // 3) 二次访问：图片请求应当为 0（靠 Service Worker 的图片缓存）
  await go(BASE + '#/', 1200);
  await send('Page.reload', { ignoreCache: false });   // 模拟关掉再打开
  await sleep(2600);
  reset();
  await go(BASE + '#/c/nature', 2600);
  await waitImages();
  add(`[${w}] 二次进相册图片请求为 0`, imgRequests === 0, `实际 ${imgRequests} 个请求`);
}

ws.close();
chrome.kill();

const failed = out.filter((o) => !o.ok);
for (const o of out) console.log(`${o.ok ? '✓' : '✗'} ${o.name}${o.note ? '  — ' + o.note : ''}`);
console.log(`\n冒烟：${out.length - failed.length}/${out.length} 通过`);
if (failed.length) {
  console.error(`\n${failed.length} 项没过，先别发。`);
  process.exit(1);
}
