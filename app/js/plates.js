// Plates: the family eats one dinner, and someone who needs their food a certain
// way gets their own plate of it (foods kept apart, nothing slimy, sauce in a pot).
//
// - #/plates is where you say who it's for and how they like things.
// - Every recipe gets a plate panel: what goes in each section, and which step to
//   set their portion aside before. Cook mode reminds you at that step.
// - "How did it go?" teaches the next plate.
// - New AI recipes can be written so that plate is easy to take out.
//
// Private on purpose: names never go to an AI, and plates live beside recipes
// (db.plates, db.plateFor), so sharing a recipe never shares someone's needs.
import { callFunction, signedIn } from './account.js';
import { allergyHit } from './dinners.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const split = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const RULES = [
  ['apart', 'Foods kept apart', 'every food in its own section, not touching'],
  ['mixed', 'No mixed-up dishes', 'nothing mixed together (no stir-fry, casserole, stew or saucy mixes); serve the parts separately'],
  ['slimy', 'Nothing slimy', 'no slimy, slippery, soggy or mushy textures; cook things dry and crisp at the edges, and drain and pat dry'],
  ['sauce', 'Sauce on the side', 'sauce only in its own small pot, never on the food'],
  ['plain', 'Plain sides', 'sides plain and simple'],
  ['small', 'Smaller portion', 'a child-sized portion'],
];
const FOODS = ['steak', 'ham', 'chicken', 'chicken burgers', 'burgers', 'rice', 'plain pasta', 'fries', 'roast potatoes', 'bread', 'cheese', 'carrot sticks', 'cucumber', 'corn', 'apple slices'];
const WENT = { yes: '😋 enjoyed it', some: '🙂 ate some', no: 'not this time' };

let c, ui = { busy: null, error: null, edit: null };
export function initPlates(ctx) { c = ctx; }
const people = () => c.db.plates || [];
const byPid = (id) => people().find((p) => p.id === id);
const hash = (x) => { let h = 0x811c9dc5; for (const ch of JSON.stringify(x)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return (h >>> 0).toString(36); };
const needs = (p) => [p.rules, p.likes, p.dislikes, p.never];
const sig = (r, p) => hash([r.steps.map((s) => s.text), r.ingredients.map((i) => i.item), needs(p)]);
const plateOf = (r, p) => c.db.plateFor?.[`${r.id}:${p.id}`];
const fresh = (r, p) => { const x = plateOf(r, p); return x && x.sig === sig(r, p) ? x : null; };
const title = (p) => `${p.name || 'My'}${p.name ? (/s$/i.test(p.name) ? '’' : '’s') : ''} plate`;

// What an AI is told about someone: their food needs, never who they are.
function ask(p) {
  const out = (t) => (p.name ? clip(t, 400).replace(new RegExp(`\\b${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), 'they') : clip(t, 400));
  return { rules: RULES.filter(([k]) => p.rules?.[k]).map((x) => x[2]), likes: out(p.likes), dislikes: out(p.dislikes), never: split(p.never).slice(0, 15) };
}
export const platesForNew = (db) => { const l = (db.plates || []).filter((p) => p.inNew !== false).slice(0, 3).map(ask); return l.length ? l : undefined; };

// ---------- who it's for ----------
export function platesView() {
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">🍽 PLATES</div></header>
  <main class="plates">
    <div class="panel"><p>One dinner for everyone, plus a plate for someone who needs their food a certain way. Set it up once and every recipe can show you how to serve it for them.</p></div>
    ${people().map((p) => (ui.edit === p.id ? form(p) : `<div class="panel"><div class="row"><div class="h grow" style="margin:0">${esc(title(p).toUpperCase())}</div><button class="btn ghost" data-pl="edit" data-v="${p.id}">✎ CHANGE</button></div>
      <p class="small" style="margin-top:8px">${[...RULES.filter(([k]) => p.rules?.[k]).map((x) => x[1]), p.likes && `Likes ${p.likes}`, p.dislikes && `Not keen on ${p.dislikes}`].filter(Boolean).map(esc).join(' · ') || 'Nothing set yet.'}</p>
      ${p.never ? `<div class="flag bad">Never: ${esc(p.never)}</div>` : ''}</div>`)).join('')}
    ${people().length < 4 && !ui.edit ? `<button class="btn block" data-pl="new">${people().length ? '+ ANOTHER PLATE' : '+ SET UP A PLATE'}</button>` : ''}
    <p class="hint" style="margin-top:14px">The name stays in your app and your 128bit account. Only the food needs go to the AI, so there’s no need to write down why.</p>
  </main>`;
}
const form = (p) => `<div class="panel plform">
  <label class="lbl" for="plName">Whose plate?</label><input class="field" id="plName" data-plf="name" maxlength="24" placeholder="Name" value="${esc(p.name)}">
  <label class="lbl">How they like it</label><div class="chips">${RULES.map(([k, l]) => `<button class="tchip${p.rules?.[k] ? ' on' : ''}" data-pl="rule" data-v="${k}" aria-pressed="${!!p.rules?.[k]}">${l}</button>`).join('')}</div>
  <label class="lbl" for="plLikes">Foods they like</label><textarea class="field" id="plLikes" data-plf="likes" maxlength="400" placeholder="steak, ham, chicken burgers">${esc(p.likes)}</textarea>
  <div class="chips" style="margin-top:8px">${FOODS.filter((f) => !split(p.likes).some((x) => x.toLowerCase() === f)).map((f) => `<button class="tchip" data-pl="like" data-v="${esc(f)}">+ ${esc(f)}</button>`).join('')}</div>
  <label class="lbl" for="plDis">Foods or textures they don’t like</label><input class="field" id="plDis" data-plf="dislikes" maxlength="400" placeholder="e.g. mushrooms, wet vegetables" value="${esc(p.dislikes)}">
  <label class="lbl" for="plNever">Allergies (never on the plate)</label><input class="field" id="plNever" data-plf="never" maxlength="200" placeholder="e.g. peanuts" value="${esc(p.never)}">
  <label class="plnew small"><input type="checkbox" data-plf="inNew" ${p.inNew !== false ? 'checked' : ''}> Write new AI recipes so this plate is easy to make</label>
  <button class="btn good block" data-pl="done" style="margin-top:12px">✓ DONE</button>
  <button class="pill" data-pl="del" data-v="${p.id}" style="margin-top:10px">🗑 remove this plate</button></div>`;

// ---------- on a recipe ----------
export function platePanels(r) {
  if (!people().length) return '';
  return people().map((p) => {
    const x = plateOf(r, p), ok = fresh(r, p), key = `${r.id}:${p.id}`, busy = ui.busy === key;
    const bad = [...new Set(r.ingredients.map((i) => allergyHit(i.item, split(p.never))).filter(Boolean))];
    return `<div class="panel plate"><div class="h">🍽 ${esc(title(p).toUpperCase())}</div>
      ${bad.length ? `<div class="flag bad">This dish contains ${esc(bad.join(', '))}. Cook their food separately, with clean pans and tools, or pick another dish.</div>` : ''}
      ${busy ? '<div class="loading"><div class="loadbar"><i></i></div><span class="px small">SETTING THE PLATE</span></div>'
    : ok ? `<p class="small">${esc(ok.note)}</p>
        <div class="tray n${ok.parts.length}">${ok.parts.map((y) => `<div class="bay ${esc(y.kind)}"><b>${esc(y.food)}</b><span>${esc(y.how)}</span></div>`).join('')}</div>
        ${ok.steps.length ? `<p class="lbl">While you cook</p><ul class="platesteps">${ok.steps.map((y) => `<li><b>${y.n > r.steps.length ? 'At the end' : `Before step ${y.n}`}</b> ${esc(y.do)}</li>`).join('')}</ul>` : ''}
        ${ok.extras.length ? `<p class="small" style="margin-top:8px">Also needs: ${ok.extras.map(esc).join(', ')} <button class="pill" data-pl="list" data-v="${p.id}">🛒 add to list</button></p>` : ''}
        ${went(p, ok)}
        <button class="pill" data-pl="make" data-v="${p.id}" style="margin-top:10px">↻ try another way</button>`
      : `${x ? '<p class="small">The recipe or their choices changed, so this needs setting again.</p>' : '<p class="small">Same dinner, served their way.</p>'}
        <button class="btn block" data-pl="make" data-v="${p.id}" style="margin-top:8px" ${ui.busy ? 'disabled' : ''}>SET ${esc(title(p).toUpperCase())}</button>`}
      ${ui.error?.key === key ? `<div class="flag bad" style="margin-top:8px">${esc(ui.error.text)}</div>` : ''}</div>`;
  }).join('');
}
const went = (p, x) => `<div class="row platewent"><span class="small muted">How did it go?</span>${Object.entries(WENT).map(([k, l]) => `<button class="tchip${x.went === k ? ' on' : ''}" data-pl="went" data-v="${p.id}" data-w="${k}" aria-pressed="${x.went === k}">${l}</button>`).join('')}</div>`;

// Cook mode: the reminder for this step, and the question at the end.
export function plateNow(r, i) {
  const last = i === r.steps.length - 1;
  return people().flatMap((p) => (fresh(r, p)?.steps || []).filter((y) => y.n === i + 1 || (last && y.n > r.steps.length)).map((y) => ({ who: title(p), text: y.do, after: y.n > r.steps.length })));
}
export const plateNowHtml = (r, i) => plateNow(r, i).map((y) => `<div class="platetip"><b>🍽 ${esc(y.who)}${y.after ? ', at the end' : ', first'}</b>${esc(y.text)}</div>`).join('');
export const plateDoneHtml = (r) => people().map((p) => { const x = fresh(r, p); return x ? `<div><b class="small">🍽 ${esc(title(p))}</b>${went(p, x)}</div>` : ''; }).join('');

async function make(r, p) {
  if (ui.busy) return;
  if (!signedIn()) return c.toast('Sign in to your 128bit account to set a plate');
  const key = `${r.id}:${p.id}`, old = plateOf(r, p), want = sig(r, p), never = split(p.never);
  ui.busy = key; ui.error = null; c.rerender();
  // what has gone well (or not) on earlier plates
  const past = Object.entries(c.db.plateFor || {}).filter(([k, x]) => k.endsWith(`:${p.id}`) && x.went && k !== key).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
  const foods = (w) => past.filter(([, x]) => w.includes(x.went)).map(([, x]) => x.parts.map((y) => `${y.food} (${y.how})`).join(' + ').slice(0, 160));
  try {
    let out = null, no = old ? [old.parts.map((y) => y.food).join(' + ')] : [], why = '';
    for (let go = 0; go < 2 && !out; go++) {
      const res = await callFunction('bitrecipe-ai', { task: 'plate', recipe: { title: r.title, servings: r.servings, ingredients: r.ingredients, steps: r.steps }, person: ask(p), well: foods(['yes', 'some']), badly: foods(['no']), avoid: no }, { timeoutMs: 90000 });
      // checked here too: an allergy never gets through, whatever the AI says
      const hit = [...res.parts.map((y) => `${y.food} ${y.how}`), ...res.extras].map((t) => allergyHit(t.replace(/\b(no|without)\s+\w+/gi, ' '), never)).find(Boolean);
      if (hit) { why = `The plate came back with ${hit}, so it was thrown away.`; no = [...no, `anything with ${hit}`]; } else out = res;
    }
    if (!out) throw new Error(`${why} Try again, or cook them something separate tonight.`);
    (c.db.plateFor ||= {})[key] = { note: out.note, parts: out.parts, steps: out.steps, extras: out.extras, sig: want, at: Date.now() };
    const all = Object.entries(c.db.plateFor).sort((a, b) => b[1].at - a[1].at); // keep the newest 150
    if (all.length > 150) c.db.plateFor = Object.fromEntries(all.slice(0, 150));
    c.save();
  } catch (e) { ui.error = { key, text: e.message }; }
  ui.busy = null;
  if (/^#\/[rf]\//.test(location.hash)) c.rerender();
}

export function plateClick(t, r, redraw = c.rerender) {
  const { pl, v } = t.dataset, p = byPid(ui.edit), touch = (x) => { x.at = Date.now(); c.save(); };
  if (pl === 'new') { const n = { id: 'p' + Date.now().toString(36), name: '', rules: { apart: true, mixed: true, slimy: true, sauce: true }, likes: '', dislikes: '', never: '', inNew: true, at: Date.now() }; (c.db.plates ||= []).push(n); ui.edit = n.id; c.save(); return c.rerender(); }
  if (pl === 'edit') { ui.edit = v; return c.rerender(); }
  if (pl === 'done') { ui.edit = null; c.toast('🍽 Saved'); return c.rerender(); }
  if (pl === 'del') {
    if (!confirm('Remove this plate and everything saved for it?')) return;
    c.db.plates = people().filter((x) => x.id !== v); (c.db.platesGone ||= {})[v] = Date.now();
    for (const k of Object.keys(c.db.plateFor || {})) if (k.endsWith(`:${v}`)) delete c.db.plateFor[k];
    ui.edit = null; c.save(); return c.rerender();
  }
  if (pl === 'rule' && p) { (p.rules ||= {})[v] = !p.rules[v]; touch(p); return c.rerender(); }
  if (pl === 'like' && p) { p.likes = [...split(p.likes), v].join(', ').slice(0, 400); touch(p); return c.rerender(); }
  const who = byPid(v);
  if (!r || !who) return;
  if (pl === 'make') return make(r, who);
  const x = plateOf(r, who);
  if (!x) return;
  if (pl === 'went') { x.went = x.went === t.dataset.w ? undefined : t.dataset.w; touch(x); return redraw(); }
  if (pl === 'list') { for (const e of x.extras) c.db.grocery.manual.push({ id: 'p' + Math.random().toString(36).slice(2, 9), text: clip(e, 100) }); c.touchList(); c.toast('🛒 Added to your list'); return c.rerender(); }
}
export function plateChange(el) {
  const p = byPid(ui.edit), f = el.dataset.plf;
  if (!p || !f) return;
  p[f] = f === 'inNew' ? el.checked : clip(el.value, f === 'name' ? 24 : 400); p.at = Date.now(); c.save();
}

// Two devices: the newest version of each plate wins, and a removed one stays removed.
export function mergePlates(db, d) {
  if (d.platesGone) db.platesGone = { ...d.platesGone, ...(db.platesGone || {}) };
  const gone = db.platesGone || {};
  if (d.plates) {
    const m = new Map((db.plates || []).map((p) => [p.id, p]));
    for (const p of d.plates) if (!(m.get(p.id)?.at >= p.at)) m.set(p.id, p);
    db.plates = [...m.values()];
  }
  if (db.plates) db.plates = db.plates.filter((p) => !gone[p.id]);
  for (const [k, x] of Object.entries(d.plateFor || {})) if (!gone[k.split(':')[1]] && !(db.plateFor?.[k]?.at >= x.at)) (db.plateFor ||= {})[k] = x;
}
