// Sensory-friendly: the family eats one dinner, and it can also be served with
// foods kept apart, nothing slimy and the sauce in its own pot.
//
// - In AI Chef it's one tap: new recipes are written so that plate is easy to make.
// - Every recipe gets a sensory-friendly panel: what goes in each section, and which
//   step to set that portion aside before. Cook mode reminds you at that step.
// - #/plates is where the likes, dislikes and allergies go. No names anywhere.
// - "How did it go?" teaches the next plate.
//
// Plates live beside recipes (db.plates, db.plateFor), so sharing a recipe never
// shares someone's needs. There is one set of needs, always under the id "sf".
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

let c, ui = { busy: null, error: null, edit: false };
export function initPlates(ctx) { c = ctx; if (tidy(c.db)) c.save(); }
const people = () => c.db.plates || [];
const byPid = (id) => people().find((p) => p.id === id);
const hash = (x) => { let h = 0x811c9dc5; for (const ch of JSON.stringify(x)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return (h >>> 0).toString(36); };
const needs = (p) => [p.rules, p.likes, p.dislikes, p.never];
const sig = (r, p) => hash([r.steps.map((s) => s.text), r.ingredients.map((i) => i.item), needs(p)]);
const plateOf = (r, p) => c.db.plateFor?.[`${r.id}:${p.id}`];
const fresh = (r, p) => { const x = plateOf(r, p); return x && x.sig === sig(r, p) ? x : null; };
const LABEL = 'Sensory-friendly plate', ID = 'sf';
const starter = () => ({ id: ID, on: false, rules: { apart: true, mixed: true, slimy: true, sauce: true }, likes: '', dislikes: '', never: '', at: Date.now() });

// v0.1.55 had named plates. Fold them into the one unnamed set of needs.
function tidy(db) {
  const old = db.plates || [];
  if (!old.some((p) => p.id !== ID || 'name' in p)) return false;
  const unname = (t) => old.reduce((x, p) => (p.name ? x.replace(new RegExp(`\\b${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), 'they') : x), String(t || ''));
  const top = [...old].sort((a, b) => b.at - a.at)[0];
  const one = { id: ID, on: !!top.on, rules: top.rules || {}, likes: unname(top.likes), dislikes: unname(top.dislikes), never: [...new Set(old.flatMap((p) => split(p.never)))].join(', '), at: top.at };
  db.plates = [one];
  for (const [k, x] of Object.entries(db.plateFor || {})) {
    const to = `${k.split(':')[0]}:${ID}`;
    if (to === k) continue;
    delete db.plateFor[k];
    if (!(db.plateFor[to]?.at >= x.at)) db.plateFor[to] = { ...x, note: unname(x.note), steps: (x.steps || []).map((y) => ({ ...y, do: unname(y.do) })) };
  }
  return true;
}

// What the AI is told: food needs only.
const ask = (p) => ({ rules: RULES.filter(([k]) => p.rules?.[k]).map((x) => x[2]), likes: clip(p.likes, 400), dislikes: clip(p.dislikes, 400), never: split(p.never).slice(0, 15) });
export const platesForNew = (db) => { const l = (db.plates || []).filter((p) => p.on).map(ask); return l.length ? l : undefined; };
// The one-tap button in AI Chef.
export function sensoryToggle(db) {
  const p = (db.plates ||= [])[0] || (db.plates[0] = starter());
  p.on = !p.on; p.at = Date.now();
}
export function sensoryButton(db) {
  const p = db.plates?.[0], on = !!p?.on;
  return `<button class="sfbtn${on ? ' on' : ''}" id="aiSensory" aria-pressed="${on}"><span class="sfbox">${on ? '✓' : ''}</span><span class="grow"><b>🍽 SENSORY-FRIENDLY</b><span class="small muted">Foods kept apart, nothing slimy, sauce on the side.</span></span></button>
    ${on ? '<button class="pill" data-go="#/plates" style="margin-top:8px">✎ likes, dislikes and allergies</button>' : ''}`;
}

// ---------- the needs ----------
export function platesView() {
  const p = people()[0];
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">SENSORY-FRIENDLY</div></header>
  <main class="plates">
    <div class="panel"><p>One dinner for everyone, with a plate that keeps foods apart and textures right. Set it once and every recipe can show you how to serve it.</p></div>
    ${p && ui.edit ? form(p) : p ? `<div class="panel"><div class="row"><div class="h grow" style="margin:0">HOW IT’S SERVED</div><button class="btn ghost" data-pl="edit">✎ CHANGE</button></div>
      <p class="small" style="margin-top:8px">${[...RULES.filter(([k]) => p.rules?.[k]).map((x) => x[1]), p.likes && `Likes ${p.likes}`, p.dislikes && `Not keen on ${p.dislikes}`].filter(Boolean).map(esc).join(' · ') || 'Nothing set yet.'}</p>
      ${p.never ? `<div class="flag bad">Never: ${esc(p.never)}</div>` : ''}
      <p class="small" style="margin-top:10px">${p.on ? '✓ New AI recipes and budget dinners are made sensory-friendly.' : 'New AI recipes aren’t using this. Tap SENSORY-FRIENDLY in AI Chef to turn it on.'}</p></div>` : '<button class="btn block" data-pl="new">SET IT UP</button>'}
  </main>`;
}
const form = (p) => `<div class="panel plform">
  <label class="lbl" style="margin-top:0">How it’s served</label><div class="chips">${RULES.map(([k, l]) => `<button class="tchip${p.rules?.[k] ? ' on' : ''}" data-pl="rule" data-v="${k}" aria-pressed="${!!p.rules?.[k]}">${l}</button>`).join('')}</div>
  <label class="lbl" for="plLikes">Liked foods</label><textarea class="field" id="plLikes" data-plf="likes" maxlength="400" placeholder="steak, ham, chicken burgers">${esc(p.likes)}</textarea>
  <div class="chips" style="margin-top:8px">${FOODS.filter((f) => !split(p.likes).some((x) => x.toLowerCase() === f)).map((f) => `<button class="tchip" data-pl="like" data-v="${esc(f)}">+ ${esc(f)}</button>`).join('')}</div>
  <label class="lbl" for="plDis">Foods or textures to leave out</label><input class="field" id="plDis" data-plf="dislikes" maxlength="400" placeholder="e.g. mushrooms, wet vegetables" value="${esc(p.dislikes)}">
  <label class="lbl" for="plNever">Allergies (never on the plate)</label><input class="field" id="plNever" data-plf="never" maxlength="200" placeholder="e.g. peanuts" value="${esc(p.never)}">
  <label class="plnew small"><input type="checkbox" data-plf="on" ${p.on ? 'checked' : ''}> Make new AI recipes and budget dinners sensory-friendly</label>
  <button class="btn good block" data-pl="done" style="margin-top:12px">✓ DONE</button>
  <button class="pill" data-pl="del" data-v="${p.id}" style="margin-top:10px">🗑 clear all of this</button></div>`;

// ---------- on a recipe ----------
export function platePanels(r) {
  if (!people().length) return '';
  return people().map((p) => {
    const x = plateOf(r, p), ok = fresh(r, p), key = `${r.id}:${p.id}`, busy = ui.busy === key;
    const bad = [...new Set(r.ingredients.map((i) => allergyHit(i.item, split(p.never))).filter(Boolean))];
    return `<div class="panel plate"><div class="h">🍽 SENSORY-FRIENDLY PLATE</div>
      ${bad.length ? `<div class="flag bad">This dish contains ${esc(bad.join(', '))}. Cook this plate separately, with clean pans and tools, or pick another dish.</div>` : ''}
      ${busy ? '<div class="loading"><div class="loadbar"><i></i></div><span class="px small">SETTING THE PLATE</span></div>'
    : ok ? `<p class="small">${esc(ok.note)}</p>
        <div class="tray n${ok.parts.length}">${ok.parts.map((y) => `<div class="bay ${esc(y.kind)}"><b>${esc(y.food)}</b><span>${esc(y.how)}</span></div>`).join('')}</div>
        ${ok.steps.length ? `<p class="lbl">While you cook</p><ul class="platesteps">${ok.steps.map((y) => `<li><b>${y.n > r.steps.length ? 'At the end' : `Before step ${y.n}`}</b> ${esc(y.do)}</li>`).join('')}</ul>` : ''}
        ${ok.extras.length ? `<p class="small" style="margin-top:8px">Also needs: ${ok.extras.map(esc).join(', ')} <button class="pill" data-pl="list" data-v="${p.id}">🛒 add to list</button></p>` : ''}
        ${went(p, ok)}
        <button class="pill" data-pl="make" data-v="${p.id}" style="margin-top:10px">↻ try another way</button>`
      : `${x ? '<p class="small">The recipe or your choices changed, so this needs setting again.</p>' : '<p class="small">Same dinner, with foods kept apart.</p>'}
        <button class="btn block" data-pl="make" data-v="${p.id}" style="margin-top:8px" ${ui.busy ? 'disabled' : ''}>MAKE IT SENSORY-FRIENDLY</button>`}
      ${ui.error?.key === key ? `<div class="flag bad" style="margin-top:8px">${esc(ui.error.text)}</div>` : ''}</div>`;
  }).join('');
}
const went = (p, x) => `<div class="row platewent"><span class="small muted">How did it go?</span>${Object.entries(WENT).map(([k, l]) => `<button class="tchip${x.went === k ? ' on' : ''}" data-pl="went" data-v="${p.id}" data-w="${k}" aria-pressed="${x.went === k}">${l}</button>`).join('')}</div>`;

// Cook mode: the reminder for this step, and the question at the end.
export function plateNow(r, i) {
  const last = i === r.steps.length - 1;
  return people().flatMap((p) => (fresh(r, p)?.steps || []).filter((y) => y.n === i + 1 || (last && y.n > r.steps.length)).map((y) => ({ who: LABEL, text: y.do, after: y.n > r.steps.length })));
}
export const plateNowHtml = (r, i) => plateNow(r, i).map((y) => `<div class="platetip"><b>🍽 ${esc(y.who)}${y.after ? ', at the end' : ', first'}</b>${esc(y.text)}</div>`).join('');
export const plateDoneHtml = (r) => people().map((p) => { const x = fresh(r, p); return x ? `<div><b class="small">🍽 ${LABEL}</b>${went(p, x)}</div>` : ''; }).join('');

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
    if (!out) throw new Error(`${why} Try again, or cook something separate tonight.`);
    (c.db.plateFor ||= {})[key] = { note: out.note, parts: out.parts, steps: out.steps, extras: out.extras, sig: want, at: Date.now() };
    const all = Object.entries(c.db.plateFor).sort((a, b) => b[1].at - a[1].at); // keep the newest 150
    if (all.length > 150) c.db.plateFor = Object.fromEntries(all.slice(0, 150));
    c.save();
  } catch (e) { ui.error = { key, text: e.message }; }
  ui.busy = null;
  if (/^#\/[rf]\//.test(location.hash)) c.rerender();
}

export function plateClick(t, r, redraw = c.rerender) {
  const { pl, v } = t.dataset, p = ui.edit ? people()[0] : null, touch = (x) => { x.at = Date.now(); c.save(); };
  if (pl === 'new') { c.db.plates = [{ ...starter(), on: true }]; ui.edit = true; c.save(); return c.rerender(); }
  if (pl === 'edit') { ui.edit = true; return c.rerender(); }
  if (pl === 'done') { ui.edit = false; c.toast('🍽 Saved'); return c.rerender(); }
  if (pl === 'del') {
    if (!confirm('Clear the sensory-friendly settings and every plate saved with them?')) return;
    c.db.plates = people().filter((x) => x.id !== v); (c.db.platesGone ||= {})[v] = Date.now();
    for (const k of Object.keys(c.db.plateFor || {})) if (k.endsWith(`:${v}`)) delete c.db.plateFor[k];
    ui.edit = false; c.save(); return c.rerender();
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
  const p = ui.edit ? people()[0] : null, f = el.dataset.plf;
  if (!p || !f) return;
  p[f] = f === 'on' ? el.checked : clip(el.value, 400); p.at = Date.now(); c.save();
}

// Two devices: the newest version wins, and clearing it beats anything older.
export function mergePlates(db, d) {
  const from = { plates: structuredClone(d.plates || []), plateFor: structuredClone(d.plateFor || {}) };
  tidy(db); tidy(from);
  const gone = (db.platesGone = { ...(db.platesGone || {}) });
  for (const [k, t] of Object.entries(d.platesGone || {})) gone[k] = Math.max(t, gone[k] || 0);
  const mine = db.plates?.[0], other = from.plates[0], cleared = gone[ID] || 0;
  if (other && !(mine?.at >= other.at)) db.plates = [other];
  if (db.plates) db.plates = db.plates.filter((p) => p.at > cleared);
  for (const [k, x] of Object.entries(from.plateFor)) if (!(db.plateFor?.[k]?.at >= x.at)) (db.plateFor ||= {})[k] = x;
  for (const [k, x] of Object.entries(db.plateFor || {})) if (x.at <= cleared) delete db.plateFor[k];
}
