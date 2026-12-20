// Pantry: what's in your kitchen, with amounts where known.
// Items live in db.pantryItems = [{ key, item, qty, unit, aisle, updated }].
// unit is 'g' or 'ml' (normalised), a count unit ('' = plain count, 'can', 'clove'...)
// or 'level' for "how full is it" items (qty 0..1, e.g. milk ~ half).
// Cooking a recipe can use them up, low items go to the grocery list in one tap,
// and things ticked off the grocery list can flow back in.

import { parseIngredientLine } from './parse.js';
import { amountText, itemText, densityFor } from './units.js';
import { keyOf, aisleOf, buildList, DEFAULT_PANTRY } from './grocery.js';
import { esc } from './trackmap.js';
import { sprite } from './sprites.js';

const MASS = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const VOL = { ml: 1, l: 1000, tsp: 4.929, tbsp: 14.787, cup: 236.6, 'fl oz': 29.57 };
const LEVELS = [[0, 'empty'], [0.25, 'low'], [0.5, 'half'], [0.75, '¾ full'], [1, 'full']];
const LEVEL_WORD = { full: 1, new: 1, unopened: 1, most: 0.75, half: 0.5, quarter: 0.25, low: 0.25, little: 0.25, empty: 0 };
const LEVEL_RE = /\b(full|unopened|new|most|half|quarter|low|little|empty)\b/i;
const AISLE_ORDER = ['Fruit & veg', 'Meat & fish', 'Dairy & eggs', 'Bakery', 'Frozen', 'Drinks', 'Spices & seasonings', 'Pantry', 'Household', 'Other'];
const AISLE_ICON = { 'Fruit & veg': '🥕', 'Meat & fish': '🍗', 'Dairy & eggs': '🥚', Bakery: '🍞', Frozen: '🧊', Drinks: '🧃', 'Spices & seasonings': '🧂', Pantry: '🥫', Household: '🧻', Other: '📦' };
const QUICK = ['eggs', 'milk', 'butter', 'flour', 'sugar', 'rice', 'pasta', 'onions', 'garlic', 'olive oil', 'cheese', 'canned tomatoes'];

// Tin can, 128-bit style: outline, shaded label, lid shine.
const CAN = [[
  '...OOOOOOOO...',
  '..OMLWWWWWMO..',
  '.OMLWWWWWWWMO.',
  '.OOMMMMMMMMOO.',
  '.ORLRRRRRRDEO.',
  '.ORHRRRRRRDEO.',
  '.OYyYYYYYYYDO.',
  '.OYyYKKKKYYDO.',
  '.OYyYYYYYYYDO.',
  '.ORHRRRRRRDEO.',
  '.ORHRRRRRRDEO.',
  '.ORHRRRRRRDEO.',
  '.OOMMMMMMMMOO.',
  '.OMWWWWWWWMMO.',
  '..OMMMMMMMMO..',
  '...OOOOOOOO...',
]];
export const can = (size = 28) => sprite(CAN, { size, cls: 'can' });

// ---------- model ----------
const items = (db) => (db.pantryItems ||= []);
// Pantry "olive oil" covers a recipe's "oil"; pantry "tomatoes" covers "canned tomatoes",
// but pantry "sugar" is not "brown sugar".
const PLAIN = /^(canned|tinned|whole|dried|ground|frozen|free range|organic|ripe|cooked|crushed|peeled|boneless|skinless|boneless skinless|greek|kosher|sea|fine|coarse|cold|warm|hot|cherry|plum|yellow|white|red|full fat|low fat|semi skimmed|skimmed)$/;
const matches = (pk, rk) => !!pk && !!rk && (pk === rk || pk.endsWith(' ' + rk) || (rk.endsWith(' ' + pk) && PLAIN.test(rk.slice(0, -pk.length - 1))));
const round = (q, unit) => (unit === 'level' ? Math.round(q * 4) / 4 : unit === 'g' || unit === 'ml' ? Math.round(q) : Math.round(q * 100) / 100);

// Any amount -> the pantry's own units: grams, ml, a count, or a level.
function normalise(qty, unit, item) {
  if (qty == null) return { qty: 1, unit: 'level' };
  if (MASS[unit]) return { qty: qty * MASS[unit], unit: 'g' };
  if (VOL[unit]) {
    const dens = densityFor(item);
    return dens ? { qty: ((qty * VOL[unit]) / 236.6) * dens, unit: 'g' } : { qty: qty * VOL[unit], unit: 'ml' };
  }
  return { qty, unit: unit || '' };
}

// How much of pantry item p does `qty unit` of ingredient `item` take? null = can't compare.
function inPantryUnits(p, qty, unit, item) {
  if (p.unit === 'level') return 0.25; // "some" of the bottle
  if (qty == null) return null;
  if (p.unit === 'g') {
    if (MASS[unit]) return qty * MASS[unit];
    const dens = densityFor(item) || densityFor(p.item);
    if (VOL[unit] && dens) return ((qty * VOL[unit]) / 236.6) * dens;
    return null;
  }
  if (p.unit === 'ml') return VOL[unit] ? qty * VOL[unit] : null;
  return (unit || '') === p.unit ? qty : null;
}

export function lowAt(p) {
  if (p.low != null) return p.low;
  return p.unit === 'g' ? 100 : p.unit === 'ml' ? 150 : p.unit === 'level' ? 0.25 : 1;
}
const isLow = (p) => p.qty <= lowAt(p);
function stepOf(p) {
  if (p.unit === 'level') return 0.25;
  if (p.unit === 'g' || p.unit === 'ml') return p.qty > 1000 ? 250 : p.qty > 250 ? 50 : 25;
  return 1;
}

function amountOf(p, system) {
  if (p.unit === 'level') return '~ ' + LEVELS.reduce((a, l) => (Math.abs(l[0] - p.qty) < Math.abs(a[0] - p.qty) ? l : a))[1];
  if (p.qty <= 0) return 'out';
  if (p.unit === 'g' || p.unit === 'ml') return amountText({ qty: p.qty, unit: p.unit, item: p.item }, 1, system === 'us' ? 'us' : 'metric');
  return amountText({ qty: p.qty, unit: p.unit, item: p.item }, 1, 'orig');
}
const nameOf = (p) => (p.unit === '' ? itemText({ item: p.item, unit: '', qty: Math.max(2, p.qty) }) : p.item);
export const pantryLabel = (p, system) => `${amountOf(p, system)} ${nameOf(p)}`;

// "2 cans tomatoes", "500g flour", "milk half", "eggs" -> { item, qty, unit }
function parseLine(text) {
  let raw = text.trim();
  if (!raw) return null;
  let level = null;
  const lm = raw.match(LEVEL_RE);
  if (lm && !/^\s*half\s+(a\s+)?(cup|kg|lb|l|litre|liter|dozen)/i.test(raw) && !/^\d/.test(raw)) { level = LEVEL_WORD[lm[1].toLowerCase()]; raw = raw.replace(LEVEL_RE, ' ').replace(/\b(a|an|of|bottle|carton|jar|bag|box)\b/gi, ' ').replace(/[~,]/g, ' ').replace(/\s+/g, ' ').trim(); }
  raw = raw.replace(/^(\d+)\s*x\s+/i, '$1 ').replace(/\ba dozen\b|\bdozen\b/i, '12');
  const ing = parseIngredientLine(raw);
  if (!ing?.item) return null;
  const item = ing.item.replace(/^(of|x)\s+/i, '').trim().toLowerCase();
  if (!item) return null;
  if (level != null) return { item, qty: level, unit: 'level' };
  const n = normalise(ing.loose ? null : ing.qty, ing.unit, item);
  return { item, ...n };
}

export function addToPantry(db, text, { merge = true } = {}) {
  const p = parseLine(text);
  if (!p) return null;
  const key = keyOf(p.item) || p.item;
  const list = items(db);
  const have = list.find((x) => x.key === key);
  const now = Date.now();
  if (have) {
    if (merge && have.unit === p.unit && p.unit !== 'level') have.qty = round(have.qty + p.qty, p.unit);
    else { have.qty = round(p.qty, p.unit); have.unit = p.unit; }
    have.updated = now;
    return have;
  }
  const row = { key, item: p.item, qty: round(p.qty, p.unit), unit: p.unit, aisle: /^(can|tin|jar)$/.test(p.unit) ? 'Pantry' : aisleOf(p.item) !== 'Other' ? aisleOf(p.item) : aisleOf(key), updated: now };
  list.push(row);
  return row;
}

// Recipe keys (from `keys`) that the pantry has in stock.
export function pantryHave(db, keys) {
  const stock = (db.pantryItems || []).filter((p) => p.qty > 0);
  const out = new Set();
  if (!stock.length) return out;
  for (const k of keys) if (stock.some((p) => matches(p.key, k))) out.add(k);
  return out;
}

// What cooking r (at factor) would take out of the pantry.
function usePlan(db, r, factor = 1) {
  const plan = [];
  const taken = new Set(); // each ingredient comes out of one pantry item, exact names first
  const stock = (db.pantryItems || []).filter((p) => p.qty > 0);
  const exact = (p) => r.ingredients.some((i) => keyOf(i.item) === p.key);
  for (const p of [...stock.filter(exact), ...stock.filter((p) => !exact(p))]) {
    const ings = r.ingredients.filter((i) => !taken.has(i.id) && matches(p.key, keyOf(i.item)));
    if (!ings.length) continue;
    ings.forEach((i) => taken.add(i.id));
    let take = 0, unknown = false;
    for (const i of ings) {
      const t = inPantryUnits(p, i.loose ? null : i.qty == null ? null : i.qty * factor, i.unit, i.item);
      if (t == null) unknown = true; else take += t;
    }
    if (p.unit === 'level') take = 0.25;
    if (take > 0) plan.push({ p, take: Math.min(p.qty, take) });
    else if (unknown) plan.push({ p, take: 0, unknown: true });
  }
  return plan;
}

// ---------- cook-mode finish ----------
export function pantryFinishHtml(db, r, factor, used) {
  if (used) return `<div class="pan-finish done">${can(20)}<span>${esc(used)}</span></div>`;
  const plan = usePlan(db, r, factor).filter((x) => !x.unknown);
  if (!plan.length) return '';
  return `<div class="pan-finish">${can(26)}<div class="grow"><b class="px">USE UP FROM PANTRY?</b><span class="small muted">${plan.slice(0, 4).map((x) => esc(x.p.item)).join(', ')}${plan.length > 4 ? ` +${plan.length - 4}` : ''}</span></div><button class="btn alt" id="pantryUse">USE UP</button></div>`;
}

export function pantryUseUp(ctx, r, factor = 1) {
  const { db } = ctx;
  const plan = usePlan(db, r, factor).filter((x) => !x.unknown);
  const now = Date.now();
  for (const { p, take } of plan) { p.qty = round(Math.max(0, p.qty - take), p.unit); p.updated = now; }
  ctx.save();
  const low = plan.filter((x) => isLow(x.p));
  const msg = low.length ? `🥫 ${low.length} running low` : `🥫 Used ${plan.length} pantry item${plan.length === 1 ? '' : 's'}`;
  if (low.length) actionToast(msg, '🛒 ADD LOW', () => { const n = addLowToList(ctx, low.map((x) => x.p)); ctx.toast(n ? `🛒 ${n} added to your list` : 'Already on your list'); });
  else ctx.toast(msg);
  return `✓ Pantry updated · ${plan.length} item${plan.length === 1 ? '' : 's'} used`;
}

// ---------- grocery hooks ----------
function addLowToList(ctx, list) {
  const g = ctx.db.grocery;
  let n = 0;
  for (const p of list) {
    if (g.manual.some((m) => keyOf(m.text) === p.key)) continue;
    g.manual.push({ id: Date.now().toString(36) + n, text: p.item });
    n++;
  }
  if (n) ctx.touchList();
  return n;
}

// A grocery line was just ticked: offer to put it in the pantry.
export function pantryBought(ctx, lineKey) {
  const { db } = ctx;
  const g = db.grocery;
  const pool = [...db.recipes, ...Object.values(g.snap || {}).filter((x) => !db.recipes.some((r) => r.id === x.id))];
  const skip = new Set((db.prefs.pantry || DEFAULT_PANTRY).map(keyOf));
  const line = buildList(pool, g.entries, g.manual, 'metric', skip).flatMap((s) => s.lines).find((l) => l.key === lineKey);
  if (!line) return;
  const amount = (line.amount || '').split(' + ')[0].replace(/^\?\?.*|^some$/, '');
  const text = line.manual ? line.item : `${amount} ${line.item}`.trim();
  actionToast(`✓ ${line.item}`, '+ PANTRY', () => {
    const p = addToPantry(db, text);
    if (!p) return;
    ctx.save();
    ctx.toast(`🥫 ${pantryLabel(p, db.prefs.system)} in pantry`);
  });
}

// A toast with one action button (the app's own toast is text only).
export function actionToast(msg, label, fn, ms = 4500) {
  document.querySelector('.toast')?.remove();
  document.querySelector('.ptoast')?.remove();
  const el = document.createElement('div');
  el.className = 'ptoast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="grow">${esc(msg)}</span><button class="ptoast-act">${esc(label)}</button>`;
  el.querySelector('button').addEventListener('click', () => { el.remove(); fn(); });
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
}

// ---------- view ----------
let editing = null; // key of the row whose amount is being typed
export function pantryView(ctx) {
  lastCtx = ctx;
  const { db } = ctx;
  const list = items(db);
  const sys = db.prefs.system;
  const low = list.filter(isLow);
  const groups = AISLE_ORDER.map((a) => ({ a, rows: list.filter((p) => (p.aisle || 'Other') === a).sort((x, y) => x.item.localeCompare(y.item)) })).filter((g) => g.rows.length);
  const quick = QUICK.filter((q) => !list.some((p) => matches(p.key, keyOf(q))));
  const row = (p) => {
    const lo = isLow(p);
    const amt = editing === p.key
      ? `<input class="field pan-amt-in" id="panEdit" data-key="${esc(p.key)}" value="${esc(p.unit === 'level' ? amountOf(p).replace('~ ', '') : p.qty > 0 ? amountOf(p, 'metric') : '')}" placeholder="e.g. 500 g, 6, half" autocomplete="off">`
      : `<button class="pan-amt${p.qty <= 0 ? ' out' : ''}" data-pedit="${esc(p.key)}" aria-label="Set amount of ${esc(p.item)}">${esc(amountOf(p, sys))}</button>`;
    const gauge = p.unit === 'level' ? `<span class="pan-gauge" aria-hidden="true">${[0.25, 0.5, 0.75, 1].map((s) => `<i class="${p.qty >= s ? 'on' : ''}"></i>`).join('')}</span>` : '';
    return `<li class="pan-row${lo ? ' low' : ''}">
      <div class="pan-main"><span class="pan-name">${esc(nameOf(p))}</span>
        <span class="pan-sub">${amt}${gauge}${lo ? `<button class="pan-lowchip" data-plow="${esc(p.key)}" title="Add to grocery list">${p.qty <= 0 ? '✕ OUT' : '⚠ LOW'} · 🛒</button>` : ''}</span></div>
      <div class="pan-ctl"><button class="pan-b" data-pminus="${esc(p.key)}" aria-label="Less ${esc(p.item)}" ${p.qty <= 0 ? 'disabled' : ''}>−</button><button class="pan-b" data-pplus="${esc(p.key)}" aria-label="More ${esc(p.item)}">+</button><button class="pan-b x" data-pdel="${esc(p.key)}" aria-label="Remove ${esc(p.item)}">✕</button></div>
    </li>`;
  };
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">PANTRY</div><a class="icon-btn" href="#/fridge" aria-label="What can I make?" style="text-decoration:none">🧊</a></header>
  <main class="pantry-screen">
    <div class="panel pan-hero">
      <div class="row" style="flex-wrap:nowrap;margin-bottom:12px">${can(40)}<div class="grow"><div class="h" style="margin:0">WHAT'S IN YOUR KITCHEN</div>
        <div class="pan-stats"><span><b>${list.length}</b> item${list.length === 1 ? '' : 's'}</span>${low.length ? `<span class="warn"><b>${low.length}</b> low</span>` : ''}</div></div></div>
      <form id="panForm" class="row" style="flex-wrap:nowrap" autocomplete="off"><input class="field grow" id="panAdd" placeholder="2 cans tomatoes, 500g flour, milk half…" enterkeyhint="done"><button class="btn" id="panAddBtn" type="button">ADD</button></form>
      ${quick.length ? `<div class="chips pan-quick">${quick.slice(0, 8).map((q) => `<button class="chip" data-pquick="${esc(q)}">+ ${esc(q)}</button>`).join('')}</div>` : ''}
    </div>
    ${low.length ? `<div class="panel pan-lowpanel"><div class="row" style="justify-content:space-between"><div class="h" style="margin:0;color:var(--accent2)">⚠ RUNNING LOW · ${low.length}</div><button class="btn alt pan-alllow" id="panLowAll">🛒 ADD ALL</button></div>
      <p class="small muted" style="margin-top:6px">${low.map((p) => esc(p.item)).join(', ')}</p></div>` : ''}
    ${groups.length ? groups.map((g) => `<div class="panel pan-aisle"><div class="h">${AISLE_ICON[g.a] || '📦'} ${esc(g.a.toUpperCase())} <span class="muted">· ${g.rows.length}</span></div><ul class="pan-list">${g.rows.map(row).join('')}</ul></div>`).join('')
      : `<div class="panel empty">${can(56)}<p style="margin-top:12px">Your pantry is empty.<br>Add what's in your kitchen. Cooking uses it up, the grocery list fills it back in, and <a href="#/fridge">What can I make?</a> knows what you have.</p></div>`}
    ${list.length ? '<p class="hint" style="text-align:center">Tap an amount to type it exactly. Finishing a recipe in cook mode can use things up.</p><a class="btn ghost block" href="#/fridge" style="text-align:center;text-decoration:none;margin-top:12px">🧊 WHAT CAN I MAKE WITH THIS?</a>' : ''}
  </main>`;
}

function commitEdit(ctx) {
  const el = document.getElementById('panEdit');
  if (!el) { editing = null; return; }
  const p = items(ctx.db).find((x) => x.key === el.dataset.key);
  const v = el.value.trim();
  editing = null;
  if (!p || !v) return;
  let line;
  if (/^[\d.,/ ]+$/.test(v)) line = `${v} ${p.unit === 'level' ? '' : p.unit} ${p.item}`;
  else if (LEVEL_RE.test(v) && !/\d/.test(v)) line = `${p.item} ${v}`;
  else line = `${v} ${p.item}`;
  const parsed = parseLine(line.replace(/\s+/g, ' '));
  if (!parsed) return;
  p.qty = round(parsed.qty, parsed.unit); p.unit = parsed.unit; p.updated = Date.now();
  ctx.save();
}

// Click handling for #/pantry. Returns true when it handled the click.
export async function pantryClick(t, d, ctx) {
  const { db } = ctx;
  const list = items(db);
  const find = (k) => list.find((p) => p.key === k);
  if (t.id === 'panAddBtn') return addFromInput(ctx), true;
  if (d.pquick) { const p = addToPantry(db, d.pquick); ctx.save(); if (p) ctx.toast(`🥫 ${p.item} added`); ctx.rerender(); return true; }
  if (d.pedit) { commitEdit(ctx); editing = d.pedit; ctx.rerender(); const el = document.getElementById('panEdit'); el?.focus(); el?.select(); return true; }
  if (d.pplus || d.pminus) {
    commitEdit(ctx);
    const p = find(d.pplus || d.pminus);
    if (!p) return true;
    const s = stepOf(p);
    const max = p.unit === 'level' ? 1 : Infinity;
    p.qty = round(Math.min(max, Math.max(0, p.qty + (d.pplus ? s : -s))), p.unit);
    p.updated = Date.now();
    ctx.save(); ctx.rerender(); return true;
  }
  if (d.pdel) {
    const p = find(d.pdel);
    db.pantryItems = list.filter((x) => x.key !== d.pdel);
    ctx.save(); ctx.rerender();
    if (p) actionToast(`Removed ${p.item}`, 'UNDO', () => { items(db).push(p); ctx.save(); ctx.rerender(); });
    return true;
  }
  if (d.plow) { const p = find(d.plow); const n = p ? addLowToList(ctx, [p]) : 0; ctx.toast(n ? `🛒 ${p.item} added to your list` : 'Already on your list'); return true; }
  if (t.id === 'panLowAll') { const n = addLowToList(ctx, list.filter(isLow)); ctx.toast(n ? `🛒 ${n} added to your list` : 'Already on your list'); return true; }
  if (editing && !t.closest('.pan-row')) { commitEdit(ctx); ctx.rerender(); return false; }
  return false;
}

function addFromInput(ctx) {
  const el = document.getElementById('panAdd');
  const v = el?.value.trim();
  if (!v) return;
  // "2 eggs, 500g flour" -> two items; "chicken, boneless" stays one
  const parts = v.split(/\s*[;\n]\s*|\s*,\s*(?=\d|a |an |half )/i).filter(Boolean);
  const added = parts.map((x) => addToPantry(ctx.db, x)).filter(Boolean);
  ctx.save();
  if (!added.length) return ctx.toast('Couldn’t read that, try “2 cans tomatoes”');
  ctx.toast(added.length === 1 ? `🥫 ${pantryLabel(added[0], ctx.db.prefs.system)}` : `🥫 ${added.length} items added`);
  ctx.rerender();
  document.getElementById('panAdd')?.focus();
}

// Enter in the quick-add box / amount box (forms submit, not click).
let lastCtx = null;
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'panForm' || !lastCtx) return;
  e.preventDefault();
  addFromInput(lastCtx);
});
document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'panEdit' || !lastCtx) return;
  if (e.key === 'Enter') { e.preventDefault(); commitEdit(lastCtx); lastCtx.rerender(); }
  if (e.key === 'Escape') { editing = null; lastCtx.rerender(); }
});
document.addEventListener('focusout', (e) => {
  if (e.target.id !== 'panEdit' || !lastCtx) return;
  // tapping a button inside the same row handles its own commit
  setTimeout(() => { if (editing && document.activeElement?.id !== 'panEdit') { commitEdit(lastCtx); lastCtx.rerender(); } }, 120);
});

