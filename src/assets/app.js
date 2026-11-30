// 残影 · Afterimage — 前端
const app = document.getElementById('app');
const nav = document.getElementById('nav');
const state = { data: null, list: [], filterYear: null, cur: 0 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => (d.length === 4 ? `${d} 年` : d.replace(/-/g, '.'));
const srcset = (p) => p.variants.map((v) => `${v.src} ${v.w}w`).join(', ');
const avifset = (p) => p.variants.map((v) => `${v.avif} ${v.w}w`).join(', ');
const largest = (p) => p.variants[p.variants.length - 1].src;
const largestAvif = (p) => p.variants[p.variants.length - 1].avif;
const mid = (p) => (p.variants.find((v) => v.w >= 1200) || p.variants[p.variants.length - 1]).src;
// 散墙里每张占的栏宽不定，交给浏览器按视口猜
const sizeHint = () => '(max-width: 760px) 94vw, (max-width: 1200px) 46vw, 34vw';

const parseHash = () => {
  const raw = (location.hash || '#/').replace(/^#/, '');
  const [path, qs] = raw.split('?');
  const q = new URLSearchParams(qs || '');
  const seg = path.split('/').filter(Boolean);
  if (seg[0] === 'p') return { name: 'photo', id: seg[1] };
  if (seg[0] === 'c') return { name: 'cat', slug: seg[1], year: q.get('y') ? Number(q.get('y')) : null };
  if (seg[0] === 'about') return { name: 'about' };
  return { name: 'home' };
};

const catOf = (slug) => state.data.categories.find((c) => c.slug === slug);

function buildNav() {
  nav.innerHTML = state.data.categories
    .map((c) => `<a href="#/c/${c.slug}" data-slug="${c.slug}">${esc(c.zh)}</a>`)
    .join('') + `<a href="#/about" data-slug="about">关于</a>`;
}

function render(animate = false) {
  const r = parseHash();
  state.route = r;
  const paint = () => {
    app.innerHTML = r.name === 'home' ? homeView()
      : r.name === 'cat' || r.name === 'photo' ? catView(r)
      : aboutView();
    nav.querySelectorAll('a').forEach((a) => {
      const on = r.name === 'cat' || r.name === 'photo' ? a.dataset.slug === (r.slug || photoById(r.id)?.cat) : a.dataset.slug === r.name;
      a.toggleAttribute('aria-current', !!on);
      if (on) a.setAttribute('aria-current', 'page');
    });
    bindCatView(r);
    if (r.name === 'photo') openLightbox(r.id);
    if (r.name !== 'photo') closeLightbox();
  };
  if (animate && document.startViewTransition) document.startViewTransition(paint);
  else paint();
}

/* ---------------- 首页 ---------------- */
function homeView() {
  const { site, photos, hero, categories } = state.data;
  const byId = new Map(photos.map((p) => [p.id, p]));
  const river = hero.map((id) => byId.get(id)).filter(Boolean).map((p, i) => `
    <a href="#/p/${p.id}" aria-label="${esc(p.alt)}" style="aspect-ratio:${p.ar}">
      <picture>
        <source type="image/avif" srcset="${avifset(p)}" sizes="(max-width: 700px) 78vw, 42vw">
        <img src="${mid(p)}" srcset="${srcset(p)}" sizes="(max-width: 700px) 78vw, 42vw" alt="${esc(p.alt)}" width="${p.w}" height="${p.h}" loading="${i < 3 ? 'eager' : 'lazy'}" fetchpriority="${i === 0 ? 'high' : 'auto'}" decoding="async">
      </picture>
      <span class="y">${p.year}</span>
    </a>`).join('');

  const cards = categories.map((c) => {
    const cover = c.cover ? byId.get(c.cover) : null;
    return `
      <a class="card" href="#/c/${c.slug}">
        <figure>${cover ? `<picture><source type="image/avif" srcset="${avifset(cover)}" sizes="(max-width: 600px) 92vw, (max-width: 900px) 46vw, 30vw"><img src="${mid(cover)}" srcset="${srcset(cover)}" sizes="(max-width: 600px) 92vw, (max-width: 900px) 46vw, 30vw" alt="${esc(cover.alt)}" loading="lazy" decoding="async"></picture>` : ''}</figure>
        <div class="meta"><h2>${esc(c.zh)}</h2><span class="en">${esc(c.en)}</span><span class="count">${c.count} 张</span></div>
        <p>${esc(c.blurb)}</p>
      </a>`;
  }).join('');

  return `
    <section class="home-hero">
      <h1>${esc(site.title)}<small>${esc(site.en)} · ${esc(site.sub)}</small></h1>
      <p>${esc(site.intro)}</p>
    </section>
    <div class="river-wrap"><div class="river" aria-label="横着看一眼">${river}</div></div>
    <section class="cards">${cards}</section>`;
}

/* ---------------- 分类页 ---------------- */
function catView(r) {
  const slug = r.slug || photoById(r.id)?.cat;
  const cat = catOf(slug) || state.data.categories[0];
  const all = state.data.photos.filter((p) => p.cat === cat.slug);
  const years = cat.years;
  const year = r.year && years.includes(r.year) ? r.year : null;
  state.list = year ? all.filter((p) => p.year === year) : all;
  state.filterYear = year;

  const chip = (y) => `<a href="#/c/${cat.slug}${y ? '?y=' + y : ''}" ${year === y ? 'aria-current="true"' : ''}>${y ? y + ' 年' : '全部'} <span class="n">${y ? all.filter((p) => p.year === y).length : all.length}</span></a>`;

  return `
    <header class="cat-head">
      <div class="crumb"><a href="#/">残影</a> / ${esc(cat.en)}</div>
      <h1>${esc(cat.zh)}</h1>
      <div class="en">${esc(cat.en)}</div>
      <p class="blurb">${esc(cat.blurb)}</p>
      <nav class="chips" aria-label="按年份筛选">${[null, ...years].map(chip).join('')}</nav>
    </header>
    <div class="wall" id="wall"></div>`;
}

function bindCatView(r) {
  if (r.name !== 'cat' && r.name !== 'photo') return;
  const wall = document.getElementById('wall');
  if (!wall) return;
  const list = state.list;
  if (!list.length) { wall.innerHTML = '<p class="empty">这一格还空着。</p>'; return; }

  const draw = () => drawWall(wall, list);
  draw();
  state.relayout = draw;
  if (!state.resizeBound) {
    state.resizeBound = true;
    let t;
    addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(() => state.relayout && state.relayout(), 140);
    });
  }
}

// 散墙：每行高度不同、两三张不等；行与行之间左右错开，个别照片上下落差。
// 同一行等高，所以没有豁口；宽度按内容盒算，缩进从行宽里扣，不会溢出去。
const hash8 = (s) => {
  let h = 2166136261;
  for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return Math.abs(h);
};
const HEIGHTS = [420, 240, 360, 200, 300, 260];
const ALIGN = ['', 'is-indent', '', 'is-right', '', 'is-indent'];

function drawWall(wall, list) {
  const cs = getComputedStyle(wall);
  const W0 = wall.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const gap = innerWidth < 760 ? 7 : 10;
  const narrow = innerWidth < 760;
  const years = [...new Set(list.map((p) => p.year))];
  let html = '';
  let n = 0;

  for (const y of years) {
    const items = list.filter((p) => p.year === y);
    html += `<div class="year-mark"><span>${y}</span><span>${items.length}</span></div>`;
    let i = 0;
    while (i < items.length) {
      if (narrow) {
        // 手机上单列，每三张缩一点、错开，别像文件柜
        const p = items[i];
        const step = n % 4;
        const cls = step === 1 ? 'is-indent' : step === 3 ? 'is-right' : '';
        const pad = cls === 'is-indent' ? 34 : cls === 'is-right' ? 20 : 0;
        const W = W0 - pad;
        const h = Math.min(W / p.ar, 520);
        html += `<div class="hang ${cls}" style="height:${(h + 10).toFixed(1)}px">`;
        html += `<a class="tile" href="#/p/${p.id}" style="width:${(p.ar * h).toFixed(1)}px;height:${h.toFixed(1)}px" aria-label="${esc(p.alt)}">
          <span class="tile-fill" style="background-image:url('${p.lqip}')"></span>
          <picture><source type="image/avif" srcset="${avifset(p)}" sizes="${Math.round(p.ar * h)}px"><img src="${mid(p)}" srcset="${srcset(p)}" sizes="${Math.round(p.ar * h)}px" alt="${esc(p.alt)}" width="${p.w}" height="${p.h}" loading="lazy" decoding="async"></picture>
        </a>`;
        html += '</div>';
        i++; n++;
        continue;
      }
      const cls = ALIGN[n % ALIGN.length];
      const pad = cls === 'is-indent' ? Math.min(innerWidth * 0.07, 120) : cls === 'is-right' ? Math.min(innerWidth * 0.03, 48) : 0;
      const W = W0 - pad;
      const want = HEIGHTS[n % HEIGHTS.length];
      let take = 0, sum = 0;
      while (take < 3 && i + take < items.length) {
        sum += items[i + take].ar; take++;
        if (take >= 2 && (W - gap * (take - 1)) / sum <= want) break;
      }
      if (take === 1 && i + 1 < items.length) { sum += items[i + 1].ar; take = 2; }
      const row = items.slice(i, i + take);
      const h = Math.min(want, (W - gap * (take - 1)) / sum);
      const filled = (row.reduce((x, p) => x + p.ar * h, 0) + gap * (take - 1)) / W;
      const finalCls = cls || (filled < 0.82 ? 'is-right' : '');
      html += `<div class="hang ${finalCls}" style="height:${(h + 26).toFixed(1)}px">`;
      row.forEach((p, j) => {
        const w = p.ar * h;
        const mt = j === 0 ? 0 : Math.round(14 + (hash8(p.id) % 26));
        html += `<a class="tile" href="#/p/${p.id}" style="width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;margin-top:${mt}px" aria-label="${esc(p.alt)}">
          <span class="tile-fill" style="background-image:url('${p.lqip}')"></span>
          <picture><source type="image/avif" srcset="${avifset(p)}" sizes="${Math.round(w)}px"><img src="${mid(p)}" srcset="${srcset(p)}" sizes="${Math.round(w)}px" alt="${esc(p.alt)}" width="${p.w}" height="${p.h}" loading="lazy" decoding="async"></picture>
        </a>`;
      });
      html += '</div>';
      i += take; n++;
    }
  }
  wall.innerHTML = html;

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in');
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -6% 0px' });
  wall.querySelectorAll('.tile').forEach((t) => io.observe(t));
  wall.querySelectorAll('img').forEach((img) => {
    if (img.complete) img.classList.add('is-loaded');
    else img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
  });
}

/* ---------------- 灯箱 ---------------- */
function photoById(id) { return state.data.photos.find((p) => p.id === id); }

function openLightbox(id) {
  const photos = state.data.photos;
  const p = photoById(id);
  if (!p) return;
  const list = state.list.length && state.list.some((x) => x.id === id) ? state.list : photos.filter((x) => x.cat === p.cat);
  state.cur = Math.max(0, list.findIndex((x) => x.id === id));
  state.lbList = list;

  const metaHTML = (x) => {
    const c = catOf(x.cat)?.zh || '';
    const line = [fmtDate(x.date), c, x.title].filter(Boolean).join(' · ');
    return `${line ? `<span class="lb-line">${esc(line)}</span>` : ''}${x.note ? `<p class="lb-note">${esc(x.note)}</p>` : ''}`;
  };
  const cap = p.title || '';
  const glow = `radial-gradient(1200px 700px at 50% 45%, ${p.color}55, transparent 70%), radial-gradient(900px 600px at 80% 80%, #1d1a17, #0c0b0a 70%)`;
  const strip = list.map((x, i) => `<button type="button" data-i="${i}" ${i === state.cur ? 'aria-current="true"' : ''} aria-label="第 ${i + 1} 张"><img src="${x.variants[0].src}" alt="" loading="lazy"></button>`).join('');

  const backHash = state.filterYear ? `#/c/${p.cat}?y=${state.filterYear}` : `#/c/${p.cat}`;
  state.backHash = backHash;

  const html = `
    <div class="lb" role="dialog" aria-modal="true" aria-label="${esc(p.alt)}">
      <div class="lb-glow" style="background:${glow}"></div>
      <div class="lb-stage">
        <button class="lb-close" type="button" aria-label="关闭">×</button>
        <button class="lb-prev" type="button" aria-label="上一张">‹</button>
        <picture><source type="image/avif" srcset="${largestAvif(p)}"><img src="${largest(p)}" alt="${esc(p.alt)}"></picture>
        <button class="lb-next" type="button" aria-label="下一张">›</button>
      </div>
      <div class="lb-bar">
        <div class="lb-meta">${metaHTML(p)}</div>
        <div class="lb-count">${state.cur + 1} / ${list.length}</div>
      </div>
      <div class="lb-strip" aria-label="同类照片">${strip}</div>
    </div>`;

  document.body.insertAdjacentHTML('beforeend', html);
  document.body.style.overflow = 'hidden';
  const lb = document.querySelector('.lb');
  lb.querySelector('.lb-close').onclick = () => { location.hash = state.backHash; };
  lb.querySelector('.lb-prev').onclick = () => step(-1);
  lb.querySelector('.lb-next').onclick = () => step(1);
  lb.querySelector('.lb-strip').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) go(Number(b.dataset.i));
  };
  lb.addEventListener('click', (e) => {
    if (e.target === lb || e.target.classList.contains('lb-stage') || e.target.classList.contains('lb-glow')) {
      location.hash = state.backHash;
    }
  });
  bindKeys();
  bindSwipe(lb);
  requestAnimationFrame(() => lb.querySelector('.lb-strip button[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
}

function closeLightbox() {
  const lb = document.querySelector('.lb');
  if (lb) lb.remove();
  document.body.style.overflow = '';
}

function step(d) { go((state.cur + d + state.lbList.length) % state.lbList.length); }

function go(i) {
  const p = state.lbList[i];
  if (!p) return;
  state.cur = i;
  const lb = document.querySelector('.lb');
  const img = lb.querySelector('.lb-stage img');
  const next = new Image();
  next.src = largest(p);
  next.onload = () => { img.src = next.src; img.alt = p.alt; };
  const cat = catOf(p.cat);
  lb.querySelector('.lb-meta').innerHTML = metaHTML(p);
  lb.querySelector('.lb-count').textContent = `${i + 1} / ${state.lbList.length}`;
  lb.querySelectorAll('.lb-strip button').forEach((b, j) => b.toggleAttribute('aria-current', j === i));
  lb.querySelector('.lb-strip button[aria-current="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  history.replaceState(null, '', '#/p/' + p.id);
  // 预载下一张
  const nx = state.lbList[(i + 1) % state.lbList.length];
  if (nx) new Image().src = mid(nx);
}

let keysBound = false;
function bindKeys() {
  if (keysBound) return;
  keysBound = true;
  addEventListener('keydown', (e) => {
    if (!document.querySelector('.lb')) return;
    if (e.key === 'Escape') { location.hash = state.backHash || '#/'; }
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
}

function bindSwipe(el) {
  let x0 = null, y0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    x0 = y0 = null;
  }, { passive: true });
}

/* ---------------- 关于 ---------------- */
function aboutView() {
  return `
    <article class="about">
      <h1>关于</h1>
      <p>我拍的照片。按画面里最亮最实的那块分：灯、水、街、树与天、房子、桌角。人只当配角。</p>
      <h2>为什么按主体分</h2>
      <p>心情会变，东西不变。十年后翻出来，还认得是哪条街。</p>
      <h2>编目</h2>
      <ul>
        <li>文件长成 <code>日期_类别_序号_原名.jpg</code></li>
        <li>三层：原片、修过的过程稿、定稿</li>
        <li>定稿只增不改，要换版本另起一版</li>
      </ul>
      <p class="muted">只放定稿。人像为主体的照片不上站。</p>
      <p>照片 © Euterprvzno Otus，保留所有权利。站是静态的，没有后台，也不收集东西。</p>
    </article>`;
}

/* ---------------- 启动 ---------------- */
// 清单文件名自带版本号（构建时换掉占位符）。GitHub Pages 的 CDN 不看查询串，
// 只有换路径才真换：所以用 photos-<hash>.json，不用 ?v=
const res = await fetch('data/photos-__MANIFEST_V__.json', { cache: 'no-cache' });
state.data = await res.json();
buildNav();
addEventListener('hashchange', () => render(true));
render(false);
