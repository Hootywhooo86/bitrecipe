// BUDGET DINNERS (#/dinners, #/dinners/prices, #/dinners/cart)
//
// DINNERS: say what you fancy, a budget and your food rules; the AI suggests
//   dinners that share ingredients, built around this week's real deals at your
//   shops, then prices the basket. Nothing is saved until you tap GOOD.
// PRICES: a price book for any shop. Prices come from this week's flyers and
//   Walmart's online shop (looked up by our server), a photo of a flyer / shelf /
//   shop app, typed in by hand, or a connected AI.
//   The AI planner's own guesses are always shown apart and never added in.
// SHOP: a list for each shop. Optionally a connected AI can fill a real cart,
//   which then shows here. The app never orders anything.
//
// Saved: db.dinner (the plan and rules), db.prices { itemKey: { store: {…} } },
// db.shopReq (what the connected AI may do right now), db.cart (last cart seen).
import { callFunction, signedIn } from './account.js';
import { buildList, keyOf } from './grocery.js';
import { parseIngredientLine } from './parse.js';
import { amountText, minutesText } from './units.js';
import { imageForAI } from './photo.js';
import { today } from './quests.js';
import { chef } from './sprites.js';
import { esc } from './trackmap.js';

let c; // { db, save, rerender, toast, go, byId, aiToDraft, planDays, addToList, pantrySet, pantryHave, listPool, openExternal, sync, track }
export const initDinners = (ctx) => { c = ctx; };
const ui = { busy: null, since: 0, open: {}, line: null, read: null, reading: false, readStore: null, error: null, note: null, cancel: 0, edits: {}, sure: false, phase: '' };

const STORES = [
  { id: 'nofrills', name: 'No Frills', re: /no ?-?frills/i, find: (q) => `https://www.nofrills.ca/en/search?search-bar=${q}`, home: 'https://www.nofrills.ca/' },
  { id: 'walmart', name: 'Walmart', re: /wal-?mart/i, find: (q) => `https://www.walmart.ca/en/search?q=${q}`, home: 'https://www.walmart.ca/' },
  { id: 'superstore', name: 'Superstore', re: /superstore/i, find: (q) => `https://www.realcanadiansuperstore.ca/en/search?search-bar=${q}`, home: 'https://www.realcanadiansuperstore.ca/' },
  { id: 'costco', name: 'Costco', re: /costco/i, find: (q) => `https://www.costco.ca/s?keyword=${q}`, home: 'https://www.costco.ca/' },
  { id: 'gianttiger', name: 'Giant Tiger', re: /giant ?tiger/i, find: (q) => `https://www.gianttiger.com/search?q=${q}`, home: 'https://www.gianttiger.com/' },
  { id: 'saveon', name: 'Save-On-Foods', re: /save-?\s?on/i },
  { id: 'freshco', name: 'FreshCo', re: /fresh ?co/i },
  { id: 'safeway', name: 'Safeway', re: /safeway/i },
  { id: 'sobeys', name: 'Sobeys', re: /sobeys/i },
  { id: 'coop', name: 'Co-op', re: /\bco-?op\b/i },
];
const flyers = (q) => `https://flipp.com/en-ca/search/${q}`; // flyers from every shop nearby
const WEEK = 7 * 86400000;

const CRAVE = ['tacos', 'pasta', 'soup', 'stir fry', 'breakfast for dinner', 'BBQ', 'comfort food'];
const COOK = ['oven', 'stove top', 'air fryer', 'slow cooker', 'Instant Pot', 'BBQ', 'microwave', 'cast iron', 'rice cooker'];
// "not really that food": taken out before looking for an allergen
const FREE = {
  milk: /\b(coconut|almond|oat|soy|rice|cashew|dairy[- ]free|vegan) (milk|cream|yogh?urt|cheese|butter)\b|\b(peanut|almond|nut|cashew|apple) butter\b|\bbutter (beans?|lettuce)\b|\bcream of tartar\b/gi,
  wheat: /\b(rice|corn|almond|coconut|chickpea|potato|tapioca|gluten[- ]free) (flour|noodles?|pasta|bread|tortillas?|buns?|wraps?)\b/gi,
};
const ALLERGENS = {
  peanuts: /\b(peanuts?|satay)\b/i,
  'tree nuts': /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|pine nuts?|brazil nuts?|mixed nuts|nuts|pesto|marzipan|praline|nutella)\b/i,
  milk: /\b(milk|buttermilk|cheese|butter|cream|yogh?urt|whey|ghee|parmesan|mozzarella|cheddar|feta|ricotta|paneer|custard|half and half|alfredo|queso)\b/i,
  eggs: /\b(eggs?|mayo|mayonnaise|meringue|aioli)\b/i,
  wheat: /\b(wheat|flour|bread|breadcrumbs?|panko|pasta|spaghetti|penne|macaroni|lasagn[ae]|fettuccine|linguine|orzo|noodles?|ramen|udon|couscous|barley|rye|bulgur|farro|semolina|tortillas?|wraps?|buns?|rolls?|pita|naan|bagels?|crackers?|croutons?|pastry|pizza dough|dough|soy sauce|seitan|beer|gnocchi|biscuits?|stuffing)\b/i,
  soy: /\b(soy|soya|tofu|edamame|tempeh|miso|teriyaki|hoisin|tamari)\b/i,
  fish: /\b(fish|salmon|tuna|cod|haddock|halibut|tilapia|trout|mackerel|sardines?|anchov\w*|pollock|basa|worcestershire)\b/i,
  shellfish: /\b(shellfish|shrimps?|prawns?|crab|lobster|mussels?|clams?|scallops?|oysters?|squid|calamari)\b/i,
  sesame: /\b(sesame|tahini|hummus|halva)\b/i,
  mustard: /\bmustard\b/i,
};
const PROTEIN = {
  chicken: /\bchicken\b/i, beef: /\b(beef|steak)\b/i, pork: /\b(pork|bacon|sausages?|chorizo)\b/i, ham: /\bham\b/i, turkey: /\bturkey\b/i, fish: ALLERGENS.fish,
  eggs: /\beggs?\b/i, beans: /\b(beans?|lentils?|chickpeas?)\b/i, tofu: /\btofu\b/i, cheese: /\b(cheese|cheddar|mozzarella|parmesan|feta|ricotta|paneer)\b/i,
};
const NOT_PROTEIN = /\b(broth|stock|bouillon|sauce|seasoning|green beans?|bean sprouts?)\b/i;

// ---------- state ----------
function D() {
  const d = (c.db.dinner ||= {});
  d.want ||= []; d.slots ||= []; d.ratings ||= {}; d.past ||= []; d.force ||= {}; d.ideas ||= []; d.later ||= []; d.gone ||= [];
  d.budget ??= 100; d.nights ??= 5; d.family ??= 4; d.style ||= 'new'; d.favN ??= 2;
  const r = (d.rules ||= {});
  r.allergy ||= []; r.other ??= ''; r.never ??= ''; r.protein ||= {}; r.veg ??= 0; r.minutes ??= 0; r.kids ??= false; r.cook ||= [];
  d.store ||= 'nofrills'; d.stores ||= ['nofrills', 'walmart', 'superstore', 'costco']; d.area ??= ''; d.mode ||= 'mix'; d.custom ||= [];
  return d;
}
const book = () => (c.db.prices ||= {});
const allStores = () => [...STORES, ...D().custom];
const storeBy = (id) => allStores().find((s) => s.id === id) || { id, name: id };
const mine = () => D().stores.map(storeBy);
const MIX = 'mix';
const shopName = (id) => (id === MIX ? 'the cheapest mix' : storeBy(id).name);
const usual = () => (D().mode === MIX ? MIX : D().store); // whose prices the budget is held against
const linkFor = (s, item) => { const q = encodeURIComponent(item); return s.find ? s.find(q) : flyers(q); };
const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cash = (n) => '$' + n.toFixed(2);
const split = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim().replace(/^no\s+/i, '')).filter(Boolean);
const allergyWords = () => [...D().rules.allergy, ...split(D().rules.other)];

// "Rocky says NOFRILLS #3041" -> our No Frills. Unknown shops are added.
function storeFrom(name) {
  const hit = allStores().find((s) => (s.re ? s.re.test(name) : norm(s.name) === norm(name)));
  const d = D();
  if (hit) { if (!d.stores.includes(hit.id)) d.stores.push(hit.id); return hit.id; }
  const id = 'x-' + norm(name).replace(/ /g, '-').slice(0, 30);
  if (id === 'x-') return null;
  d.custom.push({ id, name: String(name).trim().slice(0, 30) }); d.stores.push(id);
  return id;
}

// ---------- food rules, checked here as well as asked of the AI ----------
const allergenIn = (text) => allergyHit(text, allergyWords());
export function allergyHit(text, words) {
  for (const a of words) {
    const key = norm(a), known = Object.keys(ALLERGENS).find((k) => k === key || k.replace(/s$/, '') === key.replace(/s$/, '') || (key === 'dairy' && k === 'milk') || (key === 'gluten' && k === 'wheat') || (key === 'nuts' && k === 'tree nuts'));
    const t = known && FREE[known] ? text.replace(FREE[known], ' ') : text;
    if (known ? ALLERGENS[known].test(t) || (key === 'nuts' && ALLERGENS.peanuts.test(t)) : hasWord(t, a)) return a;
  }
  return null;
}
const hasWord = (text, w) => { const k = keyOf(w); return !!k && new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text); };
function bannedIn(text) {
  const a = allergenIn(text);
  if (a) return `${a} (allergy)`;
  const r = D().rules;
  const no = split(r.never).find((w) => hasWord(text, w));
  if (no) return no;
  return Object.keys(PROTEIN).find((p) => r.protein[p] === 'avoid' && PROTEIN[p].test(text) && !(p === 'beans' && NOT_PROTEIN.test(text))) || null;
}
function problemWith(title, ings) {
  for (const t of [title, ...ings.map((i) => i.item)]) { const b = bannedIn(t); if (b) return b; }
  return null;
}

// ---------- the basket: dinners + grocery list, minus what's at home ----------
function basket() {
  const d = D(), g = c.db.grocery;
  const rids = new Set(d.slots.map((s) => s.rid).filter(Boolean));
  const pseudo = d.slots.map((s) => ({ id: s.id, title: s.title, servings: d.family, ingredients: s.ing.map((i, k) => ({ id: 'i' + k, qty: i.qty, unit: i.unit || '', item: i.item, loose: i.qty == null ? 'some' : undefined })) }));
  const entries = [...pseudo.map((p) => ({ rid: p.id, servings: d.family })), ...g.entries.filter((e) => !rids.has(e.rid))];
  const titles = new Set(pseudo.map((p) => p.title));
  const raw = buildList([...pseudo, ...c.listPool()], entries, g.manual, c.db.prefs.system, c.pantrySet()).flatMap((s) => s.lines);
  const home = c.pantryHave(c.db, raw.map((l) => l.key));
  const guess = {};
  for (const s of d.slots) for (const i of s.ing) if (i.guess) guess[keyOf(i.item)] ||= i.guess;
  return raw.filter((l) => !(g.checked[l.key] && !l.from.some((f) => titles.has(f)))).map((l) => {
    let item = l.item, need = l.need || {}, key = l.key;
    if (l.manual) { // "2 L milk" -> milk
      const p = parseIngredientLine(l.item) || {}; item = p.item || l.item; key = keyOf(item) || item.toLowerCase();
    }
    const owned = Object.keys(PROTEIN).some((p) => d.rules.protein[p] === 'have' && PROTEIN[p].test(item) && !NOT_PROTEIN.test(item));
    const auto = l.pantry || home.has(l.key) || owned;
    return { key, item, label: l.manual ? l.item : `${l.amount ? l.amount + ' ' : ''}${l.item}`, amount: l.manual ? '' : l.amount, need, from: l.from, guess: guess[key] || null, home: d.force[key] === 'buy' ? false : d.force[key] === 'have' ? true : auto };
  });
}

// ---------- prices ----------
const MASS = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 }, VOL = { ml: 1, l: 1000, tsp: 4.929, tbsp: 14.787, cup: 236.6, 'fl oz': 29.57 };
export function costOf(need, e) {
  if (!e?.price) return null;
  if (e.kg) return need.g ? { total: (e.price * need.g) / 1000, packs: 1, approx: true } : null; // sold by weight, weight unknown
  let packs = 1;
  const unsure = !e.size && !!(need.g || need.ml || need.n > 1); // pack size not given: assume one is enough
  if (e.size) {
    const u = e.unit || '';
    const have = MASS[u] ? ['g', e.size * MASS[u]] : VOL[u] ? ['ml', e.size * VOL[u]] : ['n', e.size];
    if (need[have[0]] && !(have[0] === 'n' && (need.g || need.ml))) packs = Math.max(1, Math.ceil(need[have[0]] / have[1] - 0.05));
  }
  return { total: e.price * Math.min(packs, 30), packs: Math.min(packs, 30), approx: unsure };
}
const entryAt = (key, store) => { const e = book()[key]?.[store]; return e?.price && !(e.until && Date.parse(e.until) < Date.now()) ? e : null; };
const costAt = (l, store) => {
  if (store === MIX) return D().stores.map((x) => costAt(l, x)).filter(Boolean).sort((a, b) => a.total - b.total)[0] || null;
  const e = entryAt(l.key, store); const k = costOf(l.need, e); return k && { ...k, e, store, old: Date.now() - e.at > WEEK }; };
function setPrice(name, store, p, lines) {
  const n = norm(name);
  const key = lines?.find((l) => norm(l.item) === n || norm(l.label) === n)?.key || keyOf(name) || n;
  if (!key) return null;
  (book()[key] ||= {})[store] = { price: p.price, size: p.size || null, unit: p.unit || '', kg: !!p.kg, product: p.product || '', code: p.code || '', src: p.src, at: Date.now(), ...(p.until ? { until: p.until } : {}), ...(p.note ? { note: p.note } : {}) };
  return key;
}
function totals(lines, store) {
  const buy = lines.filter((l) => !l.home), got = buy.map((l) => costAt(l, store));
  const left = buy.filter((l, i) => !got[i]);
  return { buy, sum: got.reduce((a, k) => a + (k?.total || 0), 0), priced: got.filter(Boolean).length, old: got.filter((k) => k?.old).length, approx: got.some((k) => k?.approx), left, guess: left.reduce((a, l) => a + (l.guess || 0), 0), unguessed: left.filter((l) => !l.guess).length };
}
// Cheapest shop for each item, and what that saves against your usual shop.
export function bestMix(lines, stores, home) {
  let sum = 0, saved = 0, both = 0, n = 0; const at = {};
  for (const l of lines.filter((x) => !x.home)) {
    const all = stores.map((s) => costAt(l, s.id)).filter(Boolean).sort((a, b) => a.total - b.total);
    if (!all.length) continue;
    n++; sum += all[0].total; (at[all[0].store] ||= []).push(l.item);
    const h = all.find((k) => k.store === home);
    if (h && all.length > 1) { both++; saved += h.total - all[0].total; }
  }
  return { sum, saved, both, n, at };
}

// ---------- screens ----------
export function dinnersView(tab) {
  const t = ['prices', 'cart'].includes(tab) ? tab : 'plan';
  const d = D(), lines = basket(), good = d.slots.filter((s) => s.state === 'good').length, sum = totals(lines, usual());
  const tabs = [['plan', 'DINNERS', d.slots.length ? `${good}/${d.slots.length}` : ''], ['prices', 'PRICES', sum.buy.length ? `${sum.priced}/${sum.buy.length}` : ''], ['cart', 'SHOP', c.db.cart?.items?.length || '']];
  return `<header class="top"><button class="icon-btn" data-go="#/plan" aria-label="Back to the meal plan">◀</button><div class="title">BUDGET DINNERS${d.slots.length || c.db.cart ? `<small class="dn-head">${[sum.priced ? `${cash(sum.sum)} of ${cash(+d.budget)}` : '', c.db.cart?.total ? `cart ${cash(c.db.cart.total)}` : '', d.slots.length ? `${good} of ${d.slots.length} good` : ''].filter(Boolean).map(esc).join(' · ')}</small>` : ''}</div></header>
  <main class="dn">
    <div class="seg-ctl">${tabs.map(([k, n, b]) => `<button data-dn="tab" data-v="${k}" class="${t === k ? 'on' : ''}">${n}${b ? ` <i>${b}</i>` : ''}</button>`).join('')}</div>
    ${t === 'plan' ? planTab(d, lines, sum, good) : t === 'prices' ? pricesTab(d, lines, sum) : cartTab(d, lines)}
  </main>`;
}

const chip = (on, act, v, label = v) => `<button class="chip${on ? ' on' : ''}" aria-pressed="${!!on}" data-dn="${act}" data-v="${esc(v)}">${esc(label)}</button>`;
const numBox = (id, label, v, min, max) => `<label class="dn-num"><span>${label}</span><input class="field" type="number" inputmode="numeric" min="${min}" max="${max}" data-dnf="${id}" value="${v}"></label>`;

function planTab(d, lines, sum, good) {
  const r = d.rules, busy = ui.busy === 'plan', favs = c.db.recipes.filter((x) => x.fav).length;
  const bits = [r.allergy.length || r.other ? '⚠ ' + allergyWords().join(', ') : '', r.never ? 'no ' + split(r.never).join(', ') : '', r.minutes ? `under ${r.minutes} min` : '', r.veg ? `${r.veg} veggie` : '', r.kids ? 'kid-friendly' : '', r.cook.length ? r.cook.join(', ') : ''].filter(Boolean);
  const missing = d.slots.length ? d.want.filter((w) => !d.slots.some((s) => covers(s, w))) : [];
  return `
    <div class="panel"><div class="h">THIS WEEK I’D LIKE…</div>
      <div class="row"><input class="field grow" id="dnWant" maxlength="60" placeholder="a form of taco this week" aria-label="What would you like?"><button class="btn" data-dn="want">ADD</button></div>
      <div class="chips" style="margin-top:10px">${d.want.map((w) => `<button class="chip on" data-dn="unwant" data-v="${esc(w)}" aria-label="Remove ${esc(w)}">${esc(w)} ✕</button>`).join('')}${CRAVE.filter((w) => !d.want.includes(w)).map((w) => chip(false, 'want', w, '+ ' + w)).join('')}</div>
    </div>
    <div class="panel"><div class="dn-nums">${numBox('budget', 'BUDGET $', d.budget, 5, 2000)}${numBox('nights', 'DINNERS', d.nights, 1, 7)}${numBox('family', 'PEOPLE', d.family, 1, 20)}</div>
      <label class="lbl">My shops</label><div class="chips">${STORES.slice(0, 7).map((s) => chip(d.stores.includes(s.id), 'store', s.id, s.name)).join('')}</div>
      <div class="row" style="margin-top:10px"><label class="grow small" for="dnArea">First 3 characters of your postal code<span class="small muted" style="display:block">Finds your local flyers. That’s all that gets sent.</span></label><input class="field dn-area" id="dnArea" data-dnf="area" maxlength="7" autocapitalize="characters" autocomplete="off" placeholder="T5J" value="${esc(d.area)}"></div>
      <div class="seg-ctl" style="margin-top:12px">${[[MIX, 'CHEAPEST MIX OF SHOPS'], ['one', 'ONE SHOP']].map(([k, n]) => `<button data-dn="mode" data-v="${k}" class="${d.mode === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${d.mode === 'one' ? `<select class="field" data-dnf="store" aria-label="Which shop" style="width:100%;margin-top:8px">${mine().map((s) => `<option value="${esc(s.id)}" ${s.id === d.store ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
      <div class="seg-ctl" style="margin-top:12px">${[['new', 'ALL NEW'], ['fav', 'START WITH FAVOURITES']].map(([k, n]) => `<button data-dn="style" data-v="${k}" class="${d.style === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <p class="hint">${d.style === 'new' ? 'Nothing from your cookbook or past plans.' : favs ? `Uses up to <input class="field dn-in" type="number" min="1" max="7" data-dnf="favN" value="${d.favN}" aria-label="How many favourites"> of your ${favs} favourite${favs === 1 ? '' : 's'}, then new ideas.` : 'You have no favourites yet. Tap the star on a recipe to add one.'}</p>
      <button class="morerow dn-rules" data-dn="open" data-v="rules" aria-expanded="${!!ui.open.rules}"><span class="grow"><b>FOOD RULES</b><span class="small muted">${esc(bits.join(' · ') || 'Allergies, dislikes, proteins, equipment')}</span></span><span>${ui.open.rules ? '▲' : '▼'}</span></button>
      ${ui.open.rules ? rulesForm(r) : ''}
      ${busy ? `<div class="loading">${chef(56)}<div class="loadbar"><i></i></div><span class="px small"><span id="dnPhase">${esc(ui.phase || 'PLANNING')}</span>… <b id="dnClock">0</b> S</span><button class="btn ghost" data-dn="cancel" style="margin-top:8px">CANCEL</button></div>`
        : `<button class="btn ai block" data-dn="plan" style="margin-top:12px">${!d.slots.length ? `✨ FIND DINNERS FOR $${d.budget}` : good === d.slots.length ? '✨ PLAN A NEW WEEK' : good ? '✨ REPLACE THE ONES NOT RATED GOOD' : '✨ PLAN AGAIN'}</button>`}
      ${ui.error ? `<div class="flag bad" style="margin-top:10px">${esc(ui.error)}</div>` : ''}
    </div>
    ${ui.note ? `<div class="flag warn">${esc(ui.note)}</div>` : ''}
    ${missing.length ? `<div class="flag warn">Nothing here covers ${missing.map((m) => `“${esc(m)}”`).join(' or ')} yet. Tap 👎 on a dinner to swap it.</div>` : ''}
    ${d.slots.length ? `
      <div class="panel dn-sum"><div class="row"><b class="px grow">${good} OF ${d.slots.length} GOOD</b><b class="px">${cash(sum.sum)}</b></div>
        <div class="quest"><i style="width:${Math.round((good / d.slots.length) * 100)}%"></i></div>
        <p class="small">${sum.priced ? `Real prices at ${esc(shopName(usual()))} for <b>${sum.priced} of ${sum.buy.length}</b> items${sum.approx ? ', some approx' : ''}${sum.old ? `, ${sum.old} over a week old` : ''}.` : 'No real prices yet.'} Budget ${cash(+d.budget)}.</p>
        ${sum.left.length ? `<p class="small muted">Not priced: ${sum.left.length}.${sum.guess ? ` The AI’s rough guess for ${sum.left.length - sum.unguessed} of those is about $${Math.round(sum.guess)}, not counted above.` : ''}</p>` : ''}
        ${sum.sum > d.budget ? `<div class="flag bad">Over budget by ${cash(sum.sum - d.budget)}.</div>` : sum.sum + sum.guess > d.budget ? '<div class="flag warn">This could go over budget once everything is priced.</div>' : ''}
        ${sum.sum + sum.guess <= d.budget && sum.priced && !sum.unguessed ? `<div class="flag good">Fits your budget${sum.left.length ? ', counting the rough guesses' : ` with ${cash(d.budget - sum.sum)} to spare`}.</div>` : ''}
        ${sum.left.length ? checkButton() : ''}
        <button class="btn alt block" data-dn="tab" data-v="prices">💲 COMPARE SHOPS</button></div>
      ${d.slots.map((s) => slotCard(s, lines, d)).join('')}
      ${homeList(lines)}
      ${good ? `<button class="btn block" data-dn="tolist">🛒 ADD ${good === d.slots.length ? 'THEM' : `THE ${good} GOOD ONE${good > 1 ? 'S' : ''}`} TO MY GROCERY LIST</button>` : ''}` : ''}
    ${ideasPanel(d)}`;
}
const checkButton = () => (ui.busy === 'check' ? `<p class="px small" style="margin-top:10px">CHECKING SHOPS… <b id="dnClock">0</b> S</p>` : `<button class="btn block" data-dn="check" ${ui.busy ? 'disabled' : ''}>🔍 CHECK MY SHOPS FOR PRICES</button>`);
const covers = (s, w) => { const a = norm(s.covers), b = norm(w); return (!!a && (a === b || a.includes(b) || b.includes(a))) || norm(s.title).includes(b.replace(/s$/, '')); };
function homeList(lines) {
  const at = lines.filter((l) => l.home);
  return at.length ? `<div class="panel"><div class="h">🏠 USING FROM YOUR KITCHEN</div><p class="small muted">Not in the shop. Check you have enough, or tap one to buy it.</p><div class="chips" style="margin-top:8px">${at.map((l) => chip(false, 'buy', l.key, l.label)).join('')}</div></div>` : '';
}
function slotCard(s, lines, d) {
  let cost = 0, open = 0;
  for (const l of lines.filter((x) => !x.home && x.from.includes(s.title))) { const k = costAt(l, usual()); if (k) cost += k.total / l.from.length; else open++; }
  const busy = ui.busy === s.id;
  return `<div class="panel dn-slot${s.state === 'good' ? ' good' : ''}"><div class="row"><b class="grow">${s.rid ? `<a href="#/r/${esc(s.rid)}">${esc(s.title)}</a>` : esc(s.title)}</b>${s.fav ? '<span class="tag">FAVOURITE</span>' : s.state === 'good' ? '<span class="tag">SAVED</span>' : ''}</div>
    <p class="small">${esc(s.desc || '')}</p>
    <p class="small muted">${[s.minutes ? minutesText(s.minutes) : '', s.method, s.covers ? `for “${s.covers}”` : ''].filter(Boolean).map(esc).join(' · ')}</p>
    <p class="small">${cost ? `<b>${cash(cost)}</b> · ${cash(cost / d.family)} a serving${open ? ` <span class="muted">+ ${open} unpriced</span>` : ''}` : '<span class="muted">Not priced yet</span>'}</p>
    <button class="pill" data-dn="open" data-v="${s.id}">${ui.open[s.id] ? '▲ hide ingredients' : `▼ ${s.ing.length} ingredients`}</button>
    ${ui.open[s.id] ? `<ul class="dn-ing">${s.ing.map((i) => `<li>${i.qty == null ? '' : `<b class="amt">${esc(amountText({ qty: i.qty, unit: i.unit || '', item: i.item }, 1, 'orig'))}</b> `}${esc(i.item)}</li>`).join('')}</ul>` : ''}
    ${busy ? `<p class="px small" style="margin-top:10px">${s.state === 'saving' ? 'WRITING THE RECIPE' : 'FINDING ANOTHER'}… <b id="dnClock">0</b> S</p>`
      : s.state === 'good' ? `<div class="row" style="margin-top:10px"><span class="grow small">👍 ${s.day ? `On your plan for ${esc(new Date(s.day + 'T12:00').toLocaleDateString('en-CA', { weekday: 'long' }))}` : 'Locked in'}</span><button class="pill" data-dn="unlock" data-v="${s.id}">change</button></div>`
      : `<div class="row" style="margin-top:10px"><button class="btn good grow" data-dn="good" data-v="${s.id}" ${ui.busy ? 'disabled' : ''}>👍 GOOD</button><button class="btn ghost grow" data-dn="bad" data-v="${s.id}" ${ui.busy ? 'disabled' : ''}>👎 NOT GOOD</button></div>`}
  </div>`;
}
function rulesForm(r) {
  const bad = Object.values(D().ratings).filter((x) => x.v === 'bad');
  return `<div class="dn-form">
    <label class="lbl">Allergies (never used)</label><div class="chips">${Object.keys(ALLERGENS).map((a) => chip(r.allergy.includes(a), 'allergy', a)).join('')}</div>
    <input class="field" data-dnf="other" value="${esc(r.other)}" placeholder="Other allergies, separated by commas" aria-label="Other allergies">
    <p class="hint">The AI is told, and Recipix checks every ingredient by name. It can’t see inside packets, so always read the label.</p>
    <label class="lbl" for="dnNever">No…</label><input class="field" id="dnNever" data-dnf="never" value="${esc(r.never)}" placeholder="mushrooms, olives">
    <label class="lbl">Proteins (tap to change)</label><div class="chips">${Object.keys(PROTEIN).map((p) => { const v = r.protein[p]; return `<button class="chip${v ? ' on ' + v : ''}" data-dn="protein" data-v="${p}">${p}${v ? `: ${{ use: 'use', have: 'have it', avoid: 'avoid' }[v]}` : ''}</button>`; }).join('')}</div>
    <label class="lbl">Cooking with (none picked = anything)</label><div class="chips">${COOK.map((k) => chip(r.cook.includes(k), 'cook', k)).join('')}</div>
    <div class="dn-nums" style="margin-top:12px">${numBox('veg', 'VEGGIE NIGHTS', r.veg, 0, 7)}${numBox('minutes', 'MAX MINUTES', r.minutes || '', 0, 600)}</div>
    <label class="row small" style="gap:8px;margin-top:10px"><input type="checkbox" data-dnf="kids" ${r.kids ? 'checked' : ''}> Kid-friendly</label>
    ${D().gone.length ? `<button class="pill" data-dn="ungone" style="margin-top:12px">↺ allow the ${D().gone.length} idea${D().gone.length > 1 ? 's' : ''} I said never to</button>` : ''}
    ${bad.length ? `<label class="lbl">Not good (tap to allow again)</label><div class="chips">${bad.map((b) => chip(false, 'forgive', norm(b.t), b.t + ' ↺')).join('')}</div>` : ''}
  </div>`;
}

function pricesTab(d, lines, sum) {
  if (!sum.buy.length) return '<div class="panel"><p>Plan some dinners or add things to your grocery list, then compare prices here.</p></div>';
  const stores = mine(), mix = bestMix(lines, stores, d.store), rows = stores.map((s) => ({ s, t: totals(lines, s.id) }));
  const waiting = c.db.shopReq?.kind === 'prices' ? c.db.shopReq : null;
  return `
    <div class="panel"><div class="h">COMPARE SHOPS</div>
      ${rows.map(({ s, t }) => `<div class="setrow"><div class="grow"><b>${esc(s.name)}${s.id === d.store ? ' ★' : ''}</b><span class="small muted">${t.priced ? `${t.priced} of ${t.buy.length} items priced${t.old ? `, ${t.old} over a week old` : ''}` : 'no prices yet'}</span></div><b class="px">${t.priced ? (t.approx ? '≈ ' : '') + cash(t.sum) : '—'}</b></div>`).join('')}
      ${mix.n ? `<div class="flag good" style="margin-top:10px"><b>Cheapest mix: ${cash(mix.sum)}</b> for the ${mix.n} priced item${mix.n > 1 ? 's' : ''}.${mix.both ? (mix.saved > 0.004 ? ` That saves ${cash(mix.saved)} against ${esc(storeBy(d.store).name)}, going by the ${mix.both} item${mix.both > 1 ? 's' : ''} priced at both.` : ` ${esc(storeBy(d.store).name)} is already cheapest where you can compare.`) : ' Add prices from a second shop to see savings.'}</div>
        ${Object.keys(mix.at).length > 1 ? Object.entries(mix.at).map(([id, items]) => `<p class="small" style="margin-top:6px"><b>${esc(storeBy(id).name)}:</b> ${items.map(esc).join(', ')}</p>`).join('') : ''}` : ''}
      <p class="hint">Totals only include real prices, so a shop with fewer items priced looks cheaper than it is.</p>
      <button class="pill" data-dn="open" data-v="stores">${ui.open.stores ? '▲ done' : '⚙ choose shops'}</button>
      ${ui.open.stores ? `<div class="chips" style="margin-top:10px">${allStores().map((s) => chip(d.stores.includes(s.id), 'store', s.id, s.name)).join('')}</div>
        <div class="row" style="margin-top:10px"><input class="field grow" id="dnStore" maxlength="30" placeholder="Another shop" aria-label="Another shop"><button class="btn" data-dn="addstore">ADD</button></div>
        <label class="lbl">My usual shop ★</label><select class="field" data-dnf="store">${stores.map((s) => `<option value="${esc(s.id)}" ${s.id === d.store ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
    </div>
    <div class="panel"><div class="h">GET REAL PRICES</div>
      ${checkButton()}
      <p class="hint">Looks through this week’s flyers near ${d.area ? esc(d.area) : 'you'} and Walmart’s online prices. Flyers only list what’s featured, so some items won’t have a price at every shop. Costco prices are flyer only and need a membership. The flyers come from Flipp’s public search, which isn’t an official service for apps and could stop working.</p>
      ${!d.area ? '<div class="flag warn">Add the start of your postal code on the DINNERS tab first.</div>' : ''}
      <button class="btn ghost block" data-dn="askprices" style="margin-top:12px">🔌 OR ASK A CONNECTED AI FOR ${esc(storeBy(d.store).name.toUpperCase())} PRICES</button>
      ${waiting ? sayBox('Check my Recipix request and send me the prices.', `Waiting for ${waiting.items.length} price${waiting.items.length > 1 ? 's' : ''} from ${storeBy(waiting.sid).name}.`) : ''}
      <div class="row" style="margin-top:12px"><select class="field grow" data-dnf="readStore" aria-label="Which shop is the photo from?">${stores.map((s) => `<option value="${esc(s.id)}" ${s.id === (ui.readStore || d.store) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        <label class="btn ghost" style="text-align:center">${ui.reading ? 'READING…' : '📷 PHOTO'}<input type="file" id="dnPhoto" accept="image/*" multiple hidden ${ui.reading ? 'disabled' : ''}></label></div>
      <p class="hint">A flyer, shelf label, receipt, or a screenshot of the Walmart app. The AI reads the prices and you check them before they’re saved.${ui.reading ? ' <b id="dnClock">0</b> s' : ''}</p>
      <button class="btn ghost block" data-dn="flyers">📰 SEE THIS WEEK’S FLYERS (FLIPP)</button>
      ${ui.read ? readBox() : ''}
    </div>
    <div class="panel"><div class="h">ITEMS · ${sum.buy.length}</div><p class="small muted">Tap one to type a price or look it up.</p>
      ${sum.buy.map((l) => {
        const best = stores.map((s) => costAt(l, s.id)).filter(Boolean).sort((a, b) => a.total - b.total)[0], on = ui.line === l.key;
        return `<div class="dn-line${on ? ' on' : ''}"><button data-dn="line" data-v="${esc(l.key)}" aria-expanded="${on}"><span class="grow">${esc(l.label)}</span>${best ? `<b>${best.approx ? '≈ ' : ''}${cash(best.total)}</b><span class="small muted">${esc(storeBy(best.store).name)}</span>` : `<span class="small muted">${l.guess ? `not priced (guess ~$${Math.round(l.guess) || 1})` : 'not priced'}</span>`}</button>
          ${on ? `<div class="dn-edit">${stores.map((s) => { const e = book()[l.key]?.[s.id], k = costAt(l, s.id); return `<div class="dn-shop"><b class="small">${esc(s.name)}</b><button class="pill" data-dn="look" data-v="${esc(s.id)}" data-item="${esc(l.item)}">↗ ${s.find ? 'look up' : 'flyers'}</button>
            <input class="field" inputmode="decimal" placeholder="$ price" aria-label="Price at ${esc(s.name)}" id="dnp-${esc(s.id)}" value="${e?.price ? e.price : ''}"><input class="field" placeholder="size, e.g. 900 g" aria-label="Pack size at ${esc(s.name)}" id="dns-${esc(s.id)}" value="${e?.price ? (e.kg ? 'per kg' : e.size ? `${e.size}${e.unit ? ' ' + e.unit : ''}` : '') : ''}">
            ${e?.price ? `<p class="small muted">${[e.product, e.note, k ? (k.approx ? (e.kg ? 'approx, by weight' : 'pack size not given') : `${k.packs} × ${cash(e.price)}`) : e.kg ? 'sold by weight, so not counted' : 'offer has ended', `${e.src || 'typed in'}, ${ago(e.at)}`].filter(Boolean).map(esc).join(' · ')}</p>` : ''}</div>`; }).join('')}
            <div class="row"><button class="btn grow" data-dn="saveline" data-v="${esc(l.key)}">SAVE</button><button class="btn ghost" data-dn="have" data-v="${esc(l.key)}">🏠 HAVE IT</button></div></div>` : ''}</div>`;
      }).join('')}</div>
    ${homeList(lines)}`;
}
const ago = (t) => { const n = Math.floor((Date.now() - t) / 86400000); return n < 1 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
const sayBox = (say, status) => `<div class="flag info" style="margin-top:10px">${esc(status)} Now tell your AI:</div><div class="row"><p class="cn-say grow">“${esc(say)}”</p><button class="btn alt" data-dn="copy" data-v="${esc(say)}">COPY</button></div><button class="pill" data-dn="unask">✕ cancel the request</button>`;
const readBox = () => `<div style="margin-top:12px"><b class="small">${ui.read.rows.length ? `Found ${ui.read.rows.length}. Untick anything wrong.` : 'No clear prices in that photo. Try a closer, sharper one.'}</b>
  ${ui.read.seen ? `<div class="flag warn">This looks like ${esc(ui.read.seen)}, but you picked ${esc(storeBy(ui.read.store).name)}. Prices will be saved under ${esc(storeBy(ui.read.store).name)}.</div>` : ''}
  ${ui.read.rows.map((r, i) => `<label class="row small dn-read"><input type="checkbox" data-dnread="${i}" ${r.off ? '' : 'checked'}><span class="grow"><b>${esc(r.item)}</b> ${esc(r.product)}</span><b>${cash(r.price)}${r.kg ? '/kg' : ''}</b><span class="muted">${r.size ? `${r.size} ${esc(r.unit)}` : ''}</span></label>`).join('')}
  <div class="row" style="margin-top:8px">${ui.read.rows.length ? `<button class="btn good grow" data-dn="saveread">SAVE FOR ${esc(storeBy(ui.read.store).name.toUpperCase())}</button>` : ''}<button class="btn ghost" data-dn="dropread">DISCARD</button></div></div>`;

// Orders move along these steps; the AI reports them, or you tap them yourself.
const STEPS = ['placed', 'picking', 'ready', 'collected'], STEP_NAME = { placed: 'PLACED', picking: 'BEING PICKED', ready: 'READY', collected: 'PICKED UP' };
const SAY = { cart: 'Check my Recipix request and grab my groceries.', edit: 'Check my Recipix request and update my cart.', clear: 'Check my Recipix request and clear my cart.', check: 'Check my Recipix request and send me my cart and orders.' };
const DOING = { cart: 'fill your cart', edit: 'change your cart', clear: 'empty your cart', check: 'read your cart and orders' };
const LATE = 15 * 60000;
function cartTab(d, lines) {
  const s = storeBy(d.store), cart = c.db.cart, req = c.db.shopReq && c.db.shopReq.kind !== 'prices' ? c.db.shopReq : null, buy = lines.filter((l) => !l.home), bad = buy.map((l) => [l, allergenIn(l.item)]).filter((x) => x[1]);
  const orders = [...(c.db.orders || [])].sort((x, y) => y.at - x.at), live = orders.filter((o) => o.status !== 'collected' && Date.now() - o.at < WEEK), past = orders.filter((o) => !live.includes(o));
  return `
    ${req ? `<div class="panel"><div class="h">⏳ WAITING FOR YOUR AI</div>${sayBox(SAY[req.kind], `Ready for your AI to ${DOING[req.kind]} at ${req.store}.`)}
      ${Date.now() - req.at > LATE ? '<div class="flag warn" style="margin-top:10px">Nothing back yet. Did you tell your AI? If it says there’s no request, <button class="pill" data-dn="resend">send it again</button></div>' : '<p class="hint">This page updates by itself when the answer comes in.</p>'}</div>` : ''}
    ${shopLists(buy)}
    <button class="morerow dn-rules" data-dn="open" data-v="aicart" aria-expanded="${!!ui.open.aicart}" style="margin-bottom:14px"><span class="grow"><b>HAVE AN AI THAT FILLS CARTS?</b><span class="small muted">Optional. For example Muse with PC Express.</span></span><span>${ui.open.aicart ? '▲' : '▼'}</span></button>
    ${!ui.open.aicart ? '' : `<div class="panel"><div class="h">🛒 FILL A REAL CART</div>
      <p class="small">Your connected AI adds these ${buy.length} items to your ${esc(s.name)} cart. It can’t order: you check the cart and place the pickup yourself.</p>
      ${bad.length ? `<div class="flag bad">Blocked: ${bad.map(([l, x]) => `${esc(l.item)} (${esc(x)})`).join(', ')} clashes with your allergies. Take it off the list first.</div>`
        : req ? '' : `<button class="btn block" data-dn="askcart" style="margin-top:10px" ${buy.length ? '' : 'disabled'}>LET MY AI GRAB THEM</button><button class="btn ghost block" data-dn="askcheck" style="margin-top:8px">↻ SHOW MY CART AND ORDERS</button>`}
      <p class="hint">Needs an AI with a grocery connection for that shop. <button class="pill" data-go="#/connect">connect an AI</button></p></div>`}
    ${live.map(orderCard).join('')}
    ${cart ? cartPanel(cart, req) : ''}
    ${past.length ? `<div class="panel"><div class="h">PAST ORDERS · ${past.length}</div>${past.map((o) => `<div class="setrow"><button class="dn-order grow" data-dn="open" data-v="o-${esc(o.id)}" aria-expanded="${!!ui.open['o-' + o.id]}"><b>${esc(o.store)}</b> <span class="small muted">${new Date(o.at).toLocaleDateString('en-CA')} · ${o.items.length} item${o.items.length === 1 ? '' : 's'}</span></button><b>${o.total ? cash(o.total) : ''}</b></div>
      ${ui.open['o-' + o.id] ? `<ul class="dn-ing">${o.items.map((i) => `<li>${i.qty > 1 ? i.qty + ' × ' : ''}${esc(i.product)}</li>`).join('')}</ul><div class="row" style="margin:8px 0"><button class="pill" data-dn="again" data-v="${esc(o.id)}">🛒 add these to my list</button><button class="pill" data-dn="forget" data-v="${esc(o.id)}">✕ forget</button></div>` : ''}`).join('')}</div>` : ''}`;
}
// What to get where: the cheapest shop for each item (or your one shop).
function shopLists(buy) {
  const by = {}, none = [];
  for (const l of buy) { const k = costAt(l, usual()); if (k) (by[k.store] ||= []).push([l, k]); else none.push(l); }
  const row = (l, k, sid) => `<div class="setrow"><div class="grow"><b>${esc(l.label)}</b>${((x) => (x ? ` <b class="dn-al">⚠ ${esc(x)}</b>` : ''))(allergenIn(`${l.item} ${k?.e.product || ''}`))}${k ? `<span class="small muted">${k.packs > 1 ? k.packs + ' × ' : ''}${esc(k.e.product || '')}${k.e.note ? ` · ${esc(k.e.note)}` : ''}</span>` : ''}</div>${k ? `<b>${k.approx ? '≈ ' : ''}${cash(k.total)}</b>` : ''}<button class="pill" data-dn="look" data-v="${esc(sid)}" data-item="${esc(l.item)}" aria-label="Look up ${esc(l.item)}">↗</button></div>`;
  return `${Object.entries(by).map(([id, rows]) => `<div class="panel"><div class="row"><div class="h grow">${esc(storeBy(id).name.toUpperCase())} · ${rows.length}</div><b class="px">${cash(rows.reduce((a, [, k]) => a + k.total, 0))}</b></div>${rows.map(([l, k]) => row(l, k, id)).join('')}</div>`).join('')}
    ${none.length ? `<div class="panel"><div class="h">NO PRICE YET · ${none.length}</div>${none.map((l) => row(l, null, D().store)).join('')}</div>` : ''}
    ${buy.length ? '<p class="hint" style="margin:0 0 14px">↗ opens that item at the shop. Shops don’t let other apps fill your cart, so you add things there yourself.</p>' : '<div class="panel"><p>Plan some dinners first and your shopping appears here, split by shop.</p></div>'}`;
}
function cartPanel(cart, req) {
  const n = Object.keys(ui.edits).length, est = cart.est ? cart.items.filter((i) => i.price && cart.est[norm(i.item)]) : [];
  const was = est.reduce((x, i) => x + cart.est[norm(i.item)], 0), now = est.reduce((x, i) => x + i.price, 0);
  return `<div class="panel"><div class="h">IN YOUR ${esc(String(cart.store).toUpperCase())} CART</div><p class="small muted">As ${esc(cart.via || 'your AI')} last saw it, ${ago(cart.at)} at ${clockTime(cart.at)}. Changes made in the shop’s app don’t show here.</p>
      ${cart.items.map((i, k) => { const q = ui.edits[k] ?? i.qty, off = q === 0, al = allergenIn(`${i.item} ${i.product}`); return `<div class="dn-cart${off ? ' off' : ''}"><span class="grow">${esc(i.product)}${al ? ` <b class="dn-al">⚠ ${esc(al)}</b>` : ''}<span class="small muted">${i.price ? cash(i.price) : ''}${ui.edits[k] != null ? ` · was ${i.qty}` : ''}</span></span>
        ${req ? `<b>× ${i.qty}</b>` : `<span class="dn-qty"><button data-dn="qty" data-v="${k}" data-by="-1" aria-label="One less ${esc(i.product)}" ${off ? 'disabled' : ''}>−</button><b>${off ? 'gone' : q}</b><button data-dn="qty" data-v="${k}" data-by="1" aria-label="One more ${esc(i.product)}">+</button><button data-dn="qty" data-v="${k}" data-by="x" aria-label="${off ? 'Keep' : 'Remove'} ${esc(i.product)}">${off ? '↺' : '✕'}</button></span>`}</div>`; }).join('') || '<p class="small">It’s empty.</p>'}
      ${cart.total ? `<div class="setrow"><b class="grow px">TOTAL</b><b class="px">${cash(cart.total)}</b></div>` : ''}
      ${est.length ? `<p class="small">${Math.abs(now - was) < 0.01 ? 'Exactly what Recipix expected' : `<b>${cash(Math.abs(now - was))} ${now > was ? 'more' : 'less'}</b> than Recipix expected`} for the ${est.length} item${est.length > 1 ? 's' : ''} it had prices for.</p>` : ''}
      ${cart.missing?.length ? `<div class="flag warn">Couldn’t get: ${cart.missing.map(esc).join(', ')}</div>` : ''}
      ${n ? `<div class="flag info">${n} change${n > 1 ? 's' : ''} not in the real cart yet.</div><div class="row"><button class="btn grow" data-dn="askedit">SEND ${n > 1 ? 'THEM' : 'IT'} TO MY AI</button><button class="btn ghost" data-dn="unedit">UNDO</button></div>` : cart.items.length ? `
      <button class="btn good block" data-dn="shop" data-v="${esc(cart.sid)}" style="margin-top:10px">↗ REVIEW AND CHECK OUT AT THE SHOP</button>
      <button class="btn alt block" data-dn="placed" style="margin-top:8px">✓ I’VE PLACED THIS ORDER</button>` : ''}
      <div class="row" style="margin-top:10px">${cart.items.length && !req && !n ? `<button class="pill${ui.sure ? ' dn-sure' : ''}" data-dn="askclear">${ui.sure ? 'Tap again to empty the real cart' : '🗑 empty the real cart'}</button>` : ''}<button class="pill" data-dn="dropcart">✕ hide this</button></div></div>`;
}
const clockTime = (t) => new Date(t).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', hour12: false });
function orderCard(o) {
  const k = Math.max(0, STEPS.indexOf(o.status));
  return `<div class="panel dn-slot good"><div class="row"><b class="grow">${esc(o.store)} order</b><b class="px">${o.total ? cash(o.total) : ''}</b></div><p class="small muted">${ago(o.at)}, ${o.items.length} item${o.items.length === 1 ? '' : 's'}${o.pickup ? ` · pickup ${esc(o.pickup)}` : ''}</p>
    <div class="dn-steps">${STEPS.map((x, i) => `<button class="${i <= k ? 'on' : ''}" data-dn="step" data-id="${esc(o.id)}" data-v="${x}" aria-pressed="${i === k}">${STEP_NAME[x]}</button>`).join('')}</div>
    <p class="hint">Your AI can update this, or tap the step yourself.</p><button class="pill" data-dn="forget" data-v="${esc(o.id)}">✕ remove</button></div>`;
}
function addOrder(o) {
  const list = (c.db.orders ||= []), i = list.findIndex((x) => x.id === o.id);
  if (i >= 0) list[i] = { ...list[i], ...o, items: o.items?.length ? o.items : list[i].items, at: list[i].at }; else list.push(o);
  c.db.orders = list.sort((x, y) => y.at - x.at).slice(0, 25);
}

// Dishes that fit the rules but aren't in the plan. Never priced until added.
function ideasPanel(d) {
  const busyNow = ui.busy === 'ideas', card = (x, where) => `<div class="dn-idea"><b>${esc(x.title)}</b><p class="small">${esc(x.desc || '')}</p><p class="small muted">${[x.minutes ? minutesText(x.minutes) : '', x.method].filter(Boolean).map(esc).join(' · ')}</p>
    <div class="row"><button class="pill" data-dn="ideaadd" data-v="${x.id}">+ add to plan</button>${where === 'ideas' ? `<button class="pill" data-dn="idealater" data-v="${x.id}">🔖 later</button>` : ''}<button class="pill" data-dn="ideagone" data-v="${x.id}">✕ never</button></div></div>`;
  return `<div class="panel"><div class="h">💡 MORE MEAL IDEAS</div>
    ${d.ideas.map((x) => card(x, 'ideas')).join('') || '<p class="small muted">Extra dishes that fit your food rules.</p>'}
    ${busyNow ? '<p class="px small" style="margin-top:10px">THINKING… <b id="dnClock">0</b> S</p>' : `<button class="btn ghost block" data-dn="shuffle" style="margin-top:10px" ${ui.busy ? 'disabled' : ''}>${d.ideas.length ? '🔀 SHUFFLE' : '💡 SHOW ME SOME'}</button>`}
    ${d.later.length ? `<button class="pill" data-dn="open" data-v="later" style="margin-top:10px">${ui.open.later ? '▲' : '▼'} saved for later · ${d.later.length}</button>${ui.open.later ? d.later.map((x) => card(x, 'later')).join('') : ''}` : ''}</div>`;
}

// For the cookbook and grocery list screens.
export function recipeCost(r) {
  if (!Object.keys(book()).length) return null;
  const d = D(), l = buildList([r], [{ rid: r.id, servings: r.servings }], [], 'orig', c.pantrySet()).flatMap((s) => s.lines).filter((x) => !x.pantry).map((x) => ({ key: x.key, need: x.need || {} }));
  const got = l.map((x) => costAt(x, d.store)).filter(Boolean);
  return got.length ? { sum: got.reduce((a, k) => a + k.total, 0), all: got.length === l.length } : null;
}
export const allergyFlag = (item) => (c.db.dinner ? allergenIn(item) : null);

// ---------- doing things ----------
let clock;
function busy(what) {
  ui.busy = what; ui.error = null; ui.since = Date.now();
  clearInterval(clock);
  if (what) clock = setInterval(() => { const el = document.getElementById('dnClock'); if (el) el.textContent = Math.round((Date.now() - ui.since) / 1000); }, 500);
}
const here = () => location.hash.startsWith('#/dinners');
const redraw = () => { if (here()) c.rerender(); };
const asLine = (i) => `${i.qty == null ? '' : amountText({ qty: i.qty, unit: i.unit || '', item: i.item }, 1, 'orig') + ' '}${i.item}`;

const phase = (t) => { ui.phase = t; const el = document.getElementById('dnPhase'); if (el) el.textContent = t; };
const shopList = () => mine().map(({ id, name }) => ({ id, name }));
// This week's flyer deals on dinner basics, for the AI to plan around.
async function getDeals() {
  const d = D(), r = d.rules;
  if (!d.area) return [];
  const meat = Object.keys(PROTEIN).filter((p) => !['avoid', 'have'].includes(r.protein[p]) && !bannedIn(p)).map((p) => ({ beef: 'ground beef' })[p] || p);
  const items = [...meat, 'pasta', 'rice', 'potatoes', 'onions', 'carrots', 'peppers', 'broccoli', 'frozen vegetables', 'tortillas'].filter((x) => !bannedIn(x)).slice(0, 20);
  try { return (await callFunction('bitrecipe-ai', { task: 'deals', area: d.area, shops: shopList(), items }, { timeoutMs: 90000 })).deals || []; } catch { return []; } // no deals: plan without them
}
// Real prices for everything in the basket that hasn't got a fresh one.
async function checkShops() {
  const d = D(), todo = basket().filter((l) => !l.home && d.stores.some((s) => { const e = entryAt(l.key, s); return !e || Date.now() - e.at > 86400000; }));
  const names = [...new Set(todo.map((l) => l.item))]; let n = 0;
  for (let i = 0; i < names.length; i += 20) {
    const res = await callFunction('bitrecipe-ai', { task: 'shop', area: d.area, shops: shopList(), items: names.slice(i, i + 20) }, { timeoutMs: 140000 });
    const lines = basket();
    for (const p of res.prices || []) {
      const l = lines.find((x) => x.item === p.item);
      if (!l) continue;
      for (const s of d.stores) {
        const now = entryAt(l.key, s);
        if (now && !/^(flyer|online)$/.test(now.src) && Date.now() - now.at < WEEK) continue; // you or your AI gave this one
        const best = p.offers.filter((o) => o.shop === s && !bannedIn(o.product)).map((o) => ({ o, k: costOf(l.need, o) })).sort((a, b) => (a.k ? a.k.total + (a.k.approx && !a.o.kg ? 0.5 : 0) : 1e6) - (b.k ? b.k.total + (b.k.approx && !b.o.kg ? 0.5 : 0) : 1e6))[0];
        if (best) { setPrice(l.item, s, { ...best.o, src: best.o.online ? 'online' : 'flyer' }, lines); n++; }
      }
    }
    c.save();
  }
  return n;
}
async function check() {
  if (ui.busy || needSignIn()) return;
  if (!D().area) { c.toast('Add the first 3 characters of your postal code first'); location.replace('#/dinners'); return; }
  busy('check'); c.rerender();
  try { const n = await checkShops(); busy(null); c.toast(n ? `💲 Found ${n} price${n === 1 ? '' : 's'}` : 'No new prices this time'); } catch (e) { busy(null); c.toast(e.message); }
  c.save(); redraw();
}

// Ask for `count` dinners, then check each one against the rules. Anything that
// breaks a rule is thrown away and asked for once more.
async function askDinners(count, keep, extra = [], deals = []) {
  const d = D(), r = d.rules, by = (v) => Object.keys(PROTEIN).filter((p) => r.protein[p] === v);
  const bad = Object.values(d.ratings).filter((x) => x.v === 'bad').map((x) => x.t), liked = Object.values(d.ratings).filter((x) => x.v === 'good').map((x) => x.t);
  const avoid = [...bad, ...d.gone, ...d.later.map((x) => x.title), ...extra, ...keep.map((s) => s.title), ...(d.style === 'new' ? [...d.past.slice(-40), ...c.db.recipes.map((x) => x.title)] : [])];
  const have = [...(c.db.pantryItems || []).filter((p) => p.qty > 0).map((p) => p.item), ...c.pantrySet()];
  const known = Object.keys(book()).flatMap((k) => (d.mode === MIX ? d.stores : [d.store]).map((s) => [k, s, entryAt(k, s)])).filter(([, , e]) => e && Date.now() - e.at < WEEK).slice(0, 40).map(([k, s, e]) => `${storeBy(s).name}: ${k} $${e.price}${e.kg ? '/kg' : e.size ? ` for ${e.size}${e.unit}` : ''}`);
  const prices = [...deals, ...known];
  const out = [], dropped = [];
  for (let go = 0; go < 2 && out.length < count; go++) {
    const res = await callFunction('bitrecipe-ai', {
      task: 'dinners', count: count - out.length, family: d.family, budget: d.budget, engine: c.db.ai?.engine, allergies: allergyWords(), never: [...split(r.never), ...by('avoid')], want: d.want.filter((w) => ![...keep, ...out].some((s) => covers(s, w))),
      use: by('use'), haveProtein: by('have'), veg: Math.max(0, r.veg - [...keep, ...out].filter((s) => s.vegetarian).length), minutes: r.minutes, kids: r.kids, cook: r.cook, have, prices, taste: c.tasteFor(), plate: c.platesForNew(), liked: d.style === 'fav' ? liked : [],
      keep: [...keep, ...out].map((s) => `${s.title}: ${s.ing.map((i) => i.item).join(', ')}`), avoid: [...dropped.map((x) => x.title), ...avoid].slice(0, 80),
    }, { timeoutMs: 140000 });
    const seen = new Set([...avoid, ...out.map((s) => s.title)].map(norm));
    for (const x of res.dinners || []) {
      const why = problemWith(x.title, x.ingredients) || (seen.has(norm(x.title)) ? 'a repeat' : null);
      if (why) { dropped.push({ title: x.title, why }); continue; }
      seen.add(norm(x.title));
      out.push({ id: uid(), title: x.title, desc: x.desc, minutes: x.minutes, method: x.method, covers: x.covers, vegetarian: x.vegetarian, ing: x.ingredients, state: 'new' });
    }
  }
  return { out: out.slice(0, count), dropped };
}
const noteFor = (want, got) => (got.out.length < want ? `Only ${got.out.length} of ${want} fit your rules${got.dropped.length ? ` (left out ${got.dropped.map((x) => `${x.title}: ${x.why}`).join('; ')})` : ''}. Try again or loosen a rule.` : null);

function needSignIn() { if (signedIn()) return false; c.toast('Sign in to your 128bit account to use this'); c.go('#/settings'); return true; }

async function plan() {
  if (ui.busy || needSignIn()) return;
  let d = D();
  let keep = d.slots.filter((s) => s.state === 'good');
  if (keep.length && keep.length >= d.nights) { if (!confirm('Start a new week? Recipes you rated good stay in your cookbook.')) return; keep = []; }
  if (d.style === 'fav') {
    const favs = c.db.recipes.filter((r) => r.fav && !keep.some((s) => s.rid === r.id) && d.ratings[norm(r.title)]?.v !== 'bad' && !problemWith(r.title, r.ingredients) && !(d.rules.minutes && r.time?.total > d.rules.minutes));
    const room = Math.min(d.nights - keep.length, Math.max(0, d.favN - keep.filter((s) => s.fav).length));
    for (const r of favs.sort(() => Math.random() - 0.5).slice(0, room)) {
      const f = d.family / (r.servings || d.family);
      keep.push({ id: uid(), rid: r.id, fav: true, title: r.title, desc: '', minutes: r.time?.total || 0, method: (r.equipment || [])[0] || '', covers: '', ing: r.ingredients.map((i) => ({ item: i.item, qty: i.qty == null ? null : (i.qty2 ?? i.qty) * f, unit: i.unit || '' })), state: 'new' });
    }
  }
  const n = d.nights - keep.length, run = ++ui.cancel, stopped = () => run !== ui.cancel;
  ui.note = null; ui.open.rules = false; ui.phase = d.area ? 'CHECKING THIS WEEK’S DEALS' : 'PLANNING'; busy('plan'); c.rerender();
  try {
    const deals = n > 0 ? await getDeals() : [];
    if (stopped()) return;
    phase('PLANNING DINNERS');
    const got = n > 0 ? await askDinners(n, keep, [], deals) : { out: [], dropped: [] };
    if (stopped()) return;
    d = D();
    d.slots = [...keep, ...got.out]; d.force = {};
    d.past = [...d.past, ...got.out.map((s) => s.title)].slice(-60);
    ui.note = noteFor(n, got);
    c.track('plan', got.out.length); c.save();
    if (d.area && d.slots.length) {
      const price = async () => { phase('PRICING THE BASKET'); await checkShops().catch((e) => { ui.note = [ui.note, e.message].filter(Boolean).join(' '); }); };
      await price();
      const over = () => { const t = totals(basket(), usual()); return t.sum + t.guess > D().budget; };
      // Too dear? Swap the priciest dinner once for something cheaper.
      const newOnes = D().slots.filter((s) => s.state !== 'good' && !s.fav);
      if (!stopped() && newOnes.length && over()) {
        const lines = basket(), costOfSlot = (s) => lines.filter((l) => !l.home && l.from.includes(s.title)).reduce((x, l) => x + (costAt(l, usual())?.total ?? l.guess ?? 0) / l.from.length, 0);
        const dear = newOnes.sort((x, y) => costOfSlot(y) - costOfSlot(x))[0];
        phase('OVER BUDGET, SWAPPING ONE');
        const alt = await askDinners(1, D().slots.filter((s) => s.id !== dear.id), [dear.title], deals).catch(() => null);
        const k = D().slots.findIndex((s) => s.id === dear.id);
        if (!stopped() && alt?.out[0] && k >= 0) { D().slots[k] = alt.out[0]; await price(); ui.note = [ui.note, `Swapped ${dear.title} for ${alt.out[0].title} to bring the cost down.`].filter(Boolean).join(' '); }
      }
    }
    if (stopped()) { c.save(); return redraw(); }
    busy(null);
  } catch (e) { if (stopped()) return; busy(null); ui.error = e.message; }
  c.save(); redraw();
}

async function shuffle() {
  if (ui.busy || needSignIn()) return;
  const mine = ++ui.cancel;
  busy('ideas'); c.rerender();
  try {
    const got = await askDinners(4, D().slots, D().ideas.map((x) => x.title));
    if (mine !== ui.cancel) return;
    if (got.out.length) D().ideas = got.out; else c.toast('Nothing new fits your rules. Loosen one?');
    busy(null);
  } catch (e) { if (mine !== ui.cancel) return; busy(null); c.toast(e.message); }
  c.save(); redraw();
}

async function rate(id, v) {
  if (ui.busy) return;
  let d = D(), s = d.slots.find((x) => x.id === id);
  if (!s) return;
  if ((v === 'bad' || !s.rid) && needSignIn()) return;
  const mark = () => { D().ratings[norm(s.title)] = { t: s.title, v, at: Date.now() }; };
  const swap = (x) => { const k = D().slots.findIndex((y) => y.id === id); if (k >= 0) D().slots[k] = x; };
  if (v === 'bad') {
    mark(); busy(id); c.rerender();
    try {
      const got = await askDinners(1, d.slots.filter((x) => x.id !== id));
      if (got.out[0]) { swap(got.out[0]); D().past = [...D().past, got.out[0].title].slice(-60); if (D().area) await checkShops().catch(() => {}); }
      ui.note = noteFor(1, got); busy(null);
    } catch (e) { busy(null); ui.error = e.message; c.toast(e.message); }
    c.save(); return redraw();
  }
  if (!s.rid) {
    s.state = 'saving'; busy(id); c.rerender();
    try {
      const full = `${s.title}. ${s.desc} Use exactly these ingredients and amounts, adding nothing except salt, pepper, oil or water: ${s.ing.map(asLine).join(', ')}`;
      const ai = c.db.ai || {}, sys = c.db.prefs.system, no = [...allergyWords().map((a) => `ALLERGY: ${a}`), ...split(d.rules.never).map((x) => 'no ' + x)].join(', ');
      const res = await callFunction('bitrecipe-ai', { prompt: full.slice(0, 1190), engine: ai.engine, model: ai.models?.[ai.engine] || undefined, models: ai.models || {}, servings: +d.family, diet: no, equipment: s.method || undefined, units: sys === 'orig' ? null : sys, have: [], taste: c.tasteFor(), plate: c.platesForNew() });
      let r = c.aiToDraft(res.recipe, res.engine, res.model);
      if (ai.second !== false && !problemWith(r.title, r.ingredients)) {
        const look = await c.secondLook(res.recipe, res.engine, { prompt: full.slice(0, 590), diet: no, equipment: s.method || undefined, noNew: true });
        if (look.recipe) r = c.aiToDraft(look.recipe, res.engine, res.model);
      }
      const why = problemWith(r.title, r.ingredients);
      if (why) throw new Error(`The full recipe came back with ${why}, so it wasn’t saved. Tap 👍 to try again or 👎 to swap it.`);
      r.id += Math.random().toString(36).slice(2, 6); r.title = s.title; r.needsReview = true;
      c.db.recipes.unshift(r);
      const guess = Object.fromEntries(s.ing.map((i) => [keyOf(i.item), i.guess]));
      s = D().slots.find((x) => x.id === id) || s;
      s.rid = r.id; s.ing = r.ingredients.map((i) => ({ item: i.item, qty: i.qty2 ?? i.qty, unit: i.unit || '', guess: guess[keyOf(i.item)] || null }));
      c.db.stats.ai = (c.db.stats.ai || 0) + 1;
    } catch (e) { busy(null); const x = D().slots.find((y) => y.id === id); if (x) x.state = 'new'; ui.error = e.message; c.save(); c.toast(e.message); return redraw(); }
    busy(null);
  }
  mark(); s.state = 'good';
  // onto the first free day from today
  const days = c.planDays();
  for (let k = 0; k < 14; k++) { const day = new Date(); day.setDate(day.getDate() + k); const key = today(day); if (!days[key]?.length) { days[key] = [s.rid]; s.day = key; break; } }
  c.track('plan'); c.save();
  c.toast(`👍 ${s.title} is ${s.fav ? 'locked in' : 'in your cookbook'}`); redraw();
}

// What the connected AI is allowed to do next. It reads this; nothing is sent to a shop from here.
function request(kind, changes) {
  if (needSignIn()) return;
  const d = D(), cart = c.db.cart, inCart = kind === 'edit' || kind === 'clear', s = storeBy(inCart ? cart.sid : d.store);
  let items = [], est;
  if (kind === 'cart' || kind === 'prices') {
    const buy = basket().filter((l) => !l.home);
    const list = kind === 'cart' ? buy : buy.filter((l) => { const k = entryAt(l.key, d.store); return !k || Date.now() - k.at > WEEK; });
    if (!list.length) return c.toast(kind === 'cart' ? 'Nothing to buy yet' : `Every ${s.name} price is less than a week old`);
    if (kind === 'cart' && list.some((l) => allergenIn(l.item))) return c.rerender();
    if (kind === 'cart') { est = {}; for (const l of list) { const k = costAt(l, d.store); if (k && !k.approx) est[norm(l.item)] = Math.round(k.total * 100) / 100; } }
    const seen = new Set();
    for (const l of list) if (!seen.has(l.key)) { seen.add(l.key); const e = entryAt(l.key, d.store); items.push({ item: l.item, amount: l.amount, ...(e?.code && Date.now() - e.at < WEEK ? { code: e.code, product: e.product } : {}) }); }
  }
  if (c.db.shopReq && c.db.shopReq.kind !== kind && !confirm(`Your AI hasn’t answered the last request yet. Replace it?`)) return;
  if (kind === 'edit') items = changes;
  c.db.shopReq = { at: Date.now(), kind, store: s.name, sid: s.id, items: items.slice(0, 80), allergies: allergyWords(), ...(est ? { est } : {}) };
  c.save(); c.rerender(); c.sync(); watch();
}
// While a request is waiting, look for the answer often at first, then less often, then stop.
let watching;
function watch() {
  clearTimeout(watching);
  const q = c.db.shopReq, age = q ? Date.now() - q.at : Infinity;
  if (age > 2 * LATE) return;
  watching = setTimeout(async () => { if (here() && !document.hidden) await c.sync(); if (c.db.shopReq) watch(); }, age < 300000 ? 12000 : 45000);
}
document.addEventListener('visibilitychange', () => { if (c?.db.shopReq && !document.hidden && here() && signedIn()) { c.sync(); watch(); } });
window.addEventListener('hashchange', () => { ui.sure = false; if (c?.db.shopReq && here() && signedIn()) watch(); });

// Prices and carts sent back by a connected AI (called after each sync).
export function shopFromAI(rows) {
  const d = D(), lines = basket(); let n = 0, cart = false, orders = 0;
  for (const { kind, data, via } of rows) {
    const sid = data?.store && storeFrom(data.store);
    if (!sid) continue;
    if (kind === 'price' && data.price > 0) {
      const key = setPrice(data.item, sid, { ...data, src: via || 'your AI' }, lines); n++;
      const q = c.db.shopReq;
      if (q?.kind === 'prices' && q.sid === sid) { q.items = q.items.filter((i) => norm(i.item) !== norm(data.item) && keyOf(i.item) !== key); if (!q.items.length) c.db.shopReq = null; }
    }
    if (kind === 'order') { addOrder({ id: data.id, store: storeBy(sid).name, sid, total: data.total, status: data.status, pickup: data.pickup, items: data.items || [], at: data.at || Date.now() }); orders++; }
    if (kind === 'cart') {
      const q = c.db.shopReq, was = c.db.cart;
      c.db.cart = { ...data, items: data.items || [], sid, via, at: data.at || Date.now(), est: q?.kind === 'cart' ? q.est : was?.sid === sid ? was.est : null };
      cart = true; ui.edits = {}; ui.sure = false;
      if (q && q.kind !== 'prices' && q.sid === sid && c.db.cart.at >= q.at) c.db.shopReq = null;
    }
  }
  if (cart) c.toast('🛒 Your cart is ready to check'); else if (n) c.toast(`💲 ${n} new price${n > 1 ? 's' : ''}`);
  if (orders && !cart) c.toast('🛒 Your orders are up to date');
  if ((n || cart || orders) && !document.activeElement?.matches?.('.dn input:not([type=checkbox])')) redraw(); // don't wipe what's being typed
}

async function readPhotos(files) {
  if (needSignIn() || ui.reading) return;
  ui.reading = true; ui.read = null; ui.since = Date.now(); busy('photo'); c.rerender();
  const store = ui.readStore || D().store;
  try {
    const images = [];
    for (const f of files.slice(0, 4)) { const { mime, data } = await imageForAI(f); images.push({ mime, data }); }
    const res = await callFunction('bitrecipe-ai', { task: 'prices', images, items: basket().map((l) => l.item) }, { timeoutMs: 140000 });
    const s = storeBy(store), other = res.store && !(s.re ? s.re.test(res.store) : norm(s.name) === norm(res.store));
    ui.read = { store, seen: other ? res.store : null, rows: res.prices || [] };
  } catch (e) { c.toast(e.message); }
  ui.reading = false; busy(null); redraw();
}

export async function dinnersClick(t) {
  const { dn, v } = t.dataset, d = D(), r = d.rules, val = (id) => document.getElementById(id)?.value.trim() || '';
  const flip = (list, x) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); else list.push(x); };
  const done = () => { c.save(); c.rerender(); };
  switch (dn) {
    case 'tab': location.replace(v === 'plan' ? '#/dinners' : `#/dinners/${v}`); return;
    case 'open': ui.open[v] = !ui.open[v]; return c.rerender();
    case 'want': { const w = (v || val('dnWant')).slice(0, 60); if (!w) return; if (d.want.length >= 7) return c.toast('Seven is plenty for one week'); if (!d.want.some((x) => norm(x) === norm(w))) d.want.push(w); return done(); }
    case 'unwant': d.want = d.want.filter((x) => x !== v); return done();
    case 'style': d.style = v; return done();
    case 'allergy': flip(r.allergy, v); return done();
    case 'cook': flip(r.cook, v); return done();
    case 'protein': { const o = [undefined, 'use', 'have', 'avoid']; r.protein[v] = o[(o.indexOf(r.protein[v]) + 1) % 4]; if (!r.protein[v]) delete r.protein[v]; return done(); }
    case 'ungone': d.gone = []; return done();
    case 'forgive': delete d.ratings[v]; return done();
    case 'plan': return plan();
    case 'cancel': ui.cancel++; busy(null); return c.rerender();
    case 'good': case 'bad': return rate(v, dn);
    case 'unlock': { const s = d.slots.find((x) => x.id === v); if (!s) return; s.state = 'new'; delete d.ratings[norm(s.title)]; const days = c.planDays(); if (s.day && days[s.day]) days[s.day] = days[s.day].filter((x) => x !== s.rid); delete s.day; return done(); }
    case 'tolist': { let n = 0; for (const s of d.slots) { const rec = s.state === 'good' && c.byId(s.rid); if (rec) { c.addToList(rec, [], +d.family, true); n++; } } c.toast(`🛒 Added ${n} dinner${n === 1 ? '' : 's'} to your list`); return c.go('#/list'); }
    case 'buy': d.force[v] = 'buy'; return done();
    case 'have': d.force[v] = 'have'; ui.line = null; return done();
    case 'store': if (d.stores.includes(v) && d.stores.length === 1) return c.toast('Keep at least one shop'); flip(d.stores, v); if (!d.stores.includes(d.store)) d.store = d.stores[0]; return done();
    case 'addstore': { const n = val('dnStore'); if (n) storeFrom(n); return done(); }
    case 'line': ui.line = ui.line === v ? null : v; return c.rerender();
    case 'look': return c.openExternal(linkFor(storeBy(v), t.dataset.item));
    case 'flyers': return c.openExternal('https://flipp.com/');
    case 'shop': { const s = storeBy(v); return c.openExternal(s.home || flyers(encodeURIComponent(s.name))); }
    case 'saveline': {
      for (const s of mine()) {
        const raw = val(`dnp-${s.id}`), size = val(`dns-${s.id}`), old = book()[v]?.[s.id], price = parseFloat(raw.replace(/[^\d.,]/g, '').replace(',', '.'));
        const kg = /\/?\s*(per\s*)?kg$/i.test(size) && !/\d/.test(size), m = size.match(/^([\d.]+)\s*([a-z ]*)$/i), unit = m ? { litre: 'l', litres: 'l', lbs: 'lb', grams: 'g' }[m[2].trim().toLowerCase()] || m[2].trim().toLowerCase() : '';
        if (!raw) { if (old?.price) book()[v][s.id] = { price: null, at: Date.now() }; continue; }
        if (!(price > 0 && price < 2000)) { c.toast(`Check the ${s.name} price`); return; }
        if (size && !kg && !m) { c.toast(`Write the ${s.name} size like “900 g” or “12”`); return; }
        if (old?.price === price && !!old.kg === kg && (old.size || null) === (m ? +m[1] : null) && (!m || (old.unit || '') === unit)) continue;
        (book()[v] ||= {})[s.id] = { price, size: m ? +m[1] : null, unit, kg, product: '', code: '', src: 'typed in', at: Date.now() };
      }
      ui.line = null; return done();
    }
    case 'mode': d.mode = v; return done();
    case 'check': return check();
    case 'askprices': return request('prices');
    case 'askcart': return request('cart');
    case 'unask': c.db.shopReq = null; c.save(); c.rerender(); return c.sync();
    case 'saveread': { const lines = basket(), rows = ui.read.rows.filter((x) => !x.off); for (const x of rows) setPrice(x.item, ui.read.store, { ...x, src: 'photo' }, lines); ui.read = null; c.toast(`💲 Saved ${rows.length} price${rows.length === 1 ? '' : 's'}`); return done(); }
    case 'dropread': ui.read = null; return c.rerender();
    case 'dropcart': c.db.cart = null; ui.edits = {}; return done();
    case 'askcheck': return request('check');
    case 'resend': c.db.shopReq.at = Date.now(); c.save(); c.rerender(); c.sync(); return watch();
    case 'qty': { const i = c.db.cart.items[+v], by = t.dataset.by, q = ui.edits[v] ?? i.qty, to = by === 'x' ? (q ? 0 : i.qty) : Math.min(50, Math.max(0, q + +by)); if (to === i.qty) delete ui.edits[v]; else ui.edits[v] = to; return c.rerender(); }
    case 'unedit': ui.edits = {}; return c.rerender();
    case 'askedit': return request('edit', Object.entries(ui.edits).map(([k, set]) => { const i = c.db.cart.items[k]; return { item: i.product, product: i.product, code: i.code || '', was: i.qty, set }; }));
    case 'askclear': if (!ui.sure) { ui.sure = true; setTimeout(() => { if (ui.sure) { ui.sure = false; redraw(); } }, 6000); return c.rerender(); } ui.sure = false; return request('clear');
    case 'placed': { const k = c.db.cart; if (!confirm('Mark this as ordered? Only do this after you’ve checked out at the shop.')) return; addOrder({ id: uid(), store: k.store, sid: k.sid, total: k.total, status: 'placed', items: k.items.map(({ product, qty, item }) => ({ product, qty, item })), at: Date.now() }); c.db.cart = null; c.toast('✓ Order added'); return done(); }
    case 'step': { const o = c.db.orders.find((x) => x.id === t.dataset.id); if (o) o.status = v; return done(); }
    case 'forget': c.db.orders = c.db.orders.filter((x) => x.id !== v); return done();
    case 'again': { const o = c.db.orders.find((x) => x.id === v); for (const i of o.items) c.db.grocery.manual.push({ id: uid(), text: `${i.qty > 1 ? i.qty + ' ' : ''}${i.item || i.product}`.slice(0, 100) }); c.touchList(); c.toast(`🛒 Added ${o.items.length} item${o.items.length === 1 ? '' : 's'}`); return c.rerender(); }
    case 'shuffle': return shuffle();
    case 'ideaadd': { const x = [...d.ideas, ...d.later].find((y) => y.id === v); if (!x) return; if (d.slots.length >= 7) return c.toast('Your plan is full: seven dinners'); const why = problemWith(x.title, x.ing); if (why) return c.toast(`That has ${why}, which your rules leave out`); d.ideas = d.ideas.filter((y) => y !== x); d.later = d.later.filter((y) => y !== x); d.slots.push(x); d.nights = Math.max(d.nights, d.slots.length); d.past = [...d.past, x.title].slice(-60); c.toast(`+ ${x.title} is in the plan`); return done(); }
    case 'idealater': { const x = d.ideas.find((y) => y.id === v); if (!x) return; d.ideas = d.ideas.filter((y) => y !== x); d.later = [x, ...d.later].slice(0, 20); c.toast('🔖 Saved for later'); return done(); }
    case 'ideagone': { const x = [...d.ideas, ...d.later].find((y) => y.id === v); if (!x) return; d.ideas = d.ideas.filter((y) => y !== x); d.later = d.later.filter((y) => y !== x); d.gone = [...d.gone, x.title].slice(-60); return done(); }
    case 'copy': try { await navigator.clipboard.writeText(v); c.toast('Copied'); } catch { c.toast('Long-press the words to copy them'); } return;
  }
}

document.addEventListener('change', (e) => {
  const el = e.target, f = el.dataset?.dnf;
  if (!c) return;
  if (el.id === 'dnPhoto' && el.files?.length) return void readPhotos([...el.files]);
  if (el.dataset?.dnread != null && ui.read) { ui.read.rows[+el.dataset.dnread].off = !el.checked; return; }
  if (!f) return;
  const d = D();
  if (f === 'readStore') { ui.readStore = el.value; return; }
  if (f === 'area') { const a = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3); el.value = d.area = /^[A-Z]\d[A-Z]$/.test(a) ? a : ''; if (a && !d.area) c.toast('Use the start of a Canadian postal code, like T5J'); }
  else if (f === 'store') d.store = el.value;
  else if (f === 'kids') d.rules.kids = el.checked;
  else if (f === 'other' || f === 'never') d.rules[f] = el.value.slice(0, 200);
  else { const n = Math.min(+el.max, Math.max(+el.min, Math.round(+el.value) || +el.min)); el.value = n || (f === 'minutes' ? '' : n); if (f === 'veg' || f === 'minutes') d.rules[f] = n; else d[f] = n; }
  c.save();
  if (f === 'store') c.rerender();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'dnWant') document.querySelector('[data-dn="want"]:not([data-v])')?.click();
  if (e.target.id === 'dnStore') document.querySelector('[data-dn="addstore"]')?.click();
});
