// COOK TOGETHER: a live cooking session shared through a family cookbook.
//
// The server only stores JSON items per book, so a session is one item,
// "__cook_<CODE>", holding a recipe snapshot plus who has which track and
// which steps are done. Every phone pushes the whole item on each change and
// polls it every 4 s while the screen is open; merge() makes those copies
// agree (done ticks are a union, claims/timers: newest per field wins).
//
// app.js only wires this in: initTogether(ctx), the #/together route,
// one click line (data-tg), the recipe button and the home banner.

import { api, signedIn } from './account.js';

export const PREFIX = '__cook_';
const TTL = 6 * 3600e3; // a session ends by itself after 6 h
const POLL = 4000;
const XP_TOGETHER = 60;

let c = null; // ctx from app.js: db, save, toast, go, rerender, esc, award, celebrate, renderText, laneName, startTimer
const st = { data: null, busy: false, pushT: null, lobbyAt: 0 };

const db = () => c.db;
const esc = (s) => c.esc(s);
const T = () => { db().together ||= { mine: null, celebrated: {} }; db().together.celebrated ||= {}; return db().together; };
const books = () => db().family?.books || [];
const bookName = (id) => books().find((b) => b.id === id)?.name || 'family cookbook';
const onScreen = () => location.hash.startsWith('#/together');
const me = () => db().family?.name || 'Me';
const isTyping = () => document.activeElement?.matches?.('input, textarea, select');

// ---------- data ----------
const isDone = (d, id) => !!d.done?.[id] && (d.doneAt?.[id] || 0) > (d.undo?.[id] || 0);
const expired = (d) => Date.now() - (d.started || 0) > TTL;
const live = (d) => d && !d.ended && !expired(d);
const allDone = (d) => d.recipe.steps.every((s) => isDone(d, s.id));
const lanesOf = (d) => { const o = []; for (const s of d.recipe.steps) if (!o.includes(s.lane)) o.push(s.lane); for (const l of d.recipe.lanes) if (!o.includes(l.id)) o.push(l.id); return o; };
const laneK = (d, id) => lanesOf(d).indexOf(id) + 1;
const myLanes = (d) => lanesOf(d).filter((l) => d.claims?.[l] === me());
const lname = (d, id) => c.laneName(d.recipe, id);

// Order-independent JSON, to tell whether two copies really differ.
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));

// Two copies of a session -> one. Never loses a tick.
export function merge(a, b) {
  if (!a) return b; if (!b) return a;
  const out = { ...((b.updated || 0) > (a.updated || 0) ? { ...a, ...b } : { ...b, ...a }) };
  const maxMap = (x = {}, y = {}) => { const o = { ...x }; for (const [k, v] of Object.entries(y)) o[k] = Math.max(o[k] || 0, v || 0); return o; };
  out.doneAt = maxMap(a.doneAt, b.doneAt);
  out.undo = maxMap(a.undo, b.undo);
  out.done = {};
  for (const k of Object.keys(out.doneAt)) out.done[k] = (a.doneAt?.[k] || 0) >= (b.doneAt?.[k] || 0) ? (a.done?.[k] ?? b.done?.[k]) : (b.done?.[k] ?? a.done?.[k]);
  out.ct = maxMap(a.ct, b.ct);
  out.claims = {};
  for (const k of new Set([...Object.keys(a.claims || {}), ...Object.keys(b.claims || {})])) out.claims[k] = (a.ct?.[k] || 0) >= (b.ct?.[k] || 0) ? (a.claims?.[k] ?? b.claims?.[k]) : (b.claims?.[k] ?? a.claims?.[k]);
  out.timers = { ...(a.timers || {}) };
  for (const [k, v] of Object.entries(b.timers || {})) if (!out.timers[k] || (v.t || 0) > (out.timers[k].t || 0)) out.timers[k] = v;
  out.people = maxMap(a.people, b.people);
  out.ended = Math.max(a.ended || 0, b.ended || 0);
  out.endedBy = (a.ended || 0) >= (b.ended || 0) ? a.endedBy : b.endedBy;
  out.updated = Math.max(a.updated || 0, b.updated || 0);
  return out;
}

// ---------- server ----------
const itemId = (code) => PREFIX + code;
async function pushItem(d) {
  await api('rpc/bitrecipe_book_push', { method: 'POST', body: { b: d.book, my_name: me(), items: [{ id: itemId(d.code), data: d, modified: Date.now() }] } });
}
const cacheRow = (bookId, row) => {
  const f = db().family; if (!f) return;
  f.recipes ||= {}; f.recipes[bookId] ||= {};
  if (row.deleted) delete f.recipes[bookId][row.id];
  else f.recipes[bookId][row.id] = { data: { ...row.data, _updated: Date.parse(row.updated_at) || Date.now() }, by: row.added_name };
};
async function fetchOne(bookId, code) {
  const rows = await api(`bitrecipe_book_recipes?select=id,data,deleted,added_name,updated_at&book_id=eq.${bookId}&id=eq.${encodeURIComponent(itemId(code))}`);
  const row = rows?.[0];
  if (row) cacheRow(bookId, row);
  return row ? (row.deleted ? null : clean(row.data)) : null;
}
// Every session in every book (for the lobby and the home banner).
async function fetchAll() {
  for (const b of books()) {
    const rows = await api(`bitrecipe_book_recipes?select=id,data,deleted,added_name,updated_at&book_id=eq.${b.id}&id=like.${encodeURIComponent(PREFIX)}*&order=updated_at.desc&limit=20`);
    for (const row of rows || []) cacheRow(b.id, row);
  }
}
const clean = (d) => { if (!d) return d; const { _updated, ...rest } = d; return rest; };

// Sessions this phone knows about (from family pulls / lobby checks).
export function sessions() {
  const out = [];
  const f = db().family;
  for (const b of books()) for (const [id, it] of Object.entries(f?.recipes?.[b.id] || {})) {
    if (!id.startsWith(PREFIX) || !it?.data?.recipe) continue;
    out.push({ ...clean(it.data), book: b.id });
  }
  return out.sort((x, y) => (y.started || 0) - (x.started || 0));
}
const current = () => {
  const m = T().mine;
  if (!m) return null;
  if (st.data && st.data.code === m.code) return st.data;
  const cached = sessions().find((s) => s.code === m.code && s.book === m.book);
  if (cached) st.data = cached;
  return cached || null;
};

// Local change: apply, show, then push (after merging the newest server copy).
function change(fn) {
  const d = current();
  if (!d) return;
  fn(d);
  d.updated = Date.now();
  cacheRow(d.book, { id: itemId(d.code), data: d, updated_at: new Date().toISOString() });
  c.save();
  checkFinished(d);
  c.rerender();
  clearTimeout(st.pushT);
  st.pushT = setTimeout(sync, 150);
}

// Pull the server copy, merge, push if we know something it doesn't.
async function sync() {
  const m = T().mine;
  if (!m || !signedIn()) return;
  if (st.busy) { st.again = true; return; }
  st.busy = true; st.again = false;
  try {
    const remote = await fetchOne(m.book, m.code);
    const local = current();
    if (!remote && !local) { T().mine = null; st.data = null; c.save(); c.toast('That cooking session has ended'); if (onScreen()) c.rerender(); return; }
    const merged = merge(local, remote);
    const before = canon(local);
    st.data = merged;
    checkFinished(merged);
    if (canon(merged) !== canon(remote)) await pushItem(merged);
    cacheRow(merged.book, { id: itemId(merged.code), data: merged, updated_at: new Date().toISOString() });
    c.save();
    if (onScreen() && canon(merged) !== before && !isTyping()) c.rerender();
    st.offline = false;
  } catch (e) {
    if (onScreen() && !st.offline) c.toast(e.message);
    st.offline = true;
  } finally {
    st.busy = false;
    if (st.again) setTimeout(sync, 50);
  }
}

async function lobby(force = false) {
  if (!signedIn() || !books().length || (!force && Date.now() - st.lobbyAt < POLL - 500)) return;
  st.lobbyAt = Date.now();
  const before = canon(sessions().map((s) => [s.code, s.ended, s.updated]));
  try { await fetchAll(); } catch { return; }
  c.save();
  if (canon(sessions().map((s) => [s.code, s.ended, s.updated])) !== before && !isTyping()) c.rerender();
}

function checkFinished(d) {
  if (!d || T().celebrated[d.code]) return;
  if (!allDone(d) && !(d.ended && d.endedBy === 'finished')) return;
  if (!d.ended) { d.ended = Date.now(); d.endedBy = 'finished'; }
  T().celebrated[d.code] = Date.now();
  c.save();
  if (!(d.people || {})[me()] && !myLanes(d).length) return; // we never joined
  c.celebrate('COOKED TOGETHER!', `${d.recipe.title} · +${XP_TOGETHER} XP`, true);
  c.award(XP_TOGETHER, 'together');
}

// ---------- actions ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

function askName() {
  if (db().family?.name) return true;
  const n = (prompt('What should your family call you? (e.g. Mum, Dad, Sam)', '') || '').trim().slice(0, 40);
  if (!n) return false;
  db().family.name = n;
  c.save();
  return true;
}

async function start(r) {
  if (!r) return;
  if (!signedIn() || !books().length) { c.toast('Sign in and join a family cookbook first (Settings ⚙)'); return c.go('#/settings'); }
  if (!askName()) return;
  const book = r._book && books().some((b) => b.id === r._book) ? r._book : books()[0].id;
  const recipe = structuredClone(r);
  for (const k of ['photo', 'image', 'importDebug', 'notes', 'needsReview', 'reviewFlags', '_shared', '_book', '_bookName', '_by', '_updated']) delete recipe[k];
  const now = Date.now();
  const servings = c.ctxFor ? c.ctxFor(r).servings : r.servings;
  const d = { kind: 'together', code: newCode(), book, host: me(), recipe, servings, started: now, updated: now, claims: {}, ct: {}, done: {}, doneAt: {}, undo: {}, timers: {}, people: { [me()]: now }, ended: 0 };
  st.data = d;
  T().mine = { book, code: d.code };
  cacheRow(book, { id: itemId(d.code), data: d, updated_at: new Date().toISOString() });
  c.save();
  c.go('#/together');
  try { await pushItem(d); c.toast(`👪 Session ${d.code} is live in ${bookName(book)}`); } catch (e) { c.toast(e.message); }
}

async function join(book, code) {
  if (!askName()) return;
  T().mine = { book, code };
  st.data = null;
  c.save();
  const d = current();
  if (d) change((x) => { x.people = { ...(x.people || {}), [me()]: Date.now() }; });
  if (!onScreen()) c.go('#/together'); else c.rerender();
  await sync();
  if (current() && !(current().people || {})[me()]) change((x) => { x.people = { ...(x.people || {}), [me()]: Date.now() }; });
}

function leave() {
  T().mine = null; st.data = null; c.save(); c.rerender();
}

function share(d) {
  const text = `👪 I’m cooking ${d.recipe.title} in bitrecipe — come help! Open bitrecipe › Cook together and join code ${d.code} (${bookName(d.book)}).`;
  if (navigator.share) navigator.share({ title: 'Cook together', text }).catch(() => {});
  else navigator.clipboard?.writeText(text).then(() => c.toast('Invite copied'), () => c.toast(text));
}

// One click line in app.js sends every [data-tg] button here.
export function togetherClick(t, r) {
  const a = t.dataset.tg, arg = t.dataset.arg || '';
  const d = current();
  if (a === 'start') return start(r);
  if (a === 'open') { const [book, code] = arg.split('|'); return T().mine?.code === code ? c.go('#/together') : join(book, code); }
  if (a === 'code') {
    const code = (document.getElementById('tgCode')?.value || '').trim().toUpperCase();
    if (!code) return c.toast('Type the 4-letter code');
    const hit = sessions().find((s) => s.code === code && live(s));
    if (hit) return join(hit.book, code);
    return lobby(true).then(() => { const h = sessions().find((s) => s.code === code && live(s)); h ? join(h.book, code) : c.toast(`No live session ${code} in your family cookbooks`); });
  }
  if (!d) return;
  if (a === 'claim') return change((x) => { x.claims[arg] = me(); x.ct[arg] = Date.now(); x.people = { ...(x.people || {}), [me()]: Date.now() }; });
  if (a === 'drop') return change((x) => { if (x.claims[arg] === me()) { x.claims[arg] = ''; x.ct[arg] = Date.now(); } });
  if (a === 'tick') return change((x) => { x.done[arg] = me(); x.doneAt[arg] = Date.now(); });
  if (a === 'undo') return change((x) => { x.undo[arg] = Date.now(); });
  if (a === 'timer') {
    const s = d.recipe.steps.find((x) => x.id === arg);
    if (!s?.timer) return;
    c.startTimer?.(d.recipe, s.id);
    return change((x) => { x.timers[arg] = { end: Date.now() + s.timer.min * 60000, by: me(), label: s.timer.label, t: Date.now() }; });
  }
  if (a === 'invite') return share(d);
  if (a === 'end') { if (!confirm('End this session for everyone?')) return; return change((x) => { x.ended = Date.now(); x.endedBy = 'stopped'; }); }
  if (a === 'leave') return leave();
}

// ---------- views ----------
const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const laneSteps = (d, l) => d.recipe.steps.filter((s) => s.lane === l);
// Lanes that must finish (up to this step) before it can start.
const blockers = (d, s) => {
  const i = d.recipe.steps.indexOf(s);
  return (s.merges || []).filter((m) => d.recipe.steps.some((x, j) => j < i && x.lane === m && !isDone(d, x.id)));
};
const pixRail = (d, l) => `<span class="tg-dots">${laneSteps(d, l).map((s, j, arr) => {
  const cur = !isDone(d, s.id) && arr.slice(0, j).every((x) => isDone(d, x.id));
  return `<i class="${isDone(d, s.id) ? 'on' : cur ? 'cur' : ''}"></i>`;
}).join('')}</span>`;
const timerChip = (tm) => tm && tm.end > Date.now() - 60000 ? `<span class="pill timer tg-tm" data-tgend="${tm.end}">⏱ ${esc(tm.label)} <b>${mmss(tm.end - Date.now())}</b></span>` : '';

function railRow(d, l, mine) {
  const who = d.claims?.[l] || '';
  const steps = laneSteps(d, l);
  const n = steps.filter((s) => isDone(d, s.id)).length;
  const cur = steps.find((s) => !isDone(d, s.id));
  const k = laneK(d, l);
  const tm = cur && d.timers?.[cur.id];
  const label = !steps.length ? 'no steps' : n === steps.length ? `done ✓` : `step ${n + 1}/${steps.length}`;
  return `<div class="tg-rail lane-${k}${n === steps.length && steps.length ? ' fin' : ''}">
    <b class="tag lane-${k}">${esc(l)}</b>
    <div class="grow tg-rinfo"><span class="tg-who">${who ? `<b>${esc(who === me() ? 'You' : who)}</b>: ${label} on ${esc(lname(d, l))}` : `<span class="muted">Nobody on ${esc(lname(d, l))} yet</span>`}</span>${pixRail(d, l)}${timerChip(tm)}</div>
    ${mine ? '' : who ? '' : `<button class="btn alt tg-take" data-tg="claim" data-arg="${esc(l)}">TAKE</button>`}
  </div>`;
}

function stepCard(d, s, state) {
  const i = d.recipe.steps.indexOf(s);
  const k = laneK(d, s.lane);
  const ctx = { factor: (d.servings || d.recipe.servings) / d.recipe.servings, system: db().prefs?.system || 'orig' };
  const blk = blockers(d, s);
  const tm = d.timers?.[s.id];
  const joins = (s.merges || []).map((m) => `<div class="joins lane-${laneK(d, m)}">⤵ <b>${esc(lname(d, m))}</b> joins here${d.claims?.[m] && d.claims[m] !== me() ? ` (from ${esc(d.claims[m])})` : ''}</div>`).join('');
  if (state === 'done') return `<div class="tg-step done lane-${k}"><span class="sn">${String(i + 1).padStart(2, '0')}</span><span class="grow tg-done-txt">${c.renderText(s.text, d.recipe, ctx).replace(/<[^>]+>/g, '')}</span><span class="tg-by">✓ ${esc(d.done[s.id] === me() ? 'you' : d.done[s.id])}</span><button class="tg-undo" data-tg="undo" data-arg="${esc(s.id)}" aria-label="Undo">↺</button></div>`;
  const wait = blk.length ? `<div class="tg-wait"><span class="tg-hour" aria-hidden="true"></span><span>Waiting for <b>${blk.map((m) => esc(lname(d, m))).join(' + ')}</b>…${blk.map((m) => d.claims?.[m] ? ` <span class="muted">${esc(d.claims[m] === me() ? 'that’s you' : d.claims[m])} · ${laneSteps(d, m).filter((x) => isDone(d, x.id)).length}/${laneSteps(d, m).length}</span>` : ' <span class="muted">nobody has it yet</span>').join('')}</span></div>` : '';
  return `<div class="tg-step ${state} lane-${k}${blk.length ? ' blocked' : ''}${s.wait ? ' off' : ''}">
    <div class="thead"><span class="sn">${String(i + 1).padStart(2, '0')}</span><span class="tag lane-${k}">${esc(lname(d, s.lane))}</span>${s.wait ? '<span class="pill off">hands-off</span>' : ''}</div>
    ${joins}
    <p>${c.renderText(s.text, d.recipe, ctx)}</p>
    ${state === 'now' ? `${wait}<div class="row tg-acts">
      ${s.timer && !blk.length ? (tm ? timerChip(tm) : `<button class="btn alt" data-tg="timer" data-arg="${esc(s.id)}">⏱ ${esc(s.timer.label.toUpperCase())} · ${s.timer.min} MIN</button>`) : ''}
      <button class="btn good grow" data-tg="tick" data-arg="${esc(s.id)}" ${blk.length ? 'disabled' : ''}>✓ DONE</button></div>` : ''}
  </div>`;
}

function header(sub) {
  return `<header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">👪 Cook together${sub ? ` · ${esc(sub)}` : ''}</div></header>`;
}

function lobbyView() {
  const list = sessions().filter(live);
  return `${header()}
  <main class="tg">
    <div class="panel tg-hero"><div class="h">👪 COOK TOGETHER</div>
      <p class="small muted">Split a recipe across the family: everyone takes a track (a bowl, a pan, the oven), sees only their own steps, and watches the others’ progress. Steps that join two tracks wait until the other track is ready.</p></div>
    ${!signedIn() || !books().length ? `<div class="panel"><p style="margin-bottom:12px">Sign in and join a <b>family cookbook</b> to cook together.</p><button class="btn block" data-go="#/settings">⚙ OPEN SETTINGS</button></div>` : `
    <div class="panel"><div class="h">▶ LIVE IN YOUR FAMILY</div>
      ${list.length ? list.map((s) => `<button class="tg-live" data-tg="open" data-arg="${esc(s.book)}|${esc(s.code)}">
        <span class="tg-live-dot" aria-hidden="true"></span>
        <span class="grow"><b>${esc(s.host === me() ? 'You' : s.host)}</b> ${s.host === me() ? 'are' : 'is'} cooking <b>${esc(s.recipe.title)}</b><span class="small muted"> · ${Object.keys(s.people || {}).length} in · ${esc(bookName(s.book))}</span></span>
        <span class="px tg-code">${esc(s.code)}</span><span class="px tg-join">JOIN ▶</span></button>`).join('') : '<p class="small muted">Nobody is cooking right now. This list updates by itself.</p>'}
    </div>
    <div class="panel"><div class="h">⌨ JOIN BY CODE</div>
      <div class="row"><input class="field grow px tg-codein" id="tgCode" maxlength="4" placeholder="CODE" autocomplete="off" autocapitalize="characters"><button class="btn" data-tg="code">JOIN</button></div></div>
    <p class="hint">Start one from any recipe: open it and tap <b>👪 COOK TOGETHER</b>.</p>`}
  </main>`;
}

function claimPanel(d) {
  const mine = myLanes(d);
  return `<div class="panel"><div class="h">${mine.length ? '✋ YOUR TRACKS' : '✋ PICK YOUR TRACK'}</div>
    <div class="tg-claims">${lanesOf(d).map((l) => {
      const k = laneK(d, l), who = d.claims?.[l];
      const n = laneSteps(d, l).length;
      if (who === me()) return `<button class="tg-claim on lane-${k}" data-tg="drop" data-arg="${esc(l)}"><b class="tag lane-${k}">${esc(l)}</b><span class="grow">You’re on <b>${esc(lname(d, l))}</b><span class="small muted"> · ${n} step${n === 1 ? '' : 's'}</span></span><span class="small muted">drop</span></button>`;
      if (who) return `<div class="tg-claim taken lane-${k}"><b class="tag lane-${k}">${esc(l)}</b><span class="grow"><b>${esc(who)}</b> has ${esc(lname(d, l))}</span></div>`;
      return `<button class="tg-claim lane-${k}" data-tg="claim" data-arg="${esc(l)}"><b class="tag lane-${k}">${esc(l)}</b><span class="grow">I’ll do the <b>${esc(lname(d, l).toLowerCase())}</b> (${esc(l)})<span class="small muted"> · ${n} step${n === 1 ? '' : 's'}</span></span><span class="px tg-plus">+</span></button>`;
    }).join('')}</div></div>`;
}

function cookPanel(d) {
  const mine = myLanes(d);
  if (!mine.length) return '';
  const steps = d.recipe.steps.filter((s) => mine.includes(s.lane));
  const nowStep = steps.find((s) => !isDone(d, s.id));
  const doneN = steps.filter((s) => isDone(d, s.id)).length;
  const pct = Math.round((doneN / steps.length) * 100);
  // Hand-offs: my track joins someone else's step.
  const hand = d.recipe.steps.filter((s) => !mine.includes(s.lane) && (s.merges || []).some((m) => mine.includes(m)) && !isDone(d, s.id))
    .map((s) => { const m = s.merges.find((x) => mine.includes(x)); return laneSteps(d, m).every((x) => isDone(d, x.id)) ? `<div class="flag info">➜ Pass the <b>${esc(lname(d, m).toLowerCase())}</b> to <b>${esc(d.claims?.[s.lane] || 'whoever takes ' + lname(d, s.lane))}</b> for step ${d.recipe.steps.indexOf(s) + 1}.</div>` : ''; }).join('');
  return `<div class="panel tg-me">
    <div class="row tg-mehead"><div class="h grow" style="margin:0">▶ YOUR STEPS</div><span class="px tg-count">${doneN}/${steps.length}</span></div>
    <div class="quest tg-bar"><i style="width:${pct}%"></i></div>
    ${hand}
    ${steps.map((s) => stepCard(d, s, isDone(d, s.id) ? 'done' : s === nowStep ? 'now' : 'next')).join('')}
    ${!nowStep ? `<div class="tg-mydone"><b class="px">YOUR TRACK${mine.length > 1 ? 'S ARE' : ' IS'} DONE!</b><span class="small muted">Take an open track below, or cheer the others on.</span></div>` : ''}
  </div>`;
}

function winView(d) {
  const people = Object.keys(d.people || {});
  const ok = d.endedBy === 'finished' || allDone(d);
  return `${header(d.code)}<main class="tg"><div class="panel tg-win">
    ${ok ? `<div class="tg-trophy" aria-hidden="true">★</div><div class="px tg-wint">COOKED TOGETHER!</div>
      <p><b>${esc(d.recipe.title)}</b> · ${d.recipe.steps.length} steps by ${people.map(esc).join(', ')}</p>
      <div class="tg-crew">${lanesOf(d).map((l) => `<span class="tag lane-${laneK(d, l)}">${esc(lname(d, l))}: ${esc(d.claims?.[l] || '—')}</span>`).join('')}</div>
      <p class="small muted">+${XP_TOGETHER} XP each</p>`
      : `<div class="px tg-wint">${expired(d) && !d.ended ? 'SESSION TIMED OUT' : 'SESSION ENDED'}</div><p class="small muted">${esc(d.recipe.title)} · ${d.recipe.steps.filter((s) => isDone(d, s.id)).length}/${d.recipe.steps.length} steps done</p>`}
    <button class="btn block" data-tg="leave" style="margin-top:14px">DONE</button></div></main>`;
}

export function togetherView() {
  if (!c) return '';
  const d = current();
  if (!d) return lobbyView();
  if (!live(d)) return winView(d);
  const people = Object.keys(d.people || {});
  const mine = myLanes(d);
  const others = lanesOf(d).filter((l) => !mine.includes(l));
  return `${header(d.recipe.title)}
  <main class="tg">
    <div class="panel tg-session">
      <div class="row"><div class="grow"><div class="small muted">${esc(d.host === me() ? 'You' : d.host)} started · ${esc(bookName(d.book))}</div><b class="tg-title">${esc(d.recipe.title)}</b></div>
        <div class="tg-codebox"><span class="small muted">CODE</span><b class="px">${esc(d.code)}</b></div></div>
      <div class="tg-people">${people.map((p) => `<span class="tg-person${p === me() ? ' me' : ''}"><i aria-hidden="true">${esc(p.slice(0, 1).toUpperCase())}</i>${esc(p === me() ? 'You' : p)}</span>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn ghost grow" data-tg="invite">📨 INVITE</button><button class="btn ghost" data-go="#/r/${esc(d.recipe.id)}">MAP</button><button class="btn ghost" data-tg="${d.host === me() ? 'end' : 'leave'}">${d.host === me() ? 'END' : 'LEAVE'}</button></div>
    </div>
    ${cookPanel(d)}
    ${claimPanel(d)}
    ${others.length ? `<div class="panel"><div class="h">👀 THE OTHERS</div>${others.map((l) => railRow(d, l, false)).join('')}</div>` : ''}
    <p class="hint">Live: updates every few seconds while this screen is open. Ends by itself after 6 h.</p>
  </main>`;
}

// Home screen: "Mum is cooking Lasagne · JOIN".
export function togetherBanner() {
  if (!c || !signedIn()) return '';
  const mine = T().mine;
  const list = sessions().filter(live);
  const cur = mine && list.find((s) => s.code === mine.code);
  if (cur) return `<button class="tg-banner on" data-go="#/together"><span class="tg-live-dot" aria-hidden="true"></span><span class="grow">You’re cooking <b>${esc(cur.recipe.title)}</b> together</span><span class="px">OPEN ▶</span></button>`;
  return list.filter((s) => s.host !== me()).slice(0, 2).map((s) => `<button class="tg-banner" data-tg="open" data-arg="${esc(s.book)}|${esc(s.code)}"><span class="tg-live-dot" aria-hidden="true"></span><span class="grow"><b>${esc(s.host)}</b> is cooking <b>${esc(s.recipe.title)}</b></span><span class="px">JOIN ▶</span></button>`).join('');
}

// Recipe screen button (only when it can work).
export function togetherButton() {
  if (!c || !signedIn() || !books().length) return '';
  return '<button class="btn ghost grow" data-tg="start">👪 COOK TOGETHER</button>';
}

// ---------- wiring ----------
export function initTogether(ctx) {
  c = ctx;
  const tick = () => {
    if (document.hidden || !signedIn()) return;
    if (onScreen()) { if (T().mine) sync(); else lobby(); }
    else if (location.hash === '' || location.hash === '#/') lobby();
  };
  setInterval(tick, POLL);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  window.addEventListener('hashchange', () => { if (onScreen()) setTimeout(tick, 50); });
  // live countdowns
  setInterval(() => document.querySelectorAll('[data-tgend]').forEach((el) => { const b = el.querySelector('b'); if (b) b.textContent = mmss(+el.dataset.tgend - Date.now()); }), 1000);
  // clean up: the starter removes their own finished/expired sessions after a while
  setTimeout(() => {
    for (const s of sessions()) if (s.host === me() && ((s.ended && Date.now() - s.ended > 3600e3) || Date.now() - s.started > TTL + 3600e3))
      api('rpc/bitrecipe_book_push', { method: 'POST', body: { b: s.book, my_name: me(), items: [{ id: itemId(s.code), deleted: true, modified: Date.now() }] } }).then(() => cacheRow(s.book, { id: itemId(s.code), deleted: true })).catch(() => {});
  }, 6000);
}
