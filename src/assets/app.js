// 残影 · Afterimage — 前端
const app = document.getElementById('app');
const nav = document.getElementById('nav');
const state = {
  pile: !sessionStorage.getItem('afterimage:spread'), data: null, list: [], filterYear: null, cur: 0 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => (d.length === 4 ? `${d} 年` : d.replace(/-/g, '.'));
const srcset = (p) => p.variants.map((v) => `${v.src} ${v.w}w`).join(', ');
const avifset = (p) => p.variants.map((v) => `${v.avif} ${v.w}w`).join(', ');
const largest = (p) => p.variants[p.variants.length - 1].src;
const largestAvif = (p) => p.variants[p.variants.length - 1].avif;
const mid = (p) => (p.variants.find((v) => v.w >= 1200) || p.variants[p.variants.length - 1]).src;
const small = (p) => p.variants[0].src;
// 按需要的最小档取图：列表用中间档，别一上来就拉 2400
const pick = (p, w) => (p.variants.find((v) => v.w >= w) || p.variants[p.variants.length - 1]).src;
const pickAvif = (p, w) => (p.variants.find((v) => v.w >= w) || p.variants[p.variants.length - 1]).avif;

// 按场景给档位，别让 retina 把大图拉出来
const upto = (p, max) => {
  const list = p.variants.filter((v) => v.w <= max);
  return list.length ? list : [p.variants[0]];
};
const setOf = (p, max, key) => upto(p, max).map((v) => `${v[key]} ${v.w}w`).join(', ');
const listSet = (p) => setOf(p, 480, 'src');
const listAvif = (p) => setOf(p, 480, 'avif');
const albumSet = (p) => setOf(p, 960, 'src');
const albumAvif = (p) => setOf(p, 960, 'avif');
const lbSet = (p) => setOf(p, innerWidth < 900 ? 1600 : 2048, 'src');
const lbAvif = (p) => setOf(p, innerWidth < 900 ? 1600 : 2048, 'avif');
// 回退链：大图拿不到就退一档，再退一档
// GitHub Pages 偶尔会挂住不返回：同样的图再走一遍 jsDelivr（内容同一份），再不行才退小档
const JSD = 'https://cdn.jsdelivr.net/gh/Euterprvzno/afterimage@gh-pages/';
const fbChain = (p) => [pick(p, 760), pick(p, 480), pick(p, 240)].join(' ');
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

// 导航装不下时右缘淡出，提示还能滑；滑到底或本来够宽就把遮罩撤掉
function syncNavHint() {
  const max = nav.scrollWidth - nav.clientWidth;
  nav.classList.toggle('is-scrollable', max > 1 && nav.scrollLeft < max - 1);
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
    bindHome();
    if (r.name === 'photo') openLightbox(r.id);
    if (r.name !== 'photo') closeLightbox();
    document.body.classList.toggle('is-desk', r.name === 'home');
  };
  // 视口变化时 View Transition 会被浏览器打断（InvalidStateError），退回直接重画
  if (animate && document.startViewTransition) {
    try { const t = document.startViewTransition(paint); t.finished.catch(() => {}); t.ready.catch(() => {}); } catch { paint(); }
  } else paint();
}

/* ---------------- 首页：先撒一桌，点开摊平 ---------------- */
const PILE_SEEN = 'afterimage:spread';

function h32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function pileView() {
  const { photos, categories } = state.data;
  // 每类各挑一些，撒在桌上看着不偏
  const cats = new Map(categories.map((c) => [c.slug, c.zh]));
  const narrow = window.innerWidth <= 700;
  const total = narrow ? 18 : 26;
  const list = categories.flatMap((c) => photos.filter((p) => p.cat === c.slug).slice(0, 5)).slice(0, total);

  const cards = list.map((p, i) => {
    const h = h32(p.id);
    const a = (h % 360) * Math.PI / 180;
    const r = Math.pow(((h >>> 7) % 1000) / 1000, 0.55);      // 中间密，边上稀
    const w = (narrow ? 44 : 22) + ((h >>> 9) % (narrow ? 6 : 9));
    const spreadX = narrow ? 13 : 11, spreadY = narrow ? 13 : 13;
    const dx = Math.cos(a) * r * spreadX;
    const dy = Math.sin(a) * r * spreadY;
    const left = Math.min(100 - w - 1, Math.max(1, 50 - w / 2 + dx));
    const top = Math.min(narrow ? 68 : 54, Math.max(2, (narrow ? 44 : 38) + dy));
    const rot = ((h >>> 6) % 27) - 13;
    const z = 40 - Math.round(r * 24) + ((h >>> 12) % 5);
    return `<figure class="pile-card" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%;width:${w}%;--rot:${rot}deg;--d:${220 + i * 85}ms;z-index:${z};--sx:${(dx * 1.5).toFixed(1)}px;--sy:${(dy * 1.5).toFixed(1)}px">
      <picture><source type="image/avif" srcset="${setOf(p, 240, 'avif')}" sizes="(max-width:700px) 44vw, 22vw" data-full="${listAvif(p)}"><img src="${pick(p, 240)}" srcset="${setOf(p, 240, 'src')}" sizes="(max-width:700px) 44vw, 22vw" alt="" width="${p.w}" height="${p.h}" loading="eager" decoding="async" data-full="${listSet(p)}"></picture>
      <figcaption>${p.year} · ${esc(cats.get(p.cat) || '')}</figcaption>
    </figure>`;
  }).join('');

  return `
    <button type="button" class="pile" id="pile" aria-label="点一下，把照片摊开">
      ${cards}
    </button>
    <p class="pile-hint">点一下，摊开</p>`;
}

/* ---------------- 首页（摊平后：原先的样子） ---------------- */
function classicView() {
  const { site, photos, hero, categories } = state.data;
  const byId = new Map(photos.map((p) => [p.id, p]));
  const river = hero.map((id) => byId.get(id)).filter(Boolean).map((p, i) => `
    <a href="#/p/${p.id}" aria-label="${esc(p.alt)}" style="aspect-ratio:${p.ar}">
      <picture>
        <source type="image/avif" srcset="${listAvif(p)}" sizes="(max-width: 700px) 78vw, (max-width: 900px) 42vw, 28vw">
        <img src="${pick(p, 480)}" srcset="${listSet(p)}" sizes="(max-width: 700px) 78vw, (max-width: 900px) 42vw, 28vw" alt="${esc(p.alt)}" width="${p.w}" height="${p.h}" loading="${i < 3 ? 'eager' : 'lazy'}" fetchpriority="${i === 0 ? 'high' : 'auto'}" decoding="async">
      </picture>
      <span class="y">${p.year}</span>
    </a>`).join('');

  const cards = categories.map((c) => {
    const cover = c.cover ? byId.get(c.cover) : null;
    return `
      <a class="card" href="#/c/${c.slug}">
        <figure>${cover ? `<picture><source type="image/avif" srcset="${albumAvif(cover)}" sizes="(max-width: 600px) 92vw, (max-width: 900px) 46vw, 30vw"><img src="${pick(cover, 480)}" srcset="${albumSet(cover)}" sizes="(max-width: 600px) 92vw, (max-width: 900px) 46vw, 30vw" alt="${esc(cover.alt)}" loading="lazy" decoding="async"></picture>` : ''}</figure>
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
    <section class="cards">${cards}</section>
    <p class="pile-again"><button type="button" id="respread">再撒一次</button></p>`;
}

function homeView() {
  if (state.pile) return pileView();
  return classicView();
}

function upgradePile() {
  const conn = navigator.connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  const run = () => {
    document.querySelectorAll('.pile-card picture').forEach((pic) => {
      pic.querySelectorAll('source').forEach((so) => {
        if (so.dataset.full) so.srcset = so.dataset.full;
      });
      const img = pic.querySelector('img');
      if (img && img.dataset.full) {
        img.sizes = img.sizes;
        img.srcset = img.dataset.full;
      }
    });
  };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 400);
}

function bindHome() {
  const pile = document.getElementById('pile');
  if (pile) {
    const open = () => {
      sessionStorage.setItem(PILE_SEEN, '1');
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        try {
          const t = document.startViewTransition(() => { state.pile = false; render(false); });
          t.finished.catch(() => {}); t.ready.catch(() => {});
        } catch { state.pile = false; render(false); }
      } else {
        state.pile = false;
        render(false);
      }
      window.scrollTo({ top: 0 });
    };
    const total = 220 + pile.querySelectorAll('.pile-card').length * 85 + 1200;
    setTimeout(() => {
      pile.classList.add('settled');
      upgradePile();
    }, total);
    pile.addEventListener('click', open);
    pile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  const again = document.getElementById('respread');
  if (again) again.addEventListener('click', () => { state.pile = true; render(false); window.scrollTo({ top: 0 }); });
}

/* ---------------- 分类页 ---------------- */
function catView(r) {
  const slug = r.slug || photoById(r.id)?.cat;
  const cat = catOf(slug) || state.data.categories[0];
  const all = state.data.photos.filter((p) => p.cat === cat.slug);
  const years = cat.years;
  const keepAlbum = r.name === 'photo' && (state.albumKey || '').startsWith(`${cat.slug}/`);
  const year = r.year && years.includes(r.year) ? r.year : (keepAlbum ? (state.filterYear ?? null) : null);
  if (!keepAlbum) {
    state.list = year ? all.filter((p) => p.year === year) : all;
    const key = `${cat.slug}/${year || ''}`;
    if (state.albumKey !== key) { state.pageIdx = 0; state.albumKey = key; }
    state.filterYear = year;
  }

  const chip = (y) => `<a href="#/c/${cat.slug}${y ? '?y=' + y : ''}" ${year === y ? 'aria-current="true"' : ''}>${y ? y + ' 年' : '全部'} <span class="n">${y ? all.filter((p) => p.year === y).length : all.length}</span></a>`;

  return `
    <header class="cat-head">
      <div class="crumb"><a href="#/">残影</a> / ${esc(cat.en)}</div>
      <h1>${esc(cat.zh)}</h1>
      <div class="en">${esc(cat.en)}</div>
      <p class="blurb">${esc(cat.blurb)}</p>
      <nav class="chips" aria-label="按年份筛选">${[null, ...years].map(chip).join('')}</nav>
    </header>
    <div class="album" id="album"></div>`;
}

// 相册：第一页是目次，之后按年份分卷——每卷一页卷首（年份、张数、三张小样），再一页两张。
const perPage = () => (innerWidth < 900 ? 1 : 2);

function volumePlan(list, n) {
  const years = [...new Set(list.map((p) => p.year))];
  const plan = [{ kind: 'index' }];
  for (const y of years) {
    const items = list.filter((p) => p.year === y);
    plan.push({ kind: 'vol', year: y, items });
    for (let i = 0; i < items.length; i += n) plan.push({ kind: 'photos', year: y, items: items.slice(i, i + n) });
  }
  return plan;
}

function volumeHTML(vol, cat, seq, total) {
  const picks = [vol.items[0], vol.items[Math.floor(vol.items.length / 2)], vol.items[vol.items.length - 1]]
    .filter((p, i, arr) => p && arr.indexOf(p) === i);
  const thumbs = picks.map((p) => `<img src="${small(p)}" alt="" loading="lazy" decoding="async" width="72" height="48">`).join('');
  return `<div class="leaf vol">
    <div class="vol-head"><span class="idx-kicker">${esc(cat.en)}</span><h2>${vol.year}</h2></div>
    <div class="vol-thumbs">${thumbs}</div>
    <div class="vol-foot">${vol.items.length} 张 · 第 ${seq} / ${total} 卷</div>
  </div>`;
}

function pageHTML(p, side, first = false) {
  if (!p) return `<div class="leaf ${side} is-empty" aria-hidden="true"></div>`;
  return `<div class="leaf ${side}">
    <a href="#/p/${p.id}" aria-label="${esc(p.alt)}">
      <span class="leaf-fill" style="background-image:url('${p.lqip}')"></span>
      <picture><source type="image/avif" srcset="${albumAvif(p)}" sizes="(max-width: 900px) 92vw, 42vw"><img src="${pick(p, 760)}" srcset="${albumSet(p)}" sizes="(max-width: 900px) 92vw, 42vw" alt="${esc(p.alt)}" width="${p.w}" height="${p.h}" loading="${first ? 'eager' : 'lazy'}" ${first ? 'fetchpriority="high"' : ''} decoding="async" data-fb="${fbChain(p)}"></picture>
    </a>
    ${p.title ? `<div class="cap">${esc(p.title)}</div>` : ''}
  </div>`;
}

function indexSpread(list, cat, pages, n, coverArg) {
  const cover = coverArg || list[0];
  const years = [...new Set(list.map((p) => p.year))];
  const rows = years.map((y) => {
    const items = list.filter((p) => p.year === y);
    const plan = volumePlan(list, n);
    const page = plan.findIndex((p) => p.kind === 'vol' && p.year === y);
    // 一年挑三张做小样，摆在年份旁边，比纯字更像相册
    const picks = [items[0], items[Math.floor(items.length / 2)], items[items.length - 1]]
      .filter((p, i, arr) => p && arr.indexOf(p) === i)
      .slice(0, 3);
    const thumbs = picks.map((p) => `<img src="${small(p)}" alt="" loading="lazy" decoding="async" width="56" height="38">`).join('');
    return `<button type="button" class="idx-row" data-page="${page}" aria-label="${y} 年，${items.length} 张，第 ${page} 页起">
      <span class="idx-y">${y}</span>
      <span class="idx-thumbs" aria-hidden="true">${thumbs}</span>
      <span class="idx-dots" aria-hidden="true"></span>
      <span class="idx-n">${items.length} 张</span>
      <span class="idx-p">${page}</span>
    </button>`;
  }).join('');

  const right = (cover && n > 1)
    ? `<div class="leaf idx-cover">
        <figure class="plate">
          <div class="plate-frame">
            <picture><source type="image/avif" srcset="${albumAvif(cover)}" sizes="30vw"><img src="${pick(cover, 760)}" srcset="${albumSet(cover)}" sizes="30vw" alt="${esc(cover.alt)}" width="${cover.w}" height="${cover.h}" loading="eager" decoding="async" data-fb="${fbChain(cover)}"></picture>
          </div>
          <figcaption>
            <span class="plate-zh">${esc(cat.zh)}</span>
            <span class="plate-en">${esc(cat.en)}</span>
            <span class="plate-line">EX LIBRIS · 残影</span>
          </figcaption>
        </figure>
        <p class="idx-hint dim">按年份排。点一行，翻到那年的第一页。</p>
      </div>`
    : '';

  return `<div class="leaf idx-leaf">
    <div class="idx">
      <div class="idx-kicker">${esc(cat.en)}</div>
      <h2>目次</h2>
      <div class="idx-rows">${rows}</div>
      <div class="idx-foot">${list.length} 张 · ${pages} 页（含 ${years.length} 页卷首）</div>
    </div>
  </div>${right}`;
}

function albumHTML(list, cat, pageIdx) {
  const n = perPage();
  const plan = volumePlan(list, n);
  const pages = plan.length - 1;
  const page = Math.max(0, Math.min(pageIdx, pages));
  const atIndex = page === 0;
  const at = plan[page];
  const vols = plan.filter((p) => p.kind === 'vol');
  const volSeq = at && at.kind !== 'index' ? vols.findIndex((v) => v.year === at.year) + 1 : 0;
  const photoPages = at && at.kind !== 'index' ? plan.filter((p) => p.kind === 'photos' && p.year === at.year).length : 0;
  const idxInVol = at && at.kind === 'photos'
    ? plan.slice(0, page + 1).filter((p) => p.kind === 'photos' && p.year === at.year).length : 0;
  const label = atIndex ? '目次'
    : at.kind === 'vol' ? `${at.year} 卷 · 卷首`
    : `${at.year} 卷 · ${idxInVol} / ${photoPages} 页`;

  let spread;
  if (atIndex) {
    spread = indexSpread(list, cat, pages, n, list.find((p) => p.id === cat.cover));
  } else if (at.kind === 'vol') {
    spread = volumeHTML(at, cat, volSeq, vols.length) + (n > 1
      ? `<div class="leaf idx-cover vol-note"><p class="vol-say">${esc(cat.blurb)}</p><p class="idx-hint dim">这一卷 ${at.items.length} 张。方向键继续翻。</p></div>` : '');
  } else {
    const first = atIndex ? false : (plan[page - 1]?.kind === 'vol');
    spread = pageHTML(at.items[0], 'left', first) + (at.items[1] ? pageHTML(at.items[1], 'right', first) : '');
  }

  const leafCount = atIndex ? (n > 1 ? 2 : 1) : (at.kind === 'photos' ? at.items.length : (n > 1 ? 2 : 1));

  return `
    <div class="album-bar">
      <span>${list.length} 张 · ${vols.length} 卷 · ${pages} 页</span>
      <span class="album-progress" aria-hidden="true"><i style="transform:scaleX(${atIndex ? 0 : (pages <= 1 ? 1 : (page - 1) / (pages - 1)).toFixed(3)})"></i></span>
      <span>${pages} 页</span>
    </div>
    <div class="book" id="book" tabindex="0" role="group" aria-roledescription="相册" aria-label="${label}">
      <div class="spread${leafCount === 1 ? ' is-single' : ''}" id="spread">${spread}</div>
      ${leafCount > 1 ? '<div class="book-gutter" aria-hidden="true"></div>' : ''}
    </div>
    <div class="album-nav">
      <button type="button" class="pg" data-dir="-1" ${page === 0 ? 'disabled' : ''} aria-label="上一页">‹</button>
      <span class="pg-count">${label}</span>
      <button type="button" class="pg" data-dir="1" ${page === pages ? 'disabled' : ''} aria-label="下一页">›</button>
    </div>`;
}

function bindCatView(r) {
  if (r.name !== 'cat' && r.name !== 'photo') return;
  const album = document.getElementById('album');
  if (!album) return;
  const list = state.list;
  const cat = catOf(r.slug || photoById(r.id)?.cat) || state.data.categories[0];
  if (!list.length) { album.innerHTML = '<p class="empty">这一格还空着。</p>'; return; }

  const pageCount = () => Math.max(1, volumePlan(list, perPage()).length - 1);
  state.pageIdx = Math.min(state.pageIdx || 0, pageCount());

  const bind = () => {
    album.querySelectorAll('.pg').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.dir))));
    album.querySelectorAll('.idx-row').forEach((b) => b.addEventListener('click', () => jump(Number(b.dataset.page))));
    album.querySelectorAll('.spread .leaf img').forEach((img) => {
      if (img.complete && img.naturalWidth) img.classList.add('is-loaded');
      else img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
      // 网差的时候图可能一直不来：先换 CDN 再退小档，总能出一张
      const chain = (img.dataset.fb || '').split(' ').filter(Boolean);
      let step = 0;
      let timer = null;
      const armTimer = () => {
        clearTimeout(timer);
        if (!chain[step]) return;
        timer = setTimeout(() => { if (!(img.complete && img.naturalWidth)) attempt(); }, 3000);
      };
      const attempt = () => {
        const next = chain[step];
        if (!next) return;
        const pic = img.closest('picture');
        if (pic) pic.querySelectorAll('source').forEach((x) => x.remove());
        img.removeAttribute('srcset');
        img.src = next;
        img.dataset.try = String(step);
        step += 1;
        armTimer();
      };
      img.addEventListener('load', () => {
        clearTimeout(timer);
        img.classList.add('is-loaded');
        const fill = img.closest('.leaf')?.querySelector('.leaf-fill');
        if (fill) fill.style.opacity = '0';
      }, { once: false });
      img.addEventListener('error', () => { clearTimeout(timer); attempt(); }, { once: false });
      if (!(img.complete && img.naturalWidth)) armTimer();
    });
    requestAnimationFrame(() => {
      const sp = document.getElementById('spread');
      if (sp) sp.classList.add('is-in');
    });
    // 先把下一跨页的图悄悄拉下来，翻页时不至于干等
    if ('requestIdleCallback' in window && !navigator.connection?.saveData) {
      requestIdleCallback(() => {
        const n = perPage();
        const plan = volumePlan(list, n);
        const nextEntry = plan[state.pageIdx + 1];
        const items = nextEntry && nextEntry.kind === 'photos' ? nextEntry.items : [];
        for (const p of items) {
          const im = new Image();
          im.src = pick(p, innerWidth < 900 ? 480 : 760);
        }
      }, { timeout: 2500 });
    }

    const book = document.getElementById('book');
    if (book && !book.dataset.bound) {
      book.dataset.bound = '1';
      let x0 = null;
      book.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
      book.addEventListener('pointerup', (e) => {
        if (x0 === null) return;
        const dx = e.clientX - x0; x0 = null;
        if (Math.abs(dx) > 48) go(dx < 0 ? 1 : -1);
      });
    }
  };

  const paint = () => {
    album.innerHTML = albumHTML(list, cat, state.pageIdx);
    bind();
  };

  const turn = (dir, to) => {
    const book = document.getElementById('book');
    if (book && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      book.classList.add(dir > 0 ? 'turn-next' : 'turn-prev');
      setTimeout(() => { if (to !== undefined) state.pageIdx = to; paint(); }, 180);
    } else {
      if (to !== undefined) state.pageIdx = to;
      paint();
    }
  };

  const jump = (page) => turn(1, page);

  const go = (dir) => {
    const next = state.pageIdx + dir;
    if (next < 0 || next > pageCount()) return;
    turn(dir, next);
  };

  state.go = go;
  paint();

  if (state.resizeHandler) removeEventListener('resize', state.resizeHandler);
  let lastN = perPage(), rt;
  state.resizeHandler = () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const n = perPage();
      if (n === lastN) return;
      const oldPlan = volumePlan(list, lastN);
      const cur = oldPlan[state.pageIdx];
      const anchorPhoto = cur && cur.kind === 'photos' ? cur.items[0]?.id : null;
      const anchorVol = cur && cur.kind === 'vol' ? cur.year : null;
      const newPlan = volumePlan(list, n);
      let idx = 0;
      if (anchorPhoto) idx = newPlan.findIndex((e) => e.kind === 'photos' && e.items.some((x) => x.id === anchorPhoto));
      else if (anchorVol) idx = newPlan.findIndex((e) => e.kind === 'vol' && e.year === anchorVol);
      state.pageIdx = Math.max(0, Math.min(idx < 0 ? 0 : idx, newPlan.length - 1));
      lastN = n;
      state.albumKey = `${cat.slug}/${state.filterYear || ''}`;
      paint();
    }, 160);
  };
  addEventListener('resize', state.resizeHandler);

  if (state.keyHandler) document.removeEventListener('keydown', state.keyHandler);
  state.keyHandler = (e) => {
    if (document.querySelector('.lb')) return;
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  };
  document.addEventListener('keydown', state.keyHandler);
}

/* ---------------- 灯箱 ---------------- */
function metaHTML(x) {
  const c = catOf(x.cat)?.zh || '';
  const line = [fmtDate(x.date), c, x.title].filter(Boolean).join(' · ');
  return `${line ? `<span class="lb-line">${esc(line)}</span>` : ''}${x.note ? `<p class="lb-note">${esc(x.note)}</p>` : ''}`;
}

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
  state.backHash = state.backHash && state.backHash.startsWith(`#/c/${p.cat}`) ? state.backHash : backHash;

  const html = `
    <div class="lb" role="dialog" aria-modal="true" aria-label="${esc(p.alt)}">
      <div class="lb-glow" style="background:${glow}"></div>
      <div class="lb-stage">
        <button class="lb-close" type="button" aria-label="关闭">×</button>
        <button class="lb-prev" type="button" aria-label="上一张">‹</button>
        <picture><source type="image/avif" srcset="${lbAvif(p)}" sizes="86vw"><img src="${innerWidth < 900 ? pick(p, 1600) : pick(p, 2048)}" srcset="${lbSet(p)}" sizes="86vw" alt="${esc(p.alt)}"></picture>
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
  document.body.classList.add('lb-open');
  const lb = document.querySelector('.lb');
  requestAnimationFrame(() => lb.classList.add('is-open'));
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
  document.body.classList.remove('lb-open');
}

function step(d) { go((state.cur + d + state.lbList.length) % state.lbList.length); }

function go(i) {
  const p = state.lbList[i];
  if (!p) return;
  state.cur = i;
  const lb = document.querySelector('.lb');
  const img = lb.querySelector('.lb-stage img');
  // 先给中档，切图立刻有东西看；大图在后台load好了再换上去
  img.srcset = '';
  img.src = pick(p, 960);
  img.alt = p.alt;
  const next = new Image();
  next.src = largest(p);
  next.onload = () => { if (state.lbList[state.cur] === p) img.src = next.src; };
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
      <p class="muted">只放定稿。人像为主体的照片不上站。站是静态的，没有后台，也不收集东西。</p>
    </article>`;
}

/* ---------------- 启动 ---------------- */
// 清单文件名自带版本号（构建时换掉占位符）。GitHub Pages 的 CDN 不看查询串，
// 只有换路径才真换：所以用 photos-<hash>.json，不用 ?v=
const res = await fetch('data/photos-__MANIFEST_V__.json', { cache: 'no-cache' });
state.data = await res.json();
buildNav();
syncNavHint();
nav.addEventListener('scroll', syncNavHint, { passive: true });
addEventListener('resize', syncNavHint);
// 字体/中文回退字体加载完宽度会变，再量一次
if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncNavHint);
addEventListener('hashchange', () => render(true));
render(false);

// ?speed=1：量一下现在这一版图片的真实耗时（TTFB / 总计 / 档位）
if (new URLSearchParams(location.search).get('speed') === '1') {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99;max-width:46vw;max-height:60vh;overflow:auto;font:11px/1.6 ui-monospace,Menlo,monospace;background:#111e;color:#eee;padding:10px 12px;border-radius:6px';
  box.textContent = '测速中…';
  document.body.appendChild(box);
  (async () => {
    const list = state.data.photos.filter((p) => p.variants.some((v) => v.w === 760)).slice(0, 8);
    const rows = [];
    for (const p of list) {
      const v = p.variants.find((x) => x.w === 760);
      const t0 = performance.now();
      try {
        const r = await fetch(v.avif, { cache: 'no-store' });
        const t1 = performance.now();
        const b = await r.blob();
        rows.push(`${Math.round(t1 - t0)}ms→${Math.round(performance.now() - t0)}ms ${Math.round(b.size / 1024)}KB ${p.id.slice(0, 22)}`);
      } catch { rows.push(`失败 ${p.id.slice(0, 22)}`); }
    }
    box.textContent = '760 档抽样（首字节→完成）\n' + rows.join('\n');
  })();
}

// Service Worker：装一次，之后图片走本地缓存（GitHub Pages 只给 10 分钟缓存头）
const swOK = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && swOK) {
  const boot = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (document.readyState === 'complete') boot();
  else window.addEventListener('load', boot, { once: true });
}

/* ---------------- ?debug=1：看看每张图从哪来、多大、多慢 ---------------- */
if (new URLSearchParams(location.search).get('debug') === '1') {
  const box = document.createElement('div');
  box.id = 'debug-panel';
  box.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:9999;max-width:340px;max-height:46vh;overflow:auto;background:rgba(20,14,9,.88);color:#f0e6d6;font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;padding:8px 10px;border-radius:6px;box-shadow:0 10px 24px -12px #000';
  box.innerHTML = '<b style="letter-spacing:.1em">图片载入</b><div id="dbg-rows" style="margin-top:4px"></div>';
  document.body.appendChild(box);
  const rows = box.querySelector('#dbg-rows');
  const seen = new Set();
  const add = (e) => {
    if (!/\.(avif|webp)$/.test(e.name) || seen.has(e.name)) return;
    seen.add(e.name);
    const kb = Math.round((e.transferSize || 0) / 1024);
    const ms = Math.round(e.duration);
    const src = e.transferSize === 0 ? (navigator.serviceWorker?.controller ? 'sw' : 'cache') : 'net';
    const name = e.name.split('/').pop().replace(/\.(avif|webp)$/, '');
    const line = document.createElement('div');
    line.textContent = `${name} · ${kb}KB · ${ms}ms · ${src}`;
    line.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.9';
    rows.prepend(line);
  };
  performance.getEntriesByType('resource').forEach(add);
  new PerformanceObserver((list) => list.getEntries().forEach(add)).observe({ type: 'resource', buffered: true });
}
