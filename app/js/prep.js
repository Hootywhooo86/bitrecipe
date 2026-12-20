// LEFTOVERS & MEAL PREP (#/prep)
//
// Leftovers: after cook mode, extra servings are logged as portions with a
// use-by date (3 days, 2 for fish). The prep screen counts them down with
// pixel warning colours, and you can eat, freeze, or have the AI chef turn
// them into a new dish.
//
// Batch prep: pick recipes and portions for the week. We scale them, build one
// combined prep plan (long hands-off jobs first, from the Track Map timers),
// add everything to the grocery list, drop the meals on the planner and log
// the boxes as leftovers (the ones past their fridge life go in the freezer).
//
// app.js passes its helpers in a ctx object `P`:
//   { db, session, save, rerender, toast, go, byId, runAI, addToList, planDays, signedIn, track }

import { esc, renderText } from './trackmap.js';
import { minutesText } from './units.js';
import { today } from './quests.js';
import { sprite, chef } from './sprites.js';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FISH = /\b(fish|salmon|tuna|cod|haddock|hake|prawns?|shrimps?|mackerel|trout|sardines?|anchov\w*|crab|lobster|mussels?|clams?|scallops?|squid|calamari|seafood|tilapia|halibut|pollock|sea ?bass|bream|monkfish|kipper)\b/i;

const at = (key) => new Date(key + 'T12:00:00');
const addDays = (key, n) => { const d = at(key); d.setDate(d.getDate() + n); return today(d); };
const addMonths = (key, n) => { const d = at(key); d.setMonth(d.getMonth() + n); return today(d); };
const daysLeft = (key) => Math.round((at(key) - at(today())) / 86400000);
const mon = (key) => at(key).toLocaleString('en', { month: 'short' });
const short = (key) => `${mon(key)} ${at(key).getDate()}`;
const dayName = (key) => DAY[at(key).getDay()];
const isFish = (r) => FISH.test([r.title, ...(r.ingredients || []).map((i) => i.item)].join(' '));
const fridgeDays = (fish) => (fish ? 2 : 3);
const uid = () => 'lo' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// ---------- pixel art: a takeaway tub (fridge) / frosty tub (freezer) ----------
const TUB = [
  '..OOOOOOOOOOOO..',
  '.OxXXXXXXXXXXXZO',
  '.OXXXXXXXXXXXZZO',
  'OOOOOOOOOOOOOOOO',
  '.OLWWWWWWWWWWMO.',
  '.OWWRRHRRRRWWMO.',
  '.OWRRRRRRDRRWMO.',
  '.OWWWWWWWWWWWMO.',
  '.OWWQQQQQQQWWMO.',
  '.OWWQOOOOOQWWMO.',
  '.OWWQQQQQQQWWMO.',
  '..OWWWWWWWWWMO..',
  '..OMMMMMMMMMMO..',
  '...OOOOOOOOOO...',
];
const paint = (map) => [TUB.map((row) => [...row].map((c) => map[c] || c).join(''))];
const tub = (frozen = false, size = 34) => sprite(paint(frozen ? { X: 'A', x: 'L', Z: 'a', Q: 'A', R: 'A', H: 'L', D: 'a' } : { X: 'R', x: 'H', Z: 'D', Q: 'Y' }), { size, cls: 'tub' });

// ---------- data ----------
function list(P) {
  const db = P.db;
  if (!Array.isArray(db.leftovers)) db.leftovers = [];
  return db.leftovers;
}
function prefs(P) {
  const db = P.db;
  db.prep ||= {};
  db.prep.eaters ||= 2;
  db.prep.batch ||= { picks: {}, meals: 'dinner', start: 0 };
  return db.prep;
}

// Log portions of a recipe. Returns the new entry.
export function logLeftover(P, r, portions, { made = today(), from = 'cook', frozen = false } = {}) {
  const fish = isFish(r);
  const e = { id: uid(), rid: r.id, title: r.title, portions, made, useBy: frozen ? addMonths(made, 3) : addDays(made, fridgeDays(fish)), fish, frozen, from, at: Date.now() };
  list(P).unshift(e);
  return e;
}

// Chip: "EAT BY TUE" with a status class used for the pixel warning colours.
function status(e) {
  const n = daysLeft(e.useBy);
  if (e.frozen) return { cls: n < 0 ? 'past' : n <= 7 ? 'soon' : 'ice', text: n < 0 ? 'PAST ITS BEST' : `USE BY ${short(e.useBy).toUpperCase()}`, sub: n < 0 ? 'check it' : n <= 31 ? `${n} days` : `${Math.round(n / 30)} months` };
  if (n < 0) return { cls: 'past', text: 'PAST DATE', sub: `was ${dayName(e.useBy)} · check it` };
  if (n === 0) return { cls: 'today', text: 'EAT TODAY!', sub: 'last day' };
  if (n === 1) return { cls: 'soon', text: 'EAT BY TOMORROW', sub: '1 day left' };
  return { cls: 'ok', text: `EAT BY ${(n <= 6 ? dayName(e.useBy) : short(e.useBy)).toUpperCase()}`, sub: `${n} days left` };
}

const portionsText = (n) => `${n} portion${n === 1 ? '' : 's'}`;

function loRow(e, P) {
  const s = status(e);
  const busy = P.session.aiBusy && P.session.prepAI === e.id;
  return `<div class="lo-card ${s.cls}${e.frozen ? ' frozen' : ''}">
    <div class="lo-top">${tub(e.frozen)}
      <div class="grow"><div class="lo-name"><b>${portionsText(e.portions)}</b> of ${esc(e.title)}</div>
        <div class="small muted">${e.frozen ? `frozen ${short(e.frozenAt || e.made)}` : `made ${short(e.made)}`}${e.from === 'batch' ? ' · meal prep' : ''}${e.fish ? ' · fish' : ''}</div></div>
      <button class="lo-x" data-p="toss" data-pid="${esc(e.id)}" aria-label="Throw away">✕</button>
    </div>
    <div class="lo-chiprow"><span class="lo-chip ${s.cls}">${s.cls === 'today' || s.cls === 'past' ? '⚠ ' : e.frozen ? '❄ ' : '⏳ '}${esc(s.text)}</span><span class="small muted">${esc(s.sub)}</span></div>
    <div class="lo-acts">
      <button class="btn ghost" data-p="ate" data-pid="${esc(e.id)}">🍽 ATE ONE</button>
      ${e.frozen ? `<button class="btn ghost" data-p="thaw" data-pid="${esc(e.id)}">💧 THAW</button>` : `<button class="btn ghost" data-p="freeze" data-pid="${esc(e.id)}">❄ FROZE IT</button>`}
      <button class="btn ai" data-p="remix" data-pid="${esc(e.id)}" ${P.session.aiBusy ? 'disabled' : ''}>${busy ? '✨ COOKING…' : '✨ NEW DISH'}</button>
    </div>
  </div>`;
}

// ---------- batch planning ----------
function picked(P) {
  const b = prefs(P).batch;
  return Object.entries(b.picks).map(([rid, n]) => ({ r: P.byId(rid), n })).filter((x) => x.r);
}
const startKey = (P) => addDays(today(), prefs(P).batch.start || 0);

// Spread the meals over the 7 days after prep day, round-robin by recipe.
export function schedule(P) {
  const pr = prefs(P);
  const eaters = pr.eaters;
  const meals = pr.batch.meals === 'both' ? ['lunch', 'dinner'] : [pr.batch.meals];
  const start = startKey(P);
  const slots = [];
  for (let k = 0; k < 7; k++) for (const m of meals) slots.push({ key: addDays(start, k), meal: m });
  const picks = picked(P).map((p) => ({ ...p, fish: isFish(p.r), meals: Math.max(1, Math.floor(p.n / eaters)), used: 0, fridge: 0, freezer: 0 }));
  let i = 0;
  for (const s of slots) {
    const open = picks.filter((p) => p.used < p.meals);
    if (!open.length) break;
    const p = open[i++ % open.length];
    p.used++;
    s.rid = p.r.id; s.title = p.r.title;
    s.frozen = daysLeft(s.key) - daysLeft(start) > fridgeDays(p.fish);
    if (s.frozen) p.freezer += eaters; else p.fridge += eaters;
  }
  for (const p of picks) p.fridge += Math.max(0, p.n - p.used * eaters); // spare portions stay in the fridge
  return { slots: slots.filter((s) => s.rid), picks, start, eaters };
}

// One combined prep plan: long hands-off jobs start first, quick active jobs fill the gaps.
export function prepPlan(P) {
  const db = P.db;
  const qs = picked(P).map(({ r, n }, k) => ({ r, k, i: 0, free: 0, ctx: { factor: n / r.servings, system: db.prefs?.system || 'orig', done: new Set(), servings: n } }));
  const handsOff = (s) => !!s.timer && (s.wait || s.timer.min >= 10);
  const offLeft = (q) => q.r.steps.slice(q.i).reduce((a, s) => a + (handsOff(s) ? s.timer.min : 0), 0);
  const out = [];
  let now = 0;
  let guard = 0;
  while (qs.some((q) => q.i < q.r.steps.length) && guard++ < 500) {
    const ready = qs.filter((q) => q.i < q.r.steps.length && q.free <= now);
    if (!ready.length) {
      const next = Math.min(...qs.filter((q) => q.i < q.r.steps.length).map((q) => q.free));
      out.push({ wait: next - now, at: now });
      now = next;
      continue;
    }
    ready.sort((a, b) => offLeft(b) - offLeft(a) || (b.r.steps.length - b.i) - (a.r.steps.length - a.i));
    const q = ready[0];
    const s = q.r.steps[q.i++];
    const off = handsOff(s);
    out.push({ q, s, at: now, off });
    if (off) { q.free = now + Math.max(1, s.timer.min); now += 2; } else { now += s.timer?.min || 5; q.free = now; }
  }
  const end = Math.max(now, ...qs.map((q) => q.free));
  return { tasks: out, total: end, qs };
}
const clock = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;

function batchPanel(P) {
  const db = P.db;
  const pr = prefs(P);
  const b = pr.batch;
  const picks = picked(P);
  const mine = [...db.recipes].sort((a, c) => a.title.localeCompare(c.title));
  const sch = picks.length ? schedule(P) : null;
  const starts = Array.from({ length: 7 }, (_, k) => { const key = addDays(today(), k); return [k, k === 0 ? 'Today' : `${dayName(key)} ${at(key).getDate()}`]; });
  return `
    <div class="panel prep-batch">
      <div class="h">📦 BATCH PREP · PICK YOUR RECIPES</div>
      <div class="chips">${mine.map((r) => `<button class="tchip${b.picks[r.id] ? ' on' : ''}" data-p="pick" data-pid="${esc(r.id)}">${b.picks[r.id] ? '✓ ' : '+ '}${esc(r.title)}</button>`).join('')}</div>
      ${picks.length ? `<div class="bp-list">${picks.map(({ r, n }, k) => `<div class="bp-row">
          <span class="tag lane-${(k % 3) + 1}">${String.fromCharCode(65 + k)}</span>
          <div class="grow"><b>${esc(r.title)}</b><div class="small muted">×${+(n / r.servings).toFixed(2)} of the recipe${isFish(r) ? ' · fish keeps 2 days' : ''}</div></div>
          <div class="stepper"><button data-p="por" data-pid="${esc(r.id)}" data-pv="-1" aria-label="Fewer portions">−</button><b>${n}</b><button data-p="por" data-pid="${esc(r.id)}" data-pv="1" aria-label="More portions">+</button></div>
        </div>`).join('')}</div>` : '<p class="small muted" style="margin-top:10px">Tap recipes above to batch-cook them. Two or three is the sweet spot.</p>'}
    </div>
    ${picks.length ? `<div class="panel">
      <div class="h">🗓 THE WEEK</div>
      <div class="bp-set"><label class="lbl">Eating per meal</label><div class="stepper"><button data-p="eat" data-pv="-1" aria-label="Fewer people">−</button><b>${pr.eaters}</b><button data-p="eat" data-pv="1" aria-label="More people">+</button></div></div>
      <label class="lbl">Boxes for</label>
      <div class="chips" style="margin-bottom:10px">${[['lunch', '🥪 LUNCHES'], ['dinner', '🍝 DINNERS'], ['both', 'BOTH']].map(([k, l]) => `<button class="tchip${b.meals === k ? ' on' : ''}" data-p="meals" data-pv="${k}">${l}</button>`).join('')}</div>
      <label class="lbl">Prep day</label>
      <div class="chips" style="margin-bottom:12px">${starts.map(([k, l]) => `<button class="tchip${(b.start || 0) === k ? ' on' : ''}" data-p="start" data-pv="${k}">${esc(l)}</button>`).join('')}</div>
      <div class="bp-week">${weekGrid(sch)}</div>
      <p class="hint">${sch.picks.map((p) => `${esc(p.r.title)}: ${p.fridge} in the fridge${p.freezer ? `, ${p.freezer} to freeze` : ''}`).join(' · ')}. ❄ boxes go in the freezer on prep day; thaw them the night before.</p>
      <div class="row" style="margin-top:12px"><button class="btn alt grow" data-p="bList">🛒 ADD ALL TO LIST</button><button class="btn good grow" data-p="bPlan">📅 PLAN IT + LOG BOXES</button></div>
    </div>
    ${planPanel(P)}` : ''}`;
}

function weekGrid(sch) {
  const days = [];
  for (const s of sch.slots) { let d = days.find((x) => x.key === s.key); if (!d) days.push(d = { key: s.key, slots: [] }); d.slots.push(s); }
  const idx = new Map(sch.picks.map((p, k) => [p.r.id, k]));
  return days.map((d) => `<div class="bp-day"><b class="px">${dayName(d.key).toUpperCase()} ${at(d.key).getDate()}</b><div class="grow">${d.slots.map((s) => `<span class="bp-slot lane-${(idx.get(s.rid) % 3) + 1}${s.frozen ? ' ice' : ''}"><i>${s.meal === 'lunch' ? 'L' : 'D'}</i>${esc(s.title)}${s.frozen ? ' ❄' : ''}</span>`).join('')}</div></div>`).join('') || '<p class="small muted">Add more portions to fill a meal.</p>';
}

function planPanel(P) {
  const { tasks, total, qs } = prepPlan(P);
  if (!tasks.length) return '';
  return `<div class="panel prep-plan">
    <div class="h">⚡ PREP PLAN · ABOUT ${esc(minutesText(Math.ceil(total / 5) * 5).toUpperCase())}</div>
    <p class="small muted" style="margin-bottom:10px">One run through all ${qs.length} recipes, scaled. Long hands-off jobs start first; the quick jobs fill the gaps.</p>
    <ol class="pp">${tasks.map((t) => t.wait ? `<li class="pp-wait"><span class="pp-t px">${clock(t.at)}</span><span class="grow small muted">☕ Nothing to do for ${esc(minutesText(t.wait))}. Wash up as you go.</span></li>`
      : `<li class="${t.off ? 'off' : ''}"><span class="pp-t px">${clock(t.at)}</span><span class="tag lane-${(t.q.k % 3) + 1}">${String.fromCharCode(65 + t.q.k)}</span>
        <span class="grow">${renderText(t.s.text, t.q.r, t.q.ctx)}${t.s.timer ? ` <span class="pill${t.off ? ' off' : ' timer'}">⏱ ${esc(minutesText(t.s.timer.min))}${t.off ? ' hands-off · meanwhile ↓' : ''}</span>` : ''}</span></li>`).join('')}</ol>
  </div>`;
}

// ---------- view ----------
export function prepView(P) {
  const db = P.db;
  const s = P.session;
  const all = list(P);
  const fridge = all.filter((e) => !e.frozen).sort((a, b) => a.useBy.localeCompare(b.useBy));
  const freezer = all.filter((e) => e.frozen).sort((a, b) => a.useBy.localeCompare(b.useBy));
  const urgent = fridge.filter((e) => daysLeft(e.useBy) <= 1).length;
  const tab = s.prepTab || 'left';
  const mine = [...db.recipes].sort((a, b) => a.title.localeCompare(b.title));
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">🥡 LEFTOVERS &amp; PREP</div></header>
  <main class="prep">
    <div class="seg-ctl prep-tabs" role="tablist">
      <button role="tab" aria-selected="${tab === 'left'}" class="${tab === 'left' ? 'on' : ''}" data-p="tab" data-pv="left">🥡 LEFTOVERS${fridge.length ? ` <i class="${urgent ? 'hot' : ''}">${fridge.length}</i>` : ''}</button>
      <button role="tab" aria-selected="${tab === 'batch'}" class="${tab === 'batch' ? 'on' : ''}" data-p="tab" data-pv="batch">📦 MEAL PREP</button>
    </div>
    ${tab === 'left' ? `
      ${s.prepAI && s.aiBusy ? `<div class="loading">${chef(56)}<div class="loadbar"><i></i></div><span class="px small">REMIXING YOUR LEFTOVERS</span></div>` : ''}
      ${s.prepAI && s.aiError ? `<div class="flag bad">${esc(s.aiError)}</div>` : ''}
      <div class="h">IN THE FRIDGE · ${fridge.reduce((a, e) => a + e.portions, 0)} PORTIONS</div>
      ${fridge.length ? fridge.map((e) => loRow(e, P)).join('') : `<div class="panel empty">${tub(false, 56)}<p style="margin-top:10px">No leftovers. Cook more servings than you eat and bitrecipe logs the rest when you finish.</p></div>`}
      <div class="h">❄ IN THE FREEZER · ${freezer.reduce((a, e) => a + e.portions, 0)}</div>
      ${freezer.length ? freezer.map((e) => loRow(e, P)).join('') : '<p class="small muted" style="margin:-4px 0 18px">Nothing frozen. Tap ❄ FROZE IT on a leftover and it keeps for 3 months.</p>'}
      <details class="panel lo-add"${s.prepAdd ? ' open' : ''}><summary class="px">+ LOG LEFTOVERS BY HAND</summary>
        <div class="row" style="margin-top:10px"><select class="field grow" id="loRecipe">${mine.map((r) => `<option value="${esc(r.id)}">${esc(r.title)}</option>`).join('')}</select>
        <div class="stepper"><button data-p="addN" data-pv="-1" aria-label="Fewer">−</button><b>${s.prepAddN || 2}</b><button data-p="addN" data-pv="1" aria-label="More">+</button></div></div>
        <button class="btn alt block" style="margin-top:10px" data-p="addLo">🥡 LOG ${portionsText(s.prepAddN || 2).toUpperCase()}</button>
      </details>` : batchPanel(P)}
  </main>`;
}

// ---------- clicks on #/prep (returns true when handled) ----------
export function prepClick(t, P) {
  const a = t.dataset?.p;
  if (!a) return false;
  const { db, session: s } = P;
  const pr = prefs(P);
  const all = list(P);
  const e = all.find((x) => x.id === t.dataset.pid);
  const v = t.dataset.pv;
  const done = (msg) => { if (msg) P.toast(msg); P.save(); P.rerender(); return true; };

  if (a === 'tab') { s.prepTab = v; P.rerender(); return true; }
  if (a === 'ate' && e) {
    e.portions--;
    db.stats ||= {}; db.stats.leftoversEaten = (db.stats.leftoversEaten || 0) + 1;
    if (e.portions <= 0) { all.splice(all.indexOf(e), 1); return done(`🍽 All gone: ${e.title}. Nothing wasted!`); }
    return done(`🍽 Yum. ${portionsText(e.portions)} left`);
  }
  if (a === 'freeze' && e) { e.frozen = true; e.frozenAt = today(); e.useBy = addMonths(today(), 3); return done(`❄ Frozen. Use by ${short(e.useBy)}`); }
  if (a === 'thaw' && e) { e.frozen = false; e.made = today(); e.useBy = addDays(today(), 1 + (e.fish ? 0 : 1)); return done(`💧 Thawing. Eat by ${dayName(e.useBy)}`); }
  if (a === 'toss' && e) { if (!confirm(`Throw away ${portionsText(e.portions)} of ${e.title}?`)) return true; all.splice(all.indexOf(e), 1); return done('Tossed'); }
  if (a === 'remix' && e) {
    if (!P.signedIn()) { P.toast('Sign in to your 128bit account to use the AI chef'); P.go('#/settings'); return true; }
    db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false };
    s.prepAI = e.id;
    const r = P.byId(e.rid);
    const what = r ? `${r.title} (made with ${r.ingredients.slice(0, 8).map((i) => i.item).join(', ')})` : e.title;
    P.runAI({ prompt: `I have ${portionsText(e.portions)} of leftover, already-cooked ${what}. Invent a brand-new, different dish that uses these leftovers as the MAIN ingredient: transform them (for example fritters, a bake, stuffed wraps, a soup, fried rice, a pie or hash), don't just reheat them. List "leftover ${e.title}" as the first ingredient with qty ${e.portions} and unit "portions". The leftovers are already cooked, so keep it quick and only heat them through. Give it a fun new name.` }).finally?.(() => { if (location.hash === '#/prep') P.rerender(); });
    return true;
  }
  if (a === 'addN') { s.prepAdd = true; s.prepAddN = Math.max(1, Math.min(20, (s.prepAddN || 2) + +v)); P.rerender(); return true; }
  if (a === 'addLo') {
    const r = P.byId(document.getElementById('loRecipe')?.value);
    if (!r) return true;
    const le = logLeftover(P, r, s.prepAddN || 2);
    s.prepAdd = false;
    return done(`🥡 Logged ${portionsText(le.portions)} · eat by ${dayName(le.useBy)}`);
  }
  // batch prep
  const b = pr.batch;
  if (a === 'pick') { const r = P.byId(t.dataset.pid); if (b.picks[t.dataset.pid]) delete b.picks[t.dataset.pid]; else if (r) b.picks[r.id] = Math.max(pr.eaters, r.servings || 4); return done(); }
  if (a === 'por') { const id = t.dataset.pid; b.picks[id] = Math.max(1, Math.min(60, (b.picks[id] || 1) + +v)); return done(); }
  if (a === 'eat') { pr.eaters = Math.max(1, Math.min(12, pr.eaters + +v)); return done(); }
  if (a === 'meals') { b.meals = v; return done(); }
  if (a === 'start') { b.start = +v; return done(); }
  if (a === 'bList') {
    const picks = picked(P);
    for (const { r, n } of picks) P.addToList(r, [], n, true);
    return done(`🛒 Added ${picks.length} recipe${picks.length === 1 ? '' : 's'} (${picks.reduce((x, p) => x + p.n, 0)} portions) to your list`);
  }
  if (a === 'bPlan') {
    const sch = schedule(P);
    const sig = JSON.stringify([sch.start, b.picks, pr.eaters, b.meals]);
    if (b.logged === sig && !confirm('This prep is already on your plan. Add it again?')) return true;
    const days = P.planDays();
    for (const sl of sch.slots) { const l = (days[sl.key] ||= []); if (!l.includes(sl.rid)) l.push(sl.rid); }
    for (const p of sch.picks) {
      if (p.fridge) logLeftover(P, p.r, p.fridge, { made: sch.start, from: 'batch' });
      if (p.freezer) logLeftover(P, p.r, p.freezer, { made: sch.start, from: 'batch', frozen: true }).frozenAt = sch.start;
    }
    b.logged = sig;
    P.track?.('plan');
    const fz = sch.picks.reduce((x, p) => x + p.freezer, 0);
    return done(`📅 ${sch.slots.length} meals planned · ${sch.picks.reduce((x, p) => x + p.fridge, 0)} boxes in the fridge${fz ? `, ${fz} to freeze` : ''}`);
  }
  return false;
}

// ---------- cook-mode finish: "Leftovers?" ----------
export function cookLeftoverPanel(r, servings, P) {
  const c = P.session.cook;
  if (!c) return '';
  const eaters0 = prefs(P).eaters;
  if (!c.lo && servings <= eaters0) return '';
  c.lo ||= { eat: eaters0 };
  const left = Math.max(0, servings - c.lo.eat);
  const useBy = addDays(today(), fridgeDays(isFish(r)));
  if (c.lo.logged) return `<div class="lo-cook done">${tub(false, 28)}<span class="grow">✓ Saved <b>${portionsText(c.lo.logged)}</b> of ${esc(r.title)} · eat by ${dayName(useBy)}</span><button class="pill" data-lo="undo">UNDO</button></div>`;
  return `<div class="lo-cook">
    <div class="h" style="margin-bottom:6px">🥡 LEFTOVERS?</div>
    <p class="small">You cooked <b>${servings}</b> ${esc(r.servingsLabel || 'servings')}. How many are eating now?</p>
    <div class="row lo-cook-row"><div class="stepper"><button data-lo="-1" aria-label="Fewer people">−</button><b>${c.lo.eat}</b><button data-lo="1" aria-label="More people">+</button></div><span class="small muted">→ ${portionsText(left)} left</span></div>
    <button class="btn alt block" data-lo="log" ${left ? '' : 'disabled'}>${left ? `🥡 SAVE ${portionsText(left).toUpperCase()} · EAT BY ${dayName(useBy).toUpperCase()}` : 'NO LEFTOVERS'}</button>
  </div>`;
}
export function cookLeftoverClick(t, r, servings, P) {
  const c = P.session.cook;
  const v = t.dataset.lo;
  if (!c?.lo) return;
  if (v === 'log') {
    const n = Math.max(0, servings - c.lo.eat);
    if (!n) return;
    const e = logLeftover(P, r, n);
    c.lo.logged = n; c.lo.id = e.id;
    prefs(P).eaters = c.lo.eat;
    P.save(); P.toast(`🥡 ${portionsText(n)} in the fridge · see 🥡 Leftovers & prep`);
  } else if (v === 'undo') {
    const all = list(P); const i = all.findIndex((x) => x.id === c.lo.id);
    if (i >= 0) all.splice(i, 1);
    c.lo.logged = 0; P.save();
  } else c.lo.eat = Math.max(1, Math.min(servings, c.lo.eat + +v));
}
