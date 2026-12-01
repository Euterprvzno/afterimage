// 走 api.github.com 直接改 gh-pages 分支（不碰 github.com:443 的 git 传输）。
// 用在 git push 连不上、只剩接口能通的时候。
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

const REPO = 'Euterprvzno/afterimage';
const BRANCH = 'gh-pages';
const SITE = path.join(process.cwd(), '_site');

const token = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || execSync('gh auth token', { encoding: 'utf8' })).trim();
if (!token) { console.error('没有 token'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(p, opts = {}, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`https://api.github.com${p}`, {
        ...opts,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'afterimage-deploy',
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
          ...(opts.headers || {}),
        },
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${res.status} ${p} ${text.slice(0, 300)}`);
      return text ? JSON.parse(text) : null;
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await sleep(1200 * (i + 1));
    }
  }
  throw lastErr;
}

async function walk(dir, base = '') {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await walk(path.join(dir, e.name), rel)));
    else out.push(rel);
  }
  return out;
}

const blobSha = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

const files = await walk(SITE);
const local = new Map();
for (const rel of files) {
  const buf = await fs.readFile(path.join(SITE, rel));
  local.set(rel, { buf, sha: blobSha(buf) });
}
console.log(`本地 ${local.size} 个文件`);

const ref = await api(`/repos/${REPO}/git/ref/heads/${BRANCH}`);
const head = ref.object.sha;
const commit = await api(`/repos/${REPO}/git/commits/${head}`);
const tree = await api(`/repos/${REPO}/git/trees/${commit.tree.sha}?recursive=1`);
const remote = new Map(tree.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
console.log(`线上 ${remote.size} 个文件 @ ${head.slice(0, 7)}`);

const changed = [...local].filter(([p, v]) => remote.get(p) !== v.sha);
const deleted = [...remote.keys()].filter((p) => !local.has(p));
console.log(`要传 ${changed.length} 个，要删 ${deleted.length} 个`);
if (!changed.length && !deleted.length) { console.log('没有变化'); process.exit(0); }

const uploaded = new Map();
let done = 0;
const queue = [...changed];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const [p, v] = queue.shift();
    const r = await api(`/repos/${REPO}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: v.buf.toString('base64'), encoding: 'base64' }),
    });
    uploaded.set(p, r.sha);
    done++;
    if (done % 25 === 0) console.log(`  传了 ${done}/${changed.length}，最近 ${p}`);
  }
}));

const entries = [
  ...[...local].map(([p]) => ({ path: p, mode: '100644', type: 'blob', sha: uploaded.get(p) || local.get(p).sha })),
  ...deleted.map((p) => ({ path: p, mode: '100644', type: 'blob', sha: null })),
];
const newTree = await api(`/repos/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ base_tree: commit.tree.sha, tree: entries }),
});

const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
const newCommit = await api(`/repos/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({ message: `deploy ${stamp} (api)`, tree: newTree.sha, parents: [head] }),
});
await api(`/repos/${REPO}/git/refs/heads/${BRANCH}`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: newCommit.sha, force: true }),
});
console.log(`已经推上去了：${newCommit.sha.slice(0, 7)}`);
