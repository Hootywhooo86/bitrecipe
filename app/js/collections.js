// Collections: themed cookbooks ("Holiday 2026", "Grandma's", "Weeknights").
// Each one has a name, an emoji + pixel cover colour, a description and an
// ordered list of recipe ids. Shown as game cartridges; shared as a tall pixel
// image or exported as one self-contained, printable HTML cookbook.
//
// db.collections = [{ id, name, cover: { emoji, color }, desc, rids: [], created, updated }]
// (synced inside the profile in sync.js, newest wins like the meal plan).
//
// app.js passes a ctx: { db, save, go, rerender, toast, byId, BitNative }.

import { esc, laneName } from './trackmap.js';
import { amountText, itemText, minutesText } from './units.js';
import { plainStep } from './card.js';
import { logoSvg } from './logo.js';
import { sprite } from './sprites.js';

export const COVER_COLORS = [['accent', 'Tomato'], ['accent2', 'Gold'], ['lane1', 'Sky'], ['lane3', 'Berry'], ['good', 'Leaf']];
const EMOJI = ['📚', '🎄', '👵', '⚡', '🌮', '🍝', '🥗', '🍰', '🔥', '🥘', '🍜', '🎃', '🌞', '🥞', '🍕', '🍪', '❤️', '🏕️'];
const IDEAS = [['🎄', 'Holiday 2026', 'accent', 'The big feast and everything around it.'], ['👵', 'Grandma’s', 'lane3', 'Family classics, the way she made them.'], ['⚡', 'Weeknights', 'lane1', 'On the table in 30 minutes or less.']];

// 16×14 pixel book for the intro / empty states (outline, shade, highlight, shine).
const BOOK = [[
  '..OOOOOOOOOOOO..',
  '.OHLRRRRRRRRRDO.',
  '.OLHRRRRRRRRRDO.',
  '.OHRRYYYYYYRRDO.',
  '.OHRRYyyyyYRRDO.',
  '.OHRRYYYYYYRRDO.',
  '.OHRRRRRRRRRRDO.',
  '.OHRRRRRRRRRRDO.',
  '.OHRRRRRRRRRRDO.',
  '.ODRRRRRRRRRDEO.',
  '.ODDDDDDDDDDDEO.',
  '.OWWWWWWWWWWWMO.',
  '.OMMMMMMMMMMMMO.',
  '..OOOOOOOOOOOO..',
]];
const bookSprite = (size = 48) => sprite(BOOK, { size, cls: 'colbook' });

const ui = { reorder: null };
const list = (db) => (db.collections ||= []);
const find = (db, id) => list(db).find((c) => c.id === id);
const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const cc = (c) => `--cc:var(--${COVER_COLORS.some(([k]) => k === c.cover?.color) ? c.cover.color : 'accent'})`;
const recipesOf = (c, ctx) => c.rids.map((id) => ctx.byId(id)).filter(Boolean);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const totalMin = (rs) => rs.reduce((a, r) => a + (r.time?.total || 0), 0);
const touch = (c, ctx) => { c.updated = Date.now(); ctx.save(); };

function create(ctx, { name, emoji = '📚', color = 'accent', desc = '', rids = [] }) {
  const c = { id: newId(), name: name.trim().slice(0, 40) || 'My cookbook', cover: { emoji, color }, desc: desc.trim().slice(0, 200), rids: [...new Set(rids)], created: Date.now(), updated: Date.now() };
  list(ctx.db).unshift(c);
  ctx.save();
  return c;
}

const allTags = (db) => [...new Set(db.recipes.flatMap((r) => r.tags || []))].sort((a, b) => a.localeCompare(b));

// ---------- views ----------
export function collectionsView(route, arg, ctx) {
  const c = route === 'c' && find(ctx.db, arg);
  return c ? bookView(c, ctx) : homeView(ctx);
}

function cartridge(c, ctx) {
  const rs = recipesOf(c, ctx);
  return `<button class="cart" data-go="#/c/${esc(c.id)}" style="${cc(c)}" aria-label="${esc(c.name)}">
    <span class="cart-ridge"></span>
    <span class="cart-label"><span class="cart-emoji">${esc(c.cover?.emoji || '📚')}</span><b>${esc(c.name)}</b><small>${plural(rs.length, 'recipe')}${totalMin(rs) ? ` · ${minutesText(totalMin(rs))}` : ''}</small></span>
    <span class="cart-pins"></span>
  </button>`;
}

function homeView(ctx) {
  const db = ctx.db;
  const cols = list(db);
  const taken = new Set(cols.map((c) => c.name.toLowerCase()));
  const tags = allTags(db).filter((t) => !taken.has(t.toLowerCase()));
  const ideas = IDEAS.filter(([, n]) => !taken.has(n.toLowerCase()));
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">📚 COLLECTIONS</div><button class="icon-btn" data-colnew aria-label="New collection">＋</button></header>
  <main class="colhome">
    <div class="panel colintro">
      ${bookSprite(56)}
      <div class="grow"><div class="h" style="margin-bottom:4px">THEMED COOKBOOKS</div>
      <p class="small muted">Bundle recipes for a holiday, a person or a busy week. Share one as a picture or a printable cookbook.</p></div>
    </div>
    <button class="btn block" data-colnew style="margin-bottom:18px">＋ NEW COLLECTION</button>
    ${cols.length ? `<div class="h">YOUR SHELF · ${cols.length}</div><div class="cartgrid">${cols.map((c) => cartridge(c, ctx)).join('')}</div>` : ''}
    ${tags.length ? `<div class="panel">
      <div class="h">🏷 TURN A TAG INTO A COLLECTION</div>
      <p class="small muted" style="margin-bottom:10px">One tap makes a cookbook from every recipe with that tag.</p>
      <div class="chips">${tags.map((t) => `<button class="colchip" data-coltag="${esc(t)}">＋ ${esc(t)} <i>${db.recipes.filter((r) => (r.tags || []).includes(t)).length}</i></button>`).join('')}</div>
    </div>` : ''}
    ${ideas.length ? `<div class="panel">
      <div class="h">✨ QUICK START</div>
      <div class="chips">${ideas.map(([e, n], k) => `<button class="colchip" data-colidea="${IDEAS.findIndex(([, x]) => x === n)}">${e} ${esc(n)}</button>`).join('')}</div>
    </div>` : ''}
  </main>`;
}

function bookView(c, ctx) {
  const rs = recipesOf(c, ctx);
  const re = ui.reorder === c.id;
  const mins = totalMin(rs);
  const faves = rs.filter((r) => r.fav).length;
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">${esc(c.name)}</div><button class="icon-btn" data-colshare aria-label="Share image">📤</button></header>
  <main class="colbook-page">
    <section class="cover" style="${cc(c)}">
      <div class="cover-ridges" aria-hidden="true"></div>
      <div class="cover-label">
        <div class="cover-emoji">${esc(c.cover?.emoji || '📚')}</div>
        <h1 class="cover-name">${esc(c.name)}</h1>
        ${c.desc ? `<p class="cover-desc">${esc(c.desc)}</p>` : ''}
        <div class="cover-stats"><span>${plural(rs.length, 'RECIPE').toUpperCase()}</span>${mins ? `<span>⏱ ${minutesText(mins)}</span>` : ''}${faves ? `<span>★ ${faves}</span>` : ''}</div>
      </div>
      <div class="cover-foot"><span>bitrecipe</span><span>COOKBOOK CARTRIDGE</span></div>
    </section>
    <div class="row" style="margin-bottom:10px">
      <button class="btn alt grow" data-colshare>🖼 IMAGE</button>
      <button class="btn grow" data-colexport>📖 COOKBOOK</button>
    </div>
    <div class="row" style="margin-bottom:18px">
      <button class="btn ghost grow" data-coledit>✎ DETAILS</button>
      ${rs.length > 1 ? `<button class="btn ghost grow${re ? ' on' : ''}" data-colreorder>${re ? '✓ DONE' : '⇅ REORDER'}</button>` : ''}
      <button class="btn ghost grow" data-coladdr>＋ RECIPES</button>
    </div>
    <div class="h">▶ RECIPES · ${rs.length}</div>
    ${rs.length ? `<ol class="collist">${rs.map((r, k) => `
      <li class="panel rcard colrow${re ? ' re' : ''}" data-open="${esc(r._shared ? 'f:' + r.id : r.id)}">
        <span class="colnum">${String(k + 1).padStart(2, '0')}</span>
        ${r.photo ? `<img class="colthumb" src="${r.photo}" alt="">` : '<span class="colthumb strip"></span>'}
        <span class="body"><h3>${esc(r.title)}</h3><span class="meta">${r.time?.total ? `<span>⏱ ${minutesText(r.time.total)}</span>` : ''}<span>${plural(r.ingredients.length, 'item')}</span>${r.rating ? `<span class="stars-sm">${'★'.repeat(r.rating)}</span>` : ''}${r.fav ? '<span class="favstar">★</span>' : ''}</span></span>
        ${re ? `<span class="colmove"><button data-colup="${k}" aria-label="Move up"${k ? '' : ' disabled'}>▲</button><button data-coldown="${k}" aria-label="Move down"${k < rs.length - 1 ? '' : ' disabled'}>▼</button><button class="x" data-colrm="${esc(r.id)}" aria-label="Remove">✕</button></span>` : ''}
      </li>`).join('')}</ol>` : `<div class="empty">${bookSprite(64)}<p style="margin:10px 0 14px">This cookbook is empty. Add recipes here, or tap 📚 on any recipe.</p><button class="btn" data-coladdr>＋ ADD RECIPES</button></div>`}
    <button class="btn ghost block coldel" data-coldel>🗑 DELETE COLLECTION</button>
  </main>`;
}

// Small button for the recipe screen.
export const collectionButton = (r) => `<button class="tchip colpick" data-colpick="${esc(r.id)}">📚 Add to collection</button>`;

// ---------- clicks (delegated from app.js; return true when handled) ----------
export async function collectionsClick(t, d, ctx) {
  const db = ctx.db;
  const [route, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (d.colpick != null) { pickSheet(ctx, ctx.byId(d.colpick)); return true; }
  if ('colnew' in d) { editSheet(ctx, null); return true; }
  if (d.coltag) {
    const rids = db.recipes.filter((r) => (r.tags || []).includes(d.coltag)).map((r) => r.id);
    const c = create(ctx, { name: d.coltag, emoji: '🏷️', color: COVER_COLORS[list(db).length % COVER_COLORS.length][0], rids });
    ctx.toast(`📚 ${c.name} · ${plural(rids.length, 'recipe')}`);
    ctx.go('#/c/' + c.id);
    return true;
  }
  if (d.colidea != null) { const [emoji, name, color, desc] = IDEAS[+d.colidea]; editSheet(ctx, null, { name, emoji, color, desc }); return true; }
  const c = route === 'c' ? find(db, arg) : null;
  if (!c) return false;
  if ('colshare' in d) { await shareImage(c, ctx); return true; }
  if ('colexport' in d) { await exportBook(c, ctx); return true; }
  if ('coledit' in d) { editSheet(ctx, c); return true; }
  if ('coladdr' in d) { addSheet(ctx, c); return true; }
  if ('colreorder' in d) { ui.reorder = ui.reorder === c.id ? null : c.id; ctx.rerender(); return true; }
  const ids = recipesOf(c, ctx).map((r) => r.id);
  const move = (k, by) => { const j = k + by; if (j < 0 || j >= ids.length) return; [ids[k], ids[j]] = [ids[j], ids[k]]; c.rids = ids; touch(c, ctx); ctx.rerender(); };
  if (d.colup != null) { move(+d.colup, -1); return true; }
  if (d.coldown != null) { move(+d.coldown, 1); return true; }
  if (d.colrm) { c.rids = c.rids.filter((x) => x !== d.colrm); touch(c, ctx); ctx.toast('Removed from ' + c.name); ctx.rerender(); return true; }
  if ('coldel' in d) {
    if (!confirm(`Delete the “${c.name}” collection? Its recipes stay in your cookbook.`)) return true;
    db.collections = list(db).filter((x) => x.id !== c.id);
    ctx.save(); ctx.toast('Collection deleted'); ctx.go('#/collections');
    return true;
  }
  return false;
}

// ---------- bottom sheets ----------
function sheet(html, onClick, onClose) {
  document.querySelector('.colsheet')?.remove();
  const el = document.createElement('div');
  el.className = 'colsheet';
  el.innerHTML = `<div class="colsheet-box" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { el.remove(); document.removeEventListener('keydown', key); onClose?.(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.closest('[data-close]')) return close();
    const b = e.target.closest('button');
    if (b) onClick(b, close, el);
  });
  document.body.append(el);
  return el;
}

function editSheet(ctx, c, preset = {}, addRid = null) {
  const v = c ? { name: c.name, emoji: c.cover?.emoji || '📚', color: c.cover?.color || 'accent', desc: c.desc || '' } : { name: '', emoji: '📚', color: COVER_COLORS[list(ctx.db).length % COVER_COLORS.length][0], desc: '', ...preset };
  const paint = (el) => {
    el.querySelectorAll('[data-emoji]').forEach((b) => b.classList.toggle('on', b.dataset.emoji === v.emoji));
    el.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('on', b.dataset.color === v.color));
    const p = el.querySelector('.sheet-prev');
    p.setAttribute('style', `--cc:var(--${v.color})`);
    p.querySelector('.cart-emoji').textContent = v.emoji;
    p.querySelector('b').textContent = el.querySelector('#colName').value || 'Name me';
  };
  const el = sheet(`
    <div class="sheet-head"><div class="h" style="margin:0">${c ? '✎ COLLECTION DETAILS' : '＋ NEW COLLECTION'}</div><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <div class="sheet-edit">
      <div class="cart sheet-prev"><span class="cart-ridge"></span><span class="cart-label"><span class="cart-emoji"></span><b></b><small>cover preview</small></span><span class="cart-pins"></span></div>
      <div class="grow">
        <label class="lbl" for="colName">Name</label>
        <input class="field" id="colName" maxlength="40" placeholder="Holiday 2026" value="${esc(v.name)}">
        <label class="lbl">Cover colour</label>
        <div class="swatches">${COVER_COLORS.map(([k, n]) => `<button data-color="${k}" style="--cc:var(--${k})" aria-label="${n}"></button>`).join('')}</div>
      </div>
    </div>
    <label class="lbl">Cover emoji</label>
    <div class="emojis">${EMOJI.map((e) => `<button data-emoji="${e}">${e}</button>`).join('')}</div>
    <label class="lbl" for="colDesc">Description</label>
    <textarea class="field" id="colDesc" maxlength="200" rows="2" style="min-height:64px" placeholder="What’s this cookbook for?">${esc(v.desc)}</textarea>
    <button class="btn block" data-colsave style="margin-top:14px">${c ? '✓ SAVE' : '＋ CREATE'}</button>`,
  (b, close, el) => {
    if (b.dataset.emoji) { v.emoji = b.dataset.emoji; return paint(el); }
    if (b.dataset.color) { v.color = b.dataset.color; return paint(el); }
    if ('colsave' in b.dataset) {
      const name = el.querySelector('#colName').value.trim();
      if (!name) { ctx.toast('Give it a name first'); return el.querySelector('#colName').focus(); }
      const desc = el.querySelector('#colDesc').value;
      close();
      if (c) { Object.assign(c, { name: name.slice(0, 40), desc: desc.trim().slice(0, 200), cover: { emoji: v.emoji, color: v.color } }); touch(c, ctx); ctx.rerender(); return; }
      const nc = create(ctx, { name, emoji: v.emoji, color: v.color, desc, rids: addRid ? [addRid] : [] });
      if (addRid) { ctx.toast(`📚 Added to ${nc.name}`); ctx.rerender(); } else ctx.go('#/c/' + nc.id);
    }
  });
  el.querySelector('#colName').addEventListener('input', () => paint(el));
  paint(el);
  if (!c) setTimeout(() => el.querySelector('#colName').focus(), 50);
}

// From a recipe: tick the collections it belongs in.
function pickSheet(ctx, r) {
  if (!r) return;
  const body = () => {
    const cols = list(ctx.db);
    return `<div class="sheet-head"><div class="h" style="margin:0">📚 ADD TO COLLECTION</div><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <p class="small muted" style="margin-bottom:12px">${esc(r.title)}</p>
    ${cols.length ? `<div class="picklist">${cols.map((c) => { const on = c.rids.includes(r.id); return `<button class="pickrow${on ? ' on' : ''}" data-pick="${esc(c.id)}" style="${cc(c)}"><span class="pickcov">${esc(c.cover?.emoji || '📚')}</span><span class="grow"><b>${esc(c.name)}</b><small>${plural(recipesOf(c, ctx).length, 'recipe')}</small></span><span class="box">${on ? '✓' : ''}</span></button>`; }).join('')}</div>` : '<p class="small muted" style="margin-bottom:12px">No collections yet. Make your first one:</p>'}
    <button class="btn ghost block" data-picknew style="margin-top:12px">＋ NEW COLLECTION</button>
    <button class="btn block" data-close style="margin-top:10px">✓ DONE</button>`;
  };
  sheet(body(), (b, close, el) => {
    if (b.dataset.pick) {
      const c = find(ctx.db, b.dataset.pick);
      const has = c.rids.includes(r.id);
      c.rids = has ? c.rids.filter((x) => x !== r.id) : [...c.rids, r.id];
      touch(c, ctx);
      if (!has) ctx.toast(`📚 Added to ${c.name}`);
      el.querySelector('.colsheet-box').innerHTML = body();
    }
    if ('picknew' in b.dataset) { close(); editSheet(ctx, null, {}, r.id); }
  });
}

// From a collection: tick recipes to include.
function addSheet(ctx, c) {
  let q = '';
  const rows = () => ctx.db.recipes.filter((r) => !q || r.title.toLowerCase().includes(q)).map((r) => { const on = c.rids.includes(r.id); return `<button class="pickrow${on ? ' on' : ''}" data-addr="${esc(r.id)}">${r.photo ? `<img class="pickimg" src="${r.photo}" alt="">` : '<span class="pickimg strip"></span>'}<span class="grow"><b>${esc(r.title)}</b><small>${r.time?.total ? '⏱ ' + minutesText(r.time.total) : ''}</small></span><span class="box">${on ? '✓' : ''}</span></button>`; }).join('') || '<p class="small muted">No recipes match.</p>';
  const el = sheet(`<div class="sheet-head"><div class="h" style="margin:0">＋ ADD TO ${esc(c.name.toUpperCase())}</div><button class="icon-btn" data-close aria-label="Close">✕</button></div>
    <input class="field" id="colSearch" placeholder="Search your recipes…" style="margin-bottom:10px">
    <div class="picklist">${rows()}</div>
    <button class="btn block" data-close style="margin-top:12px">✓ DONE</button>`,
  (b, close, el) => {
    if (!b.dataset.addr) return;
    const id = b.dataset.addr;
    c.rids = c.rids.includes(id) ? c.rids.filter((x) => x !== id) : [...c.rids, id];
    touch(c, ctx);
    el.querySelector('.picklist').innerHTML = rows();
  }, () => ctx.rerender());
  el.querySelector('#colSearch').addEventListener('input', (e) => { q = e.target.value.toLowerCase(); el.querySelector('.picklist').innerHTML = rows(); });
}

// ---------- colours for exports ----------
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const norm = (() => { const g = document.createElement('canvas').getContext('2d'); return (c) => { g.fillStyle = '#000'; g.fillStyle = c; return g.fillStyle; }; })();
function mixHex(a, b, pct) { // pct of a, rest b
  const p = (h) => { h = norm(h); const m = /^#([0-9a-f]{6})$/i.exec(h); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [0, 0, 0]; };
  const x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v * pct / 100 + y[i] * (100 - pct) / 100).toString(16).padStart(2, '0')).join('');
}
function palette(c) {
  const C = { bg: cssVar('--bg', '#0b0b16'), panel: cssVar('--panel', '#141428'), edge: cssVar('--edge', '#2a2a4a'), ink: cssVar('--ink', '#f4f1ff'), muted: cssVar('--muted', '#9a97b8'), accent: cssVar('--accent', '#ff5d5d'), accent2: cssVar('--accent2', '#facc15'), lane1: cssVar('--lane1', '#38bdf8') };
  C.cover = norm(cssVar('--' + (c.cover?.color || 'accent'), C.accent));
  C.coverHi = mixHex(C.cover, '#ffffff', 60);
  C.coverLo = mixHex(C.cover, '#000000', 55);
  C.outline = mixHex(C.bg, '#000000', 55);
  return C;
}

const fileName = (c, ext) => (c.name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'cookbook') + ext;
function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
function wrap(g, text, maxW, max = 99) {
  const out = []; let line = '';
  for (const w of String(text).split(/\s+/)) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line);
  if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].replace(/\s*\S*$/, '') + '…'; }
  return out;
}

// ---------- share image ----------
const W = 1080, PAD = 64, U = 6; // U = one "pixel" of the frame art

// Notched pixel box: outline, fill, highlight top-left, shade bottom-right.
function pxBox(g, x, y, w, h, fill, outline, hi, lo) {
  g.fillStyle = outline;
  g.fillRect(x + U, y, w - 2 * U, h); g.fillRect(x, y + U, w, h - 2 * U);
  g.fillStyle = fill;
  g.fillRect(x + 2 * U, y + U, w - 4 * U, h - 2 * U); g.fillRect(x + U, y + 2 * U, w - 2 * U, h - 4 * U);
  if (hi) { g.fillStyle = hi; g.fillRect(x + 2 * U, y + U, w - 5 * U, U); g.fillRect(x + U, y + 2 * U, U, h - 5 * U); }
  if (lo) { g.fillStyle = lo; g.fillRect(x + 3 * U, y + h - 2 * U, w - 5 * U, U); g.fillRect(x + w - 2 * U, y + 3 * U, U, h - 5 * U); }
}

export async function collectionImage(c, ctx) {
  try { await document.fonts.load('50px Pixel'); } catch { /* falls back */ }
  const C = palette(c);
  const sans = 'system-ui, -apple-system, Roboto, sans-serif';
  const rs = recipesOf(c, ctx);
  const photos = await Promise.all(rs.map((r) => (r.photo ? loadImg(r.photo) : null)));
  const logo = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(logoSvg({ size: 96, themed: false })));
  const m = document.createElement('canvas').getContext('2d');
  const inner = W - PAD * 2;
  m.font = `86px Pixel, monospace`;
  const nameLines = wrap(m, c.name.toUpperCase(), inner - 120, 3);
  m.font = `34px ${sans}`;
  const descLines = c.desc ? wrap(m, c.desc, inner - 120, 4) : [];
  m.font = `600 38px ${sans}`;
  const ROW = 128;
  const rows = rs.map((r) => wrap(m, r.title, inner - 330, 2));
  const coverH = 60 + 175 + nameLines.length * 84 + descLines.length * 46 + 120 + 70;
  const listH = 90 + rows.reduce((a, l) => a + Math.max(ROW, l.length * 46 + 54), 0) + (rs.length ? 0 : 80);
  const H = PAD + coverH + 50 + listH + 170;

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  // dotted backdrop, like the app
  g.fillStyle = mixHex(C.accent, C.bg, 9);
  for (let yy = 10; yy < H; yy += 30) for (let xx = 10; xx < W; xx += 30) g.fillRect(xx, yy, 4, 4);

  // --- cartridge cover ---
  let y = PAD;
  g.fillStyle = '#00000088'; g.fillRect(PAD + 3 * U, y + 3 * U, inner, coverH); // hard drop shadow
  pxBox(g, PAD, y, inner, coverH, C.cover, C.outline, C.coverHi, C.coverLo);
  // ridges along the top
  for (let x = PAD + 6 * U; x < PAD + inner - 7 * U; x += 4 * U) { g.fillStyle = C.coverLo; g.fillRect(x, y + 3 * U, 2 * U, 6 * U); g.fillStyle = C.coverHi; g.fillRect(x, y + 3 * U, U, U); }
  // label
  const lx = PAD + 6 * U, ly = y + 12 * U, lw = inner - 12 * U, lh = coverH - 12 * U - 70;
  pxBox(g, lx, ly, lw, lh, C.panel, C.outline, mixHex(C.panel, '#ffffff', 85), mixHex(C.panel, '#000000', 60));
  g.fillStyle = C.cover; g.fillRect(lx + 2 * U, ly + 2 * U, lw - 4 * U, U * 2);
  let ty = ly + 135;
  g.font = `96px ${sans}`; g.textBaseline = 'alphabetic';
  g.fillText(c.cover?.emoji || '📚', lx + 50, ty);
  g.fillStyle = C.accent2; g.font = `30px Pixel, monospace`;
  const vol = `VOL. ${String([...list(ctx.db)].sort((a, b) => a.created - b.created).indexOf(c) + 1).padStart(2, '0')}`;
  g.fillText(vol, lx + lw - 50 - g.measureText(vol).width, ly + 80);
  ty += 100;
  g.fillStyle = C.ink; g.font = `86px Pixel, monospace`;
  for (const l of nameLines) { g.fillText(l, lx + 50, ty); ty += 84; }
  g.fillStyle = C.muted; g.font = `34px ${sans}`;
  for (const l of descLines) { g.fillText(l, lx + 50, ty - 20); ty += 46; }
  // stat chips
  const mins = totalMin(rs);
  const chips = [plural(rs.length, 'RECIPE').toUpperCase(), mins ? `${minutesText(mins).toUpperCase()} OF COOKING` : ''].filter(Boolean);
  let cx = lx + 50; ty += 10;
  g.font = `32px Pixel, monospace`;
  for (const t of chips) { const w = g.measureText(t).width + 36; pxBox(g, cx, ty - 44, w + 12, 62, C.bg, C.outline); g.fillStyle = C.accent2; g.fillText(t, cx + 24, ty); cx += w + 28; }
  // foot of the cartridge
  g.fillStyle = C.outline; g.font = `30px Pixel, monospace`;
  g.fillText('bitrecipe', lx, y + coverH - 26);
  const tag = 'COOKBOOK CARTRIDGE';
  g.fillText(tag, PAD + inner - 6 * U - g.measureText(tag).width, y + coverH - 26);

  // --- recipe list ---
  y += coverH + 80;
  g.fillStyle = C.accent; g.font = `50px Pixel, monospace`;
  g.fillText('▶ RECIPES', PAD, y); y += 34;
  if (!rs.length) { g.fillStyle = C.muted; g.font = `34px ${sans}`; g.fillText('No recipes yet.', PAD, y + 60); }
  rs.forEach((r, k) => {
    const lines = rows[k];
    const h = Math.max(ROW, lines.length * 46 + 54);
    g.fillStyle = C.edge;
    for (let x = PAD; x < PAD + inner; x += 24) g.fillRect(x, y + h - 3, 12, 3); // dashed rule
    g.fillStyle = C.accent2; g.font = `52px Pixel, monospace`;
    g.fillText(String(k + 1).padStart(2, '0'), PAD, y + h / 2 + 18);
    const ix = PAD + 86, iy = y + (h - 88) / 2;
    if (photos[k]) {
      const p = photos[k]; const s = Math.max(88 / p.width, 88 / p.height); const sw = 88 / s, sh = 88 / s;
      g.fillStyle = C.outline; g.fillRect(ix - 4, iy - 4, 96, 96);
      g.drawImage(p, (p.width - sw) / 2, (p.height - sh) / 2, sw, sh, ix, iy, 88, 88);
    } else {
      pxBox(g, ix - 4, iy - 4, 96, 96, C.panel, C.outline);
      [C.lane1, C.accent2, C.accent].forEach((col, j) => { g.fillStyle = col; g.fillRect(ix + 14, iy + 18 + j * 22, 60 - j * 12, 12); });
    }
    g.fillStyle = C.ink; g.font = `600 38px ${sans}`;
    let yy = y + (h - lines.length * 46) / 2 + 34;
    for (const l of lines) { g.fillText(l, PAD + 210, yy); yy += 46; }
    if (r.time?.total) {
      const t = minutesText(r.time.total);
      g.font = `38px Pixel, monospace`;
      g.fillStyle = C.muted; g.fillText(t, PAD + inner - g.measureText(t).width, y + h / 2 + 14);
    }
    y += h;
  });

  // --- footer ---
  y = H - 130;
  g.fillStyle = C.edge; g.fillRect(PAD, y, inner, 4);
  if (logo) g.drawImage(logo, PAD, y + 30, 72, 72);
  g.fillStyle = C.ink; g.font = `50px Pixel, monospace`;
  g.fillText('bitrecipe', PAD + 92, y + 82);
  g.fillStyle = C.muted; g.font = `28px ${sans}`;
  const tail = 'a cookbook made with bitrecipe';
  g.fillText(tail, W - PAD - g.measureText(tail).width, y + 78);
  return cv.toDataURL('image/png');
}

async function shareImage(c, ctx) {
  ctx.toast('Drawing your cookbook cover…');
  try {
    const png = await collectionImage(c, ctx);
    const name = fileName(c, '.png');
    if (ctx.BitNative) { await ctx.BitNative.shareImage({ base64: png.split(',')[1], name, title: c.name, text: `${c.name} — a bitrecipe cookbook` }); return; }
    const blob = await (await fetch(png)).blob();
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: c.name }); return; }
    const a = document.createElement('a'); a.href = png; a.download = name; a.click();
    ctx.toast('Image downloaded');
  } catch (e) { if (e?.name !== 'AbortError') ctx.toast('Couldn’t draw the image'); }
}

// ---------- self-contained HTML cookbook ----------
async function fontData() {
  try {
    const buf = await (await fetch('fonts/Jersey10.woff2')).arrayBuffer();
    let s = ''; const b = new Uint8Array(buf);
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return 'data:font/woff2;base64,' + btoa(s);
  } catch { return ''; }
}

export async function cookbookHtml(c, ctx) {
  const C = palette(c);
  const rs = recipesOf(c, ctx);
  const sys = ctx.db.prefs?.system || 'orig';
  const font = await fontData();
  const logo = logoSvg({ size: 40, themed: false });
  const mins = totalMin(rs);
  const recipeHtml = (r, k) => {
    const rc = { factor: 1, system: sys };
    const multi = r.lanes?.length > 1;
    return `<article class="recipe" id="r${k + 1}">
      <div class="rhead"><span class="num">${String(k + 1).padStart(2, '0')}</span><div><h2>${esc(r.title)}</h2>
      <p class="meta">${[r.servings ? `Serves ${r.servings} ${esc(r.servingsLabel || '')}`.trim() : '', r.time?.active ? `${minutesText(r.time.active)} hands-on` : '', r.time?.total ? `${minutesText(r.time.total)} total` : '', r.source?.creator ? `by ${esc(r.source.creator)}` : ''].filter(Boolean).join(' · ')}</p></div></div>
      ${r.photo ? `<img class="photo" src="${r.photo}" alt="">` : ''}
      <div class="cols">
        <section><h3>INGREDIENTS</h3><ul class="ings">${r.ingredients.map((i) => { const a = amountText(i, 1, sys); return `<li><b>${a == null ? '' : esc(a)}</b> ${esc(itemText(i, 1))}${i.prep ? `<i>, ${esc(i.prep)}</i>` : ''}</li>`; }).join('')}</ul>
        ${r.equipment?.length ? `<h3>YOU’LL NEED</h3><p class="equip">${r.equipment.map(esc).join(' · ')}</p>` : ''}</section>
        <section><h3>METHOD</h3><ol class="steps">${r.steps.map((s) => `<li>${multi ? `<span class="lane">${esc(laneName(r, s.lane))}</span>` : ''}${esc(plainStep(s.text, r, rc))}${s.timer ? ` <span class="timer">⏱ ${s.timer.min} min</span>` : ''}</li>`).join('')}</ol>
        ${r.tips?.length ? `<h3>TIPS</h3><ul class="tips">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${r.notes?.length ? `<h3>NOTES</h3><ul class="tips">${r.notes.map((n) => `<li>${esc(n.text)}</li>`).join('')}</ul>` : ''}</section>
      </div>
      <a class="top" href="#contents">▲ contents</a>
    </article>`;
  };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(c.name)} · bitrecipe cookbook</title>
<style>
${font ? `@font-face{font-family:Pixel;src:url(${font}) format('woff2');size-adjust:135%}` : ''}
:root{--bg:${C.bg};--panel:${C.panel};--edge:${C.edge};--ink:${C.ink};--muted:${C.muted};--accent:${C.accent};--accent2:${C.accent2};--cc:${C.cover};--cchi:${C.coverHi};--cclo:${C.coverLo};--out:${C.outline};--px:Pixel,ui-monospace,monospace}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font:17px/1.55 system-ui,-apple-system,Roboto,sans-serif;background-image:radial-gradient(color-mix(in srgb,var(--accent) 9%,transparent) 1.5px,transparent 1.5px);background-size:20px 20px;padding:24px 16px 60px}
.wrap{max-width:820px;margin:0 auto}
h1,h2,h3,.num,.px,.lane,.timer,.stat,.top,.foot{font-family:var(--px);font-weight:400;font-synthesis:none;letter-spacing:.5px}
.cover{position:relative;background:var(--cc);border:3px solid var(--out);box-shadow:inset 4px 4px 0 var(--cchi),inset -5px -5px 0 var(--cclo),6px 6px 0 #0008;padding:52px 22px 18px;margin-bottom:28px}
.cover:before{content:"";position:absolute;left:26px;right:26px;top:14px;height:22px;background:repeating-linear-gradient(90deg,var(--cclo) 0 10px,transparent 10px 20px)}
.label{background:var(--panel);border:3px solid var(--out);box-shadow:inset 0 6px 0 var(--cc),inset -4px -4px 0 #0005;padding:26px 24px 22px}
.emoji{font-size:64px;line-height:1}
h1{font-size:54px;line-height:1.05;margin:12px 0 8px}
.desc{color:var(--muted);margin-bottom:14px}
.stat{display:inline-block;border:2px solid var(--out);background:var(--bg);color:var(--accent2);padding:3px 10px;margin:0 6px 6px 0;font-size:18px}
.cfoot{display:flex;justify-content:space-between;color:var(--out);font-family:var(--px);font-size:16px;margin-top:10px}
.panel{background:var(--panel);border:2px solid var(--edge);box-shadow:4px 4px 0 #0008;padding:18px;margin-bottom:28px}
h3{color:var(--accent);font-size:20px;margin:4px 0 10px}
.toc{list-style:none;counter-reset:t}
.toc li{display:flex;gap:12px;align-items:baseline;padding:8px 0;border-bottom:2px dashed var(--edge)}
.toc li:last-child{border:0}
.toc .num{color:var(--accent2);font-size:22px;min-width:30px}
.toc a{color:var(--ink);text-decoration:none;flex:1;font-weight:600}
.toc .t{color:var(--muted);font-family:var(--px)}
.recipe{background:var(--panel);border:2px solid var(--edge);box-shadow:4px 4px 0 #0008;padding:20px;margin-bottom:28px;border-top:8px solid var(--cc)}
.rhead{display:flex;gap:14px;align-items:flex-start;margin-bottom:14px}
.rhead .num{font-size:44px;line-height:1;color:var(--accent2)}
h2{font-size:34px;line-height:1.1}
.meta{color:var(--muted);font-size:14px;margin-top:4px}
.photo{display:block;width:100%;max-height:340px;object-fit:cover;border:3px solid var(--out);margin-bottom:16px;image-rendering:pixelated}
.cols{display:grid;grid-template-columns:1fr 1.5fr;gap:24px}
@media(max-width:640px){.cols{grid-template-columns:1fr}h1{font-size:42px}}
.ings{list-style:none}
.ings li{padding:5px 0 5px 20px;position:relative;border-bottom:1px solid var(--edge)}
.ings li:before{content:"";position:absolute;left:0;top:13px;width:9px;height:9px;background:var(--accent2)}
.ings b{color:var(--accent2)}
.ings i{color:var(--muted)}
.equip{color:var(--muted);font-size:15px}
.steps{list-style:none;counter-reset:s}
.steps li{counter-increment:s;position:relative;padding:0 0 14px 44px}
.steps li:before{content:counter(s,decimal-leading-zero);position:absolute;left:0;top:-2px;font-family:var(--px);font-size:24px;color:var(--accent2)}
.lane{display:inline-block;background:var(--edge);color:var(--ink);font-size:13px;padding:0 6px;margin-right:6px}
.timer{color:var(--accent2);font-size:15px;white-space:nowrap}
.tips{padding-left:20px;color:var(--muted)}
.top{display:inline-block;margin-top:8px;color:var(--muted);font-size:15px;text-decoration:none}
.foot{display:flex;align-items:center;gap:10px;justify-content:center;color:var(--muted);font-size:18px;margin-top:20px}
.foot svg{image-rendering:pixelated}
.tochead{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.tochead h3{margin:0}
.print{font-family:var(--px);font-size:18px;background:var(--accent);color:#fff;border:0;box-shadow:0 3px 0 #0008;padding:8px 14px;cursor:pointer}
@media print{
  body{background:#fff;color:#111;padding:0}
  :root{--ink:#111;--muted:#555;--panel:#fff;--bg:#fff;--edge:#bbb}
  .cover,.panel,.recipe{box-shadow:none}
  .recipe{break-before:page}
  .print,.top{display:none}
}
</style></head>
<body><div class="wrap">
<header class="cover"><div class="label">
  <div class="emoji">${esc(c.cover?.emoji || '📚')}</div>
  <h1>${esc(c.name)}</h1>
  ${c.desc ? `<p class="desc">${esc(c.desc)}</p>` : ''}
  <span class="stat">${plural(rs.length, 'RECIPE').toUpperCase()}</span>${mins ? `<span class="stat">⏱ ${minutesText(mins)}</span>` : ''}
</div><div class="cfoot"><span>bitrecipe</span><span>COOKBOOK CARTRIDGE</span></div></header>
<nav class="panel" id="contents"><div class="tochead"><h3>CONTENTS</h3><button class="print" onclick="print()">🖨 PRINT</button></div>
<ol class="toc">${rs.map((r, k) => `<li><span class="num">${String(k + 1).padStart(2, '0')}</span><a href="#r${k + 1}">${esc(r.title)}</a><span class="t">${r.time?.total ? minutesText(r.time.total) : ''}</span></li>`).join('')}</ol></nav>
${rs.map(recipeHtml).join('\n')}
<footer class="foot">${logo}<span>made with bitrecipe · ${new Date().toLocaleDateString()}</span></footer>
</div></body></html>`;
}

async function exportBook(c, ctx) {
  if (!recipesOf(c, ctx).length) return ctx.toast('Add some recipes first');
  ctx.toast('Binding your cookbook…');
  try {
    const html = await cookbookHtml(c, ctx);
    const name = fileName(c, '.html');
    if (ctx.BitNative) {
      try { await ctx.BitNative.saveFile({ name, text: html, mime: 'text/html' }); ctx.toast('📖 Cookbook saved'); } catch (e) { if (!/cancel/i.test(e?.message || '')) ctx.toast('Couldn’t save the cookbook'); }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    ctx.toast('📖 Cookbook downloaded');
  } catch { ctx.toast('Couldn’t make the cookbook'); }
}
