// Recipix app shell: library -> import -> review -> recipe -> cook mode.
import { initPlates, platesView, platePanels, plateClick, plateChange, plateNow, plateNowHtml, plateDoneHtml, platesForNew } from './plates.js';
import { tasteOf, tasteFor, secondLook } from './chef.js';
import { SAMPLES } from './samples.js';
import { importAnything, parseIngredientLine, linkSteps, tokensToMarkers, markersToTokens, guessEquipment, timerFrom } from './parse.js';
import { amountText, itemText, minutesText } from './units.js';
import { renderTrackMap, renderList, renderLegend, renderText, laneIndex, laneName, maxParallel, esc, renderCookRail } from './trackmap.js';
import { PRESETS, TOKENS, applyTheme, contrastReport, fixContrast } from './theme.js';
import { logoSvg } from './logo.js';
import { CATEGORIES, categoryOf, shelves, categoryLabel } from './categories.js';
import { foodIcon } from './food-art.js';
import { resolveBoard, syncBoards } from './pinterest.js';
import { buildList, listAsText, DEFAULT_PANTRY, PANTRY_AISLE } from './grocery.js';
import { chef, flame, trophy } from './sprites.js';
import { mascotCard, mascotEmpty } from './mascot.js';
import { XP, levelOf, BADGES, checkBadges } from './badges.js';
import { ico, badgeArt } from './icons.js';
import { makePhoto, PHOTO_VERSION, imageForAI } from './photo.js';
import { questState, bump, cookedToday, streakNow, STREAK_BONUS, QUEST_XP_ALL, today } from './quests.js';
import { VERSION } from './version.js';
import { signIn, signUp, signOut, resetPassword, signedIn, accountEmail, api, callFunction } from './account.js';
import { syncNow, noteChanges, pushFeed, resetSync } from './sync.js';
import { familyRecipes, findFamilyRecipe, refreshBooks, createBook, joinBook, leaveBook, shareToBook, unshare, pullBooks, pushList, sharedList } from './family.js';
import { recipeCard, plainStep } from './card.js';
import { createVoice } from './voice.js';
import { keyOf } from './grocery.js';
import * as sfx from './sfx.js';
import { tabBar, moreView } from './nav.js';
import { prepView, prepClick, cookLeftoverPanel, cookLeftoverClick } from './prep.js';
import { pantryView, pantryClick, pantryHave, pantryFinishHtml, pantryUseUp, pantryBought } from './pantry.js';
import { collectionsView, collectionsClick, collectionButton } from './collections.js';
import { initConnect, connectView, connectClick, collectFromAIs } from './connect.js';
import { initDinners, dinnersView, dinnersClick, shopFromAI, recipeCost, allergyFlag } from './dinners.js';
import { initTogether, togetherView, togetherClick, togetherBanner, togetherButton } from './together.js';

// ---------- storage ----------
const KEY = 'bitrecipe.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const db = load() || { recipes: structuredClone(SAMPLES), theme: { preset: 'tomato', custom: null }, prefs: { system: 'orig', view: 'map' }, events: [], xp: 0 };
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { toast('Storage full — could not save'); } };
// Every save also tells sync (shortly after) that something changed.
let noteT, syncT;
const save = () => {
  store();
  if (!signedIn()) return;
  clearTimeout(noteT); noteT = setTimeout(() => { noteChanges(db); store(); }, 1200);
  clearTimeout(syncT); syncT = setTimeout(() => runSync(), 5000);
};
save();

// Family event outbox (shared 128bit family_events feed; synced once accounts land).
function emit(type, payload) {
  db.events.push({ id: `br-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, type, app: 'bitrecipe', at: new Date().toISOString(), payload });
  db.events = db.events.slice(-200);
  save();
}

// ---------- native bridge (Android) ----------
const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor : null;
const BitNative = native ? native.registerPlugin('BitNative') : null;
async function keepAwake(on) {
  try {
    if (BitNative) await BitNative.keepAwake({ on });
    else if (on && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* screen may still sleep; not fatal */ }
}
let wakeLock = null;

// ---------- state for the open recipe ----------
const session = { draft: null, flags: [], servings: {}, done: {}, have: {}, cook: null, pendingInput: '' };
const theme = () => db.theme.custom || PRESETS[db.theme.preset] || PRESETS.tomato;
// Status/navigation bars take the theme colour, with dark or light icons to match.
function paint(t) {
  applyTheme(t);
  BitNative?.setBars({ color: t.bg, light: document.documentElement.dataset.light === '1' }).catch(() => {});
}
paint(theme());

const $app = document.getElementById('app');
const go = (hash) => { location.hash = hash; };
const byId = (id) => db.recipes.find((r) => r.id === id) || (db.family ? findFamilyRecipe(db, id) : null);
const ctxFor = (r) => {
  const servings = session.servings[r.id] || r.servings;
  return { factor: servings / r.servings, system: db.prefs.system, done: (session.done[r.id] ||= new Set()), servings };
};

let toastTimer;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2600);
}

// ---------- 128bit account sync ----------
async function runSync(manual = false) {
  if (!signedIn()) return;
  session.syncing2 = true;
  if (location.hash.startsWith('#/settings')) rerender();
  try {
    const { pulled, pushed } = await syncNow(db, { save: store });
    await pushFeed(db).catch(() => {});
    await collectFromAIs().catch(() => {});
    let famPulled = 0;
    try { await refreshBooks(db); famPulled = await pullBooks(db); } catch { /* family tables may not exist yet */ }
    if (adoptSharedList() && location.hash === '#/list') rerender();
    if (famPulled && (location.hash === '' || location.hash === '#/')) rerender();
    store();
    if (pulled) { paint(theme()); if (!session.cook && !['#/review'].includes(location.hash) && !location.hash.startsWith('#/edit')) rerender(); }
    if (manual) toast(pulled || pushed ? `Synced · ${pulled} in, ${pushed} out` : 'Already up to date');
  } catch (e) {
    db.sync ||= {}; db.sync.error = e.message; store();
    if (manual) toast(e.message);
  }
  session.syncing2 = false;
  if (location.hash.startsWith('#/settings')) rerender();
}

// ---------- XP, levels, badges ----------
db.stats ||= {};
if (!db.prefs.aiOrder2) { db.prefs.aiOrder2 = true; if (db.ai) db.ai.engine = 'gemini'; }
db.grocery ||= { entries: [], manual: [], checked: {} };
function award(xp, why) {
  const before = levelOf(db.xp || 0).level;
  db.xp = (db.xp || 0) + xp;
  const after = levelOf(db.xp);
  if (xp) emit('xp.earned', { xp, why });
  if (xp) { sfx.floatXP(xp); if (after.level <= before) sfx.play('coin'); }
  if (after.level > before) { celebrate('LEVEL UP!', `LV ${after.level} · ${after.title}`, true); emit('level.up', { level: after.level, title: after.title }); }
  badgeCheck();
  save();
}
function badgeCheck() {
  for (const b of checkBadges(db)) { celebrate('BADGE UNLOCKED', b.name); emit('badge.unlocked', { badge: b.id, name: b.name }); }
  save();
}
// Daily quests: count an action, celebrate finished quests.
function track(k, n = 1) {
  const { fresh, all } = bump(db, k, n);
  for (const q of fresh) { celebrate('QUEST COMPLETE', `${q.text} · +${q.xp} XP`); award(q.xp, 'quest'); }
  if (all) { celebrate('ALL QUESTS DONE!', `+${QUEST_XP_ALL} XP bonus`, true); award(QUEST_XP_ALL, 'quests'); }
  save();
}
function questPanel() {
  const { list } = questState(db);
  const streak = streakNow(db);
  const tonight = (db.plan?.days?.[today()] || []).map(byId).filter(Boolean);
  return `<div class="panel quests">
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><div class="h" style="margin:0">⚔ DAILY QUESTS</div>${streak ? `<span class="streak">🔥 ${streak}-day streak</span>` : '<span class="small muted">cook today to start a streak</span>'}</div>
    <ul class="qlist">${list.map((q) => `<li class="${q.done ? 'done' : ''}"><span class="box">${q.done ? '✓' : ''}</span><span class="grow">${esc(q.text)}${q.n > 1 ? ` <span class="muted">${q.got}/${q.n}</span>` : ''}</span><span class="qxp">+${q.xp}</span></li>`).join('')}</ul>
    ${tonight.length ? `<div class="tonight">🍽 Tonight: ${tonight.map((r) => `<a href="#/r/${esc(r.id)}">${esc(r.title)}</a>`).join(' · ')}</div>` : ''}
  </div>`;
}
const celebrations = [];
function celebrate(head, body, big = false) {
  celebrations.push({ head, body, big });
  if (celebrations.length === 1) showCelebration();
}
function showCelebration() {
  const c = celebrations[0];
  if (!c) return;
  const el = document.createElement('div');
  el.className = `celebrate${c.big ? ' big' : ''}`;
  sfx.celebrate(c.head, c.big);
  el.innerHTML = `${trophy(c.big ? 64 : 28)}<div><b class="px">${esc(c.head)}</b><span>${esc(c.body)}</span></div>`;
  document.body.append(el);
  if (c.big) confetti();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.remove(); celebrations.shift(); showCelebration(); }, 350); }, c.big ? 2600 : 2200);
}
function levelBar() {
  const L = levelOf(db.xp || 0);
  const pct = Math.round((L.into / L.need) * 100);
  const got = Object.keys(db.badges || {}).length;
  return `<button class="panel lvl" data-go="#/badges"><div class="row" style="justify-content:space-between"><span class="px lvtag">LV ${L.level}</span><b class="grow">${esc(L.title)}</b><span class="small muted">${trophy(16)} ${got}/${BADGES.length}</span></div>
    <div class="xpbar"><i style="width:${pct}%"></i></div><span class="small muted">${L.into}/${L.need} XP to next level · ${db.xp || 0} total</span></button>`;
}

// Photos: made once from the recipe's image link, stored inline (~30 KB JPEG).
// Old pixel-art photos are swapped for real ones when the link still works.
const photoQueue = new Set();
async function ensurePhoto(r) {
  if (!r || !r.image || photoQueue.has(r.id) || r.photoFailed || (r.photo && r.photoV === PHOTO_VERSION)) return;
  photoQueue.add(r.id);
  const data = await makePhoto(r.image);
  photoQueue.delete(r.id);
  const live = byId(r.id);
  if (!live) return;
  if (data) { live.photo = data; live.photoV = PHOTO_VERSION; } else if (!live.photo) live.photoFailed = true; else live.photoV = PHOTO_VERSION; // keep the old one if the link died
  save();
  if (data && (location.hash === '' || location.hash === '#/' || location.hash === '#/r/' + r.id)) rerender();
}
const photoTag = (r, cls) => r.photo ? `<img class="${cls}" src="${r.photo}" alt="">` : '';

// Share text out (native share sheet, else clipboard, else a copy box).
async function shareOut(text, title) {
  if (BitNative) { try { await BitNative.shareText({ text, title }); return; } catch { /* fall through */ } }
  try { await navigator.clipboard.writeText(text); toast('Copied — paste it anywhere'); return; } catch { /* fall through */ }
  const box = document.createElement('div');
  box.className = 'cook';
  box.innerHTML = `<div class="bar"><button class="icon-btn" aria-label="Close">✕</button><span class="px small">COPY THIS</span></div><textarea class="field" style="flex:1;margin-top:12px">${esc(text)}</textarea>`;
  box.querySelector('button').onclick = () => box.remove();
  document.body.append(box);
  box.querySelector('textarea').select();
}

function importReport(r) {
  return [
    `Recipix import report · v${VERSION}`,
    `Title: ${r.title}`,
    `Source: ${r.source?.platform || 'text'} ${r.source?.url || ''} ${r.source?.creator ? '(' + r.source.creator + ')' : ''}`,
    r.importDebug?.input ? `\n--- What was shared/pasted ---\n${r.importDebug.input}` : '',
    `\n--- Ingredient lines found ---\n${(r.importDebug?.ingredientLines || []).join('\n') || '(none)'}`,
    `\n--- Step lines found ---\n${(r.importDebug?.stepLines || []).join('\n') || '(none)'}`,
    `\n--- What Recipix made ---`,
    `Tracks: ${r.lanes.map((l) => l.id + '=' + l.name).join(', ')}`,
    ...r.ingredients.map((i) => `• ${i.qty ?? '??'}${i.qty2 ? '-' + i.qty2 : ''} ${i.unit || ''} | ${i.item}${i.prep ? ' | ' + i.prep : ''}${i.loose ? ' | ' + i.loose : ''}`),
    ...r.steps.map((st, k) => `${k + 1}. [${st.lane}${st.merges?.length ? ' ⤵' + st.merges.join('') : ''}]${st.timer ? ' ⏱' + st.timer.min + 'm' : ''} ${st.text}`),
    `\n--- What went wrong (write here) ---\n`,
  ].filter(Boolean).join('\n');
}

// ---------- updates ----------
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate(manual = false) {
  if (VERSION === 'dev' && !manual) return;
  try {
    const res = await fetch('https://api.github.com/repos/Hootywhooo86/bitrecipe/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
    const rel = await res.json();
    const latest = (rel.tag_name || '').replace(/^v/, '');
    // the Windows app updates with the installer, the phone with the APK
    const apk = rel.assets?.find((a) => a.name.endsWith(window.bitDesktop ? '.exe' : '.apk'))?.browser_download_url;
    session.update = latest && apk && (VERSION === 'dev' || newer(latest, VERSION)) ? { version: latest, url: apk } : null;
    db.prefs.updateChecked = Date.now(); save();
    if (manual) toast(session.update ? `v${latest} is ready to download` : 'You have the newest version');
  } catch { if (manual) toast('Couldn’t check for updates'); }
  if (['', '#/', '#/settings'].includes(location.hash)) rerender();
}
function openExternal(url) {
  if (BitNative) return BitNative.openUrl({ url }).catch(() => toast('Couldn’t open that link'));
  window.open(url, '_blank', 'noopener');
}

const srcBadge = (s) => `${s?.via === 'pinterest' ? '<span class="src pinterest">PIN</span>' : ''}<span class="src ${esc(s?.platform || 'text')}">${{ tiktok: 'TIKTOK', instagram: 'REELS', web: 'WEB', youtube: 'YT', text: 'TEXT', mine: 'MINE', ai: 'AI CHEF', photo: 'PHOTO' }[s?.platform] || 'TEXT'}</span>`;

// ---------- screens ----------
function libraryView() {
  const q = (session.search || '').toLowerCase();
  const f = session.filter || 'all';
  const fam = f === 'family';
  const pool = fam ? familyRecipes(db) : db.recipes;
  const list = pool.filter((r) => (!q || r.title.toLowerCase().includes(q) || r.ingredients.some((i) => i.item.toLowerCase().includes(q)))
    && (fam || f === 'all' || (f === 'fav' ? r.fav : f === 'slow' ? methodOf(r) === 'slow cooker'
      : f === 'quick' ? r.time?.total > 0 && r.time.total <= 30 : f === 'untried' ? !r.cooked
      : f.startsWith('cat:') ? categoryOf(r) === f.slice(4) : (r.tags || []).includes(f))));
  const shelf = fam ? [] : shelves(db.recipes);
  const tags = allTags();
  const hasFamily = (db.family?.books || []).length > 0;
  return `
  <header class="top">
    <div class="brand">${logoSvg({ size: 44 })}<span class="word">Reci<i>pix</i></span></div>
    ${session.syncing ? '<span class="pill sync">⟳ PINTEREST</span>' : ''}
    <button class="icon-btn" data-go="#/settings" aria-label="Settings">${ico('gear', 24)}</button>
  </header>
  <main>
    ${session.update ? `<div class="flag good updbar"><b>v${esc(session.update.version)} is out!</b> <button class="btn good" data-update>⬇ UPDATE</button></div>` : ''}
    ${togetherBanner()}
    ${levelBar()}
    ${questPanel()}
    ${mascotCard(db)}
    <div class="panel">
      <div class="h">▶ NEW QUEST</div>
      <p class="small muted" style="margin-bottom:12px">Share a TikTok, Reel or recipe page to Recipix — or paste it here.</p>
      <button class="btn block" data-go="#/add">+ ADD A RECIPE</button>
      <button class="btn ai block" data-go="#/ai" style="margin-top:10px">✨ AI CHEF: MAKE ME A RECIPE</button>
      <div class="row" style="margin-top:10px"><button class="btn ghost grow" id="writeNew">✍ WRITE MY OWN</button><button class="btn alt grow" data-go="#/fridge">🧊 WHAT CAN I MAKE?</button></div>
    </div>
    <div class="row" style="margin-bottom:14px">
      <input class="field grow" id="search" placeholder="Search recipes or ingredients…" value="${esc(session.search || '')}">
    </div>
    ${shelf.length ? `<div class="shelf" role="list" aria-label="Categories">${shelf.map((c) => `<button class="shelftile${f === 'cat:' + c.key ? ' on' : ''}" role="listitem" data-filter="${f === 'cat:' + c.key ? 'all' : 'cat:' + c.key}">${foodIcon(c.key, 48)}<b>${esc(c.label.toUpperCase())}</b><span>${c.count}</span></button>`).join('')}</div>` : ''}
    <div class="chips filters">
      ${[['all', 'ALL'], ['fav', '★ FAVES'], ...(pool.some((r) => methodOf(r) === 'slow cooker') || f === 'slow' ? [['slow', '🍲 SLOW COOKER']] : []),
        ...(pool.some((r) => r.time?.total > 0 && r.time.total <= 30) || f === 'quick' ? [['quick', '⚡ 30 MIN OR LESS']] : []),
        ...(pool.some((r) => r.cooked) && pool.some((r) => !r.cooked) || f === 'untried' ? [['untried', '✦ NOT COOKED YET']] : []), ...tags.map((t) => [t, t.toUpperCase()]), ...(hasFamily ? [['family', '👪 FAMILY']] : [])].map(([k, l]) => `<button class="fchip${f === k ? ' on' : ''}" data-filter="${esc(k)}">${esc(l)}</button>`).join('')}
    </div>
    <div class="h">${fam ? 'FAMILY COOKBOOK' : f === 'all' ? 'COOKBOOK' : f === 'fav' ? 'FAVOURITES' : f === 'slow' ? 'SLOW COOKER' : f === 'quick' ? '30 MIN OR LESS' : f === 'untried' ? 'NOT COOKED YET' : f.startsWith('cat:') ? esc(categoryLabel(f.slice(4)).toUpperCase()) : esc(f.toUpperCase())} · ${list.length}</div>
    ${list.length ? list.map((r) => `
      <div class="panel rcard" data-open="${esc(r._shared ? 'f:' + r.id : r.id)}">
        ${r.photo ? photoTag(r, 'thumb') : `<div class="cattile" title="${esc(categoryLabel(categoryOf(r)))}">${foodIcon(categoryOf(r), 48)}</div>`}
        <div class="body">
          <h3>${esc(r.title)}</h3>
          <div class="meta">${srcBadge(r.source)}
            ${r.time?.total ? `<span>⏱ ${minutesText(r.time.total)}</span>` : ''}
            <span>⇉ ${r.lanes.length} track${r.lanes.length > 1 ? 's' : ''}</span>
            <span>${r.ingredients.length} items</span>
            ${r.equipment?.[0] ? `<span>${esc(r.equipment[0])}</span>` : ''}
            ${((k) => (k ? `<span title="Real prices for what you’d buy">$${k.sum.toFixed(2)}${k.all ? '' : '+'}</span>` : ''))(recipeCost(r))}
            ${r.ingredients.some((i) => i.missing && i.qty == null) ? '<span style="color:var(--accent)">?? missing</span>' : ''}
            ${r.cooked ? `<span>✓ cooked ${r.cooked}×</span>` : ''}
            ${r.rating ? `<span class="stars-sm">${'★'.repeat(r.rating)}</span>` : ''}
            ${r.needsReview ? '<span class="pill newpill">NEW · check me</span>' : ''}
            ${r.fav ? '<span class="favstar">★</span>' : ''}
            ${r._shared ? `<span>👪 ${esc(r._by || 'family')} · ${esc(r._bookName)}</span>` : ''}
          </div>
        </div>
        ${r._shared ? '' : `<button class="cardcart${db.grocery.entries.some((e) => e.rid === r.id) ? ' on' : ''}" data-cart="${esc(r.id)}" aria-label="Add to grocery list">${db.grocery.entries.some((e) => e.rid === r.id) ? '✓' : '🛒'}</button>`}
      </div>`).join('') : mascotEmpty(fam ? 'cheer' : q ? 'oops' : 'idle', fam ? '<b>NO FAMILY RECIPES YET</b>Open one of yours and tap 👪 Share to family, or <button class="pill" id="writeNew">✍ write a new one</button>' : q ? `<b>NOTHING MATCHES</b>No recipe with “${esc(session.search)}”. Try another word?` : f === 'all' ? '<b>YOUR COOKBOOK IS EMPTY</b>Add a recipe above and I’ll get the pots ready!' : '<b>NOTHING HERE YET</b>Open a recipe and add it to this collection.')}
    <p class="small muted" style="text-align:center;margin-top:20px">🛒 tap the cart on a recipe to add it to your grocery list</p>
  </main>`;
}

const SAMPLE_CAPTION = `Garlic parmesan chicken bites 🧄🧀 so easy!!
Ingredients:
500g chicken breast, cubed
3 tbsp butter
4 cloves garlic, minced
1 tsp paprika
a handful of parmesan
salt and pepper to taste
Method:
1. Season the chicken with the paprika, salt and pepper.
2. Melt the butter in a pan and fry the chicken for 8 minutes until golden.
3. Meanwhile, in a small bowl mix the garlic with the parmesan.
4. Add the garlic mixture to the pan and toss for 1 minute.
#easyrecipes #chicken #dinner`;

function addView() {
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">ADD RECIPE</div></header>
  <main>
    <div class="panel">
      <div class="h">PASTE A LINK OR THE RECIPE</div>
      <textarea class="field" id="src" placeholder="https://www.tiktok.com/@…\nhttps://www.instagram.com/reel/…\nhttps://anyrecipesite.com/…\n\n…or paste the caption / recipe text">${esc(session.pendingInput)}</textarea>
      <div class="row" style="margin-top:10px">
        <button class="btn ghost" id="paste">📋 PASTE</button>
        <button class="btn grow" id="go">IMPORT ▶</button>
      </div>
      <div id="importing"></div>
    </div>
    <div class="panel">
      <div class="h">📸 FROM A PHOTO</div>
      <p class="small muted" style="margin-bottom:10px">A cookbook page, a handwritten family card or a screenshot. Add up to 4 pages of the same recipe and the AI reads it into a Track Map.</p>
      ${(session.photoPages || []).length ? `<div class="pages">${session.photoPages.map((p, k) => `<div class="page"><img src="${p.preview}" alt=""><button class="x" data-unpage="${k}" aria-label="Remove page">✕</button></div>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:10px">
        ${(session.photoPages || []).length < 4 ? `<label class="btn ghost grow" style="text-align:center">📷 ${(session.photoPages || []).length ? 'ADD A PAGE' : 'TAKE OR PICK A PHOTO'}<input type="file" id="pagesIn" accept="image/*" multiple hidden></label>` : ''}
        ${(session.photoPages || []).length ? `<button class="btn ai grow" id="readPhoto" ${session.photoBusy ? 'disabled' : ''}>${session.photoBusy ? 'READING…' : '✨ READ IT'}</button>` : ''}
      </div>
      ${session.photoBusy ? `<div class="loading">${chef(48)}<div class="loadbar"><i></i></div><span class="px small">READING THE PAGE</span><p class="small muted">About 10–40 seconds.</p></div>` : ''}
      ${session.photoError ? `<div class="flag bad" style="margin-top:10px">${esc(session.photoError)}</div>` : ''}
    </div>
    <div class="panel">
      <div class="h">HOW IT READS THINGS</div>
      <ul class="small" style="padding-left:18px;line-height:1.7">
        <li><b>Recipe sites:</b> reads the hidden recipe card most sites include. Best results.</li>
        <li><b>TikTok:</b> reads the caption. If the recipe is only spoken, paste the steps.</li>
        <li><b>Reels:</b> reads the caption when Instagram allows it.</li>
        ${window.bitDesktop ? '<li><b>On your computer:</b> press <b>Ctrl+V</b> anywhere in Recipix with a link or recipe copied, or drag a link, recipe text or cookbook photos onto the window.</li>' : ''}
        <li><b>Gemini, ChatGPT &amp; other AI chats:</b> tap Copy under the recipe answer and paste it here, or Share it to Recipix. (Their share links can’t be read by other apps.) The AI formatting is tidied up for you, and ✨ Fix it with AI is there if anything’s off.</li>
        <li><b>Anything else:</b> paste the text — captions, notes, a message from Grandma.</li>
      </ul>
      <p class="small muted" style="margin-top:10px">You always get to check everything before saving. Missing amounts are flagged, never guessed. Saved recipes stay private on your phone.</p>
      <button class="btn ghost block" id="trysample" style="margin-top:12px">TRY A SAMPLE CAPTION</button>
      <button class="btn alt block" id="writeNew" style="margin-top:10px">✍ OR WRITE YOUR OWN FROM SCRATCH</button>
    </div>
  </main>`;
}

function reviewView() {
  const d = session.draft;
  if (!d) return go('#/'), '';
  const lanes = d.lanes;
  const laneBtn = (s, l, k) => `<button class="lane-${k + 1}${s.lane === l.id ? ' on' : ''}" data-lane="${esc(s.id)}:${esc(l.id)}">${esc(l.id)}</button>`;
  const joinBtn = (s, l, k) => l.id === s.lane ? '' : `<button class="lane-${k + 1}${(s.merges || []).includes(l.id) ? ' on' : ''}" data-join="${esc(s.id)}:${esc(l.id)}">+ ${esc(l.name)}</button>`;
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">${session.writing ? 'WRITE A RECIPE' : session.editing ? 'EDIT RECIPE' : 'CHECK IT'}</div></header>
  <main>
    ${session.flags.map((f) => `<div class="flag ${f.level}">${esc(f.text)}${f.list ? `<ul class="tastelist">${f.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${d.firstTry ? '<button class="pill" id="firstTry" style="margin-top:8px">↺ use the first version</button>' : ''}` : ''}</div>`).join('')}
    ${d.importDebug?.input && !session.editing ? `<div class="panel aifix">
      <p class="small">${!d.ingredients.length || !d.steps.length ? '<b>This didn’t read well.</b> ' : ''}Something off? The AI chef can re-read the original text into a clean Track Map, keeping its amounts.</p>
      <button class="btn ai block" id="aiFix" ${session.aiFixBusy ? 'disabled' : ''}>${session.aiFixBusy ? 'RE-READING… (10–40 S)' : '✨ FIX IT WITH AI'}</button>
    </div>` : ''}
    <div class="panel photopick">
      ${d.photo ? `<img class="heroimg" src="${d.photo}" alt="">` : d.image ? '<p class="hint">📷 Photo found on the page — it’s saved with the recipe.</p>' : '<p class="hint">No photo yet.</p>'}
      <div class="row" style="margin-top:10px">
        <label class="btn ghost grow" style="text-align:center">📷 ${d.photo ? 'CHANGE PHOTO' : 'ADD PHOTO'}<input type="file" id="photoIn" accept="image/*" hidden></label>
        ${d.photo ? '<button class="btn ghost" id="photoOut">✕</button>' : ''}
      </div>
    </div>
    <div class="panel">
      <label class="lbl">Title</label><input class="field" data-f="title" value="${esc(d.title)}">
      <div class="row">
        <div class="grow"><label class="lbl">Serves</label><input class="field" type="number" min="1" data-f="servings" value="${esc(d.servings)}"></div>
        <div class="grow"><label class="lbl">Hands-on min</label><input class="field" type="number" min="0" data-f="active" value="${esc(d.time?.active || '')}"></div>
        <div class="grow"><label class="lbl">Total min</label><input class="field" type="number" min="0" data-f="total" value="${esc(d.time?.total || '')}"></div>
      </div>
      <label class="lbl">Creator / source</label><input class="field" data-f="creator" value="${esc(d.source?.creator || '')}">
      ${d.source?.url ? `<p class="hint">Link kept: ${esc(d.source.url)}</p>` : ''}
    </div>
    <div class="panel">
      <div class="h">INGREDIENTS · ONE PER LINE</div>
      ${session.writing ? '<p class="hint" style="margin:-4px 0 10px">Type them like you’d say them: “2 cups flour”, “3 cloves garlic, minced”, “salt to taste”. Amounts scale and convert automatically.</p>' : ''}
      ${d.ingredients.map((i, k) => `
        <div class="ed-row${i.missing && i.qty == null ? ' flagged' : ''}">
          <div class="grow"><input class="field" data-ing="${k}" value="${esc(ingLine(i))}">
          ${i.missing && i.qty == null ? `<div class="hint" style="color:var(--accent)">?? ${esc(i.note || 'No amount in the source')} — type an amount, or leave it flagged.</div>` : ''}</div>
          <button class="x" data-delIng="${k}" aria-label="Remove">✕</button>
        </div>`).join('')}
      <button class="btn ghost" id="addIng">+ INGREDIENT</button>
    </div>
    <div class="panel">
      <div class="h">TRACKS</div>
      <p class="hint" style="margin:-4px 0 10px">A track is one bowl, pan or job. Things on different tracks can happen at the same time.</p>
      ${lanes.map((l, k) => `<div class="ed-row"><span class="tag lane-${k + 1}" style="padding:12px 10px">${esc(l.id)}</span><input class="field" data-lanename="${esc(l.id)}" value="${esc(l.name)}"></div>`).join('')}
      ${lanes.length < 3 ? '<button class="btn ghost" id="addLane">+ TRACK</button>' : ''}
    </div>
    <div class="panel">
      <div class="h">STEPS</div>
      <p class="hint" style="margin:-4px 0 10px">${session.writing ? 'Just mention an ingredient (“mix the flour and sugar”) and its amount appears in the step. Give a step a timer and mark slow parts as hands-off. Use tracks when two things happen at once.' : '[brackets] show where an amount appears — it scales with servings.'}</p>
      ${d.steps.map((s, k) => `
        <div class="ed-step">
          <div class="row" style="margin-bottom:6px"><span class="sn">${String(k + 1).padStart(2, '0')}</span><span class="grow"></span><button class="x pill" data-delStep="${k}">✕ remove</button></div>
          <textarea class="field" data-step="${k}">${esc(tokensToMarkers(s.text, d.ingredients))}</textarea>
          <div class="ctl"><span class="muted">Track</span><span class="lanepick row" style="gap:4px">${lanes.map((l, j) => laneBtn(s, l, j)).join('')}</span></div>
          ${lanes.length > 1 ? `<div class="ctl"><span class="muted">Joins in</span><span class="joinpick row" style="gap:4px">${lanes.map((l, j) => joinBtn(s, l, j)).join('')}</span></div>` : ''}
          <div class="ctl"><span class="muted">Timer</span><input class="field" style="width:90px;padding:6px" type="number" min="0" data-timer-min="${k}" value="${esc(s.timer?.min || '')}" placeholder="min"><label class="row" style="gap:4px"><input type="checkbox" data-wait="${k}" ${s.wait ? 'checked' : ''}> hands-off</label></div>
        </div>`).join('')}
      <button class="btn ghost" id="addStep">+ STEP</button>
    </div>
    ${d.importDebug && !session.editing ? '<button class="btn ghost block" id="report" style="margin-bottom:18px">🐞 SEND THIS IMPORT TO FIX THE IMPORTER</button>' : ''}
    <div class="panel"><div class="h">PREVIEW</div>${renderLegend(d)}${renderTrackMap(finalize(structuredClone(d), true), { factor: 1, system: 'orig' })}</div>
  ${signedIn() && (db.family?.books || []).length && !session.editing ? `<div class="panel"><label class="row" style="gap:8px"><input type="checkbox" id="alsoFamily" ${session.alsoFamily ? 'checked' : ''}> <span>Also share to <b>${esc(db.family.books[0].name)}</b> 👪</span></label></div>` : ''}
  </main>
  <div class="dock"><div class="inner"><button class="btn good block" id="saveDraft">✓ SAVE RECIPE</button></div></div>`;
}

function ingLine(i) {
  if (i.raw && !i.edited) return i.raw;
  const amt = i.qty == null ? '' : amountText(i, 1, 'orig') + ' ';
  return `${amt}${i.item}${i.prep ? ', ' + i.prep : ''}${i.loose ? ' ' + i.loose : ''}`.trim();
}

// Read the review form back into the draft.
function syncDraft() {
  const d = session.draft;
  if (!d) return;
  const val = (sel) => $app.querySelector(sel)?.value;
  d.title = val('[data-f=title]')?.trim() || d.title;
  d.servings = Math.max(1, parseInt(val('[data-f=servings]'), 10) || d.servings);
  const total = parseInt(val('[data-f=total]'), 10);
  const active = parseInt(val('[data-f=active]'), 10);
  d.time = { ...(d.time || {}), total: total || null, active: active || null };
  d.source = { ...(d.source || {}), creator: val('[data-f=creator]') ?? d.source?.creator };
  $app.querySelectorAll('[data-ing]').forEach((el) => {
    const k = +el.dataset.ing;
    const old = d.ingredients[k];
    if (el.value.trim() === ingLine(old)) return;
    const n = parseIngredientLine(el.value);
    if (n) d.ingredients[k] = { ...n, id: old.id, edited: true, raw: el.value.trim() };
  });
  $app.querySelectorAll('[data-lanename]').forEach((el) => { const l = d.lanes.find((x) => x.id === el.dataset.lanename); if (l) l.name = el.value.trim() || l.name; });
  $app.querySelectorAll('textarea[data-step]').forEach((el) => { d.steps[+el.dataset.step].text = markersToTokens(el.value, d.ingredients); });
  $app.querySelectorAll('[data-timer-min]').forEach((el) => {
    const s = d.steps[+el.dataset.timerMin];
    const m = parseInt(el.value, 10);
    s.timer = m ? { min: m, label: s.timer?.label || timerFrom(`${m} min ${s.text}`)?.label || 'Timer' } : null;
  });
  $app.querySelectorAll('[data-wait]').forEach((el) => { d.steps[+el.dataset.wait].wait = el.checked; });
}

function finalize(d, preview = false) {
  d.ingredients = d.ingredients.filter((i) => i.item);
  d.steps = d.steps.filter((s) => s.text.trim());
  linkSteps(d.ingredients, d.steps);
  const used = new Set(d.steps.flatMap((s) => [s.lane, ...(s.merges || [])]));
  if (!preview) d.lanes = d.lanes.filter((l) => used.has(l.id));
  if (!d.lanes.length) d.lanes = [{ id: 'A', name: 'Main' }];
  if (!preview && (!d.equipment || !d.equipment.length)) d.equipment = guessEquipment(d.steps.map((s) => s.text));
  return d;
}

function recipeView(r) {
  const ctx = ctxFor(r);
  const shared = !!r._shared;
  const books = db.family?.books || [];
  const have = (session.have[r.id] ||= new Set());
  const prepList = r.ingredients.filter((i) => i.prep && /chop|dice|mince|slice|grate|peel|melt|soft|cube|crush|zest|juice|room|sift|beat|drain|rinse|pack/i.test(i.prep));
  const missing = r.ingredients.filter((i) => i.qty == null && !i.loose);
  const sys = db.prefs.system;
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">${esc(r.title)}</div><button class="icon-btn" data-go="#/theme" aria-label="Colours">🎨</button></header>
  <main>
    <div class="panel">
      <div class="row" style="margin-bottom:8px">${srcBadge(r.source)}<span class="small muted">${esc(r.source?.creator || '')}</span>
        ${r.source?.url ? `<a class="small" href="${esc(r.source.url)}" target="_blank" rel="noopener">open original ↗</a>` : ''}</div>
      ${r.photo ? `<div class="hero">${photoTag(r, 'heroimg')}</div>` : ''}
      <div class="row" style="align-items:flex-start;gap:8px"><h1 class="rtitle grow">${esc(r.title)}</h1>${shared ? '' : `<button class="favbtn${r.fav ? ' on' : ''}" id="fav" aria-label="Favourite">${r.fav ? '★' : '☆'}</button>`}</div>
      ${shared ? '' : `<div class="rate">${starsHtml(r.rating, 'rstar')}${r.cooked ? `<span class="small muted">cooked ${r.cooked}×</span>` : ''}</div>`}
      ${shared ? `<p class="small muted" style="margin-bottom:6px">👪 Shared by <b>${esc(r._by || 'family')}</b> in ${esc(r._bookName)}</p>` : `
      <div class="chips tagrow">${[...new Set([...SUGGESTED_TAGS, ...allTags()])].map((t) => `<button class="tchip${(r.tags || []).includes(t) ? ' on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}<button class="tchip add" id="newTag">+ tag</button>${collectionButton(r)}</div>
      ${coursePicker(r)}`}
      <div class="stats">
        <div class="stat"><b>${r.time?.active ? minutesText(r.time.active) : '—'}</b><span>hands-on</span></div>
        <div class="stat"><b>${r.time?.total ? minutesText(r.time.total) : '—'}</b><span>total</span></div>
        <div class="stat"><b>${maxParallel(r)}×</b><span>at once</span></div>
      </div>
      <div class="row" style="justify-content:space-between">
        <div class="scaler"><button data-serv="-1" aria-label="Fewer">−</button><output>${ctx.servings} ${esc(r.servingsLabel || 'servings')}</output><button data-serv="1" aria-label="More">+</button></div>
        ${ctx.servings !== r.servings ? `<button class="pill" data-serv="reset">reset ×${Math.round(ctx.factor * 100) / 100}</button>` : ''}
      </div>
      <div class="seg-ctl" style="margin-top:12px">
        ${[['orig', 'AS WRITTEN'], ['metric', 'METRIC'], ['us', 'US CUPS']].map(([k, l]) => `<button data-sys="${k}" class="${sys === k ? 'on' : ''}">${l}</button>`).join('')}
      </div>
    </div>

    ${r.needsReview ? `<div class="panel newbox">
      <div class="h">${r.source?.via === 'connect' ? `✨ NEW FROM ${esc(r.source.askedBy || r.source.creator || 'YOUR AI').toUpperCase()}` : '📌 NEW FROM PINTEREST'}${r.source?.board ? ' · ' + esc(r.source.board).toUpperCase() : ''}</div>
      ${(r.reviewFlags || []).map((f) => `<div class="flag ${f.level}">${esc(f.text)}</div>`).join('')}
      <div class="row"><button class="btn good grow" id="looksGood">✓ LOOKS GOOD</button><button class="btn ghost grow" data-go="#/edit/${esc(r.id)}">✎ FIX IT</button></div>
    </div>` : ''}
    ${missing.length ? `<div class="flag warn">?? ${missing.length} amount${missing.length > 1 ? 's' : ''} missing from the source: ${missing.map((i) => esc(i.item)).join(', ')}. <a href="#/edit/${esc(r.id)}">Fill in</a></div>` : ''}

    ${r.equipment?.length || prepList.length ? `<div class="panel">
      <div class="h">BEFORE YOU START</div>
      ${r.equipment?.length ? `<p class="small muted" style="margin-bottom:6px">Get out:</p><div class="chips" style="margin-bottom:12px">${r.equipment.map((e) => `<span class="chip">${esc(e)}</span>`).join('')}</div>` : ''}
      ${prepList.length ? `<p class="small muted">Prep first:</p><ul class="checklist">${prepList.map((i) => `<li data-have="prep-${esc(i.id)}" class="${have.has('prep-' + i.id) ? 'on' : ''}"><span class="box">${have.has('prep-' + i.id) ? '✓' : ''}</span><span class="txt">${esc(cap(i.item))} <span class="prep">→ ${esc(i.prep)}</span></span></li>`).join('')}</ul>` : ''}
    </div>` : ''}

    <div class="panel">
      <div class="row" style="justify-content:space-between;margin-bottom:6px"><div class="h" style="margin:0">INGREDIENTS</div><span class="small muted">tick what you have</span></div>
      <ul class="checklist">${r.ingredients.map((i) => {
        const a = amountText(i, ctx.factor, sys);
        const on = have.has(i.id);
        return `<li data-have="${esc(i.id)}" class="${on ? 'on' : ''}"><span class="box">${on ? '✓' : ''}</span><span class="txt">
          ${a == null ? '<b class="amt missing">??</b>' : `<b class="amt">${esc(a)}</b>`} ${esc(itemText(i, ctx.factor))}${i.prep ? `<span class="prep">, ${esc(i.prep)}</span>` : ''}
          ${a == null ? `<span class="ingnote">${esc(i.note || 'No amount in the source')}${i.suggest ? ` · <span class="sug">suggested: ${esc(amountText({ ...i, ...i.suggest, missing: false }, ctx.factor, sys))}</span>` : ''}</span>` : ''}
          ${i.was ? `<span class="ingnote">⇄ swapped for ${esc(i.was.item)}${i.swapNote ? ` · ${esc(i.swapNote)}` : ''} <button class="pill" data-unswap="${esc(i.id)}">↺ undo</button></span>` : ''}
        </span><button class="swapbtn" data-swap="${esc(i.id)}" aria-label="Swap ${esc(i.item)}">⇄</button></li>`;
      }).join('')}</ul>
      <button class="btn alt block" id="toList" style="margin-top:12px">🛒 ${db.grocery.entries.some((e) => e.rid === r.id) ? 'UPDATE LIST' : 'ADD MISSING TO LIST'}${have.size ? ` · ${r.ingredients.filter((i) => !have.has(i.id)).length} ITEMS` : ''}</button>
    </div>

    ${platePanels(r)}
    ${r.notes?.length || !shared ? `<div class="panel">
      <div class="h">📝 YOUR NOTES</div>
      ${(r.notes || []).map((n, k) => `<div class="note"><span class="small muted">${new Date(n.at).toLocaleDateString()}</span><p>${esc(n.text)}</p>${shared ? '' : `<button class="x" data-delnote="${k}" aria-label="Delete note">✕</button>`}</div>`).join('')}
      ${shared ? '' : `<div class="row"><input class="field grow" id="noteIn" placeholder="Note for next time…"><button class="btn ghost" id="addNote">ADD</button></div>`}
    </div>` : ''}
    ${nutritionPanel(r)}
    <div class="panel">
      <div class="h">🍲 COOK IT ANOTHER WAY</div>
      <p class="small muted" style="margin-bottom:10px">The AI chef rewrites it for a different appliance as a new version. Your original stays as it is.</p>
      <div class="chips">${METHODS.filter(([k]) => k && k !== methodOf(r)).map(([k, l]) => `<button class="tchip" data-convert="${esc(k)}">${esc(l)}</button>`).join('')}</div>
      ${db.plates?.length ? '' : '<p class="small" style="margin-top:12px">Someone needs their food a certain way? <button class="pill" data-go="#/plates">🍽 set up their plate</button></p>'}
    </div>
    ${r.tips?.length ? `<div class="panel"><div class="h">✨ CHEF’S TIPS</div><ul class="tips">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}

    <div class="panel">
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <div class="h" style="margin:0">METHOD</div>
        <div class="seg-ctl" style="width:190px">
          <button data-view="map" class="${db.prefs.view === 'map' ? 'on' : ''}">TRACK MAP</button>
          <button data-view="list" class="${db.prefs.view === 'list' ? 'on' : ''}">LIST</button>
        </div>
      </div>
      ${db.prefs.view === 'map' ? renderLegend(r) + renderTrackMap(r, ctx) : renderList(r, ctx)}
      <p class="hint" style="margin-top:8px">Tap a step to tick it off.</p>
    </div>

    <div class="row" style="margin-bottom:10px">
      ${shared ? '' : '<button class="btn ghost grow" id="planIt">📅 PLAN IT</button>'}
      <button class="btn ghost grow" id="shareCard">📤 SHARE CARD</button>
      <button class="btn ghost grow" id="aiTweak">✨ AI TWEAK</button>
      ${shared ? '<button class="btn good grow" id="saveShared">⬇ SAVE TO MY COOKBOOK</button>' : signedIn() && books.length ? '<button class="btn ghost grow" id="toFamily">👪 SHARE TO FAMILY</button>' : ''}
      ${togetherButton()}
    </div>
    ${session.planPick === r.id ? `<div class="panel"><div class="h">📅 COOK IT ON…</div><div class="chips">${nextDays(7).map((dd) => `<button class="tchip${(db.plan?.days?.[dd.key] || []).includes(r.id) ? ' on' : ''}" data-planday="${dd.key}">${esc(dd.label)}</button>`).join('')}</div></div>` : ''}
    ${shared ? '' : `<div class="row">
      <button class="btn ghost grow" data-go="#/edit/${esc(r.id)}">✎ EDIT</button>
      <button class="btn ghost grow" id="dup">⧉ MY VERSION</button>
      <button class="btn ghost" id="del" aria-label="Delete">🗑</button>
    </div>
    ${r.importDebug ? '<button class="btn ghost block" id="report" style="margin-top:12px">🐞 THIS IMPORT WENT WRONG</button>' : ''}`}
  </main>
  <div class="dock"><div class="inner"><button class="btn block" id="cook">▶ COOK MODE</button></div></div>`;
}

const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
// Meal types are categories now (see categories.js); tags are your own collections.
const SUGGESTED_TAGS = ['Quick', 'Baking', 'Holiday'];

function coursePicker(r) {
  const cur = categoryOf(r), picked = !!r.course && r.course === cur;
  return `<div class="coursepick"><div class="small muted">CATEGORY · ${picked ? 'your pick (tap it again to let Recipix guess)' : 'Recipix’s guess, tap to change'}</div>
    <div class="courses">${CATEGORIES.map((c) => `<button class="course${c.key === cur ? ' on' : ''}${c.key === cur && !picked ? ' guess' : ''}" data-course="${c.key}" aria-pressed="${c.key === cur}">${foodIcon(c.key, 24)}<span>${esc(c.label)}</span></button>`).join('')}</div></div>`;
}
function allTags() {
  const seen = new Set();
  for (const r of db.recipes) for (const t of r.tags || []) seen.add(t);
  return [...seen].sort();
}

function settingsView() {
  const st = session.alerts;
  const row = (ok, label, help, btn) => `<div class="setrow"><div class="grow"><b>${label}</b><span class="small muted">${help}</span></div>${ok ? '<span class="okmark">✓ ON</span>' : btn}</div>`;
  const boards = db.pinterest?.boards || [];
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">SETTINGS</div></header>
  <main>
    <div class="panel">
      <div class="h">☁ 128BIT ACCOUNT</div>
      ${signedIn() ? `
        <div class="setrow"><div class="grow"><b>${esc(accountEmail() || 'Signed in')}</b><span class="small muted">${session.syncing2 ? '⟳ Syncing…' : db.sync?.error ? `<span style="color:var(--accent)">${esc(db.sync.error)}</span>` : db.sync?.last ? `Synced ${ago(db.sync.last)} · recipes, list, XP and colours` : 'Not synced yet'}</span></div>
          <button class="btn alt" id="syncAcc" ${session.syncing2 ? 'disabled' : ''}>SYNC</button></div>
        <div class="setrow"><div class="grow"><b>Share cooking to my family feed</b><span class="small muted">Recipes you save and cook show up on 128bit Tracker’s timeline. Off until you turn it on.</span></div>
          <div class="seg-ctl" style="width:120px"><button data-feed="1" class="${db.prefs.shareFeed ? 'on' : ''}">ON</button><button data-feed="0" class="${db.prefs.shareFeed ? '' : 'on'}">OFF</button></div></div>
        <div class="row" style="margin-top:10px"><button class="btn ghost grow" id="signOut">SIGN OUT</button><button class="btn ghost grow" id="wipeServer">REMOVE FROM SERVER</button></div>`
      : `
        <p class="small muted" style="margin-bottom:10px">Sign in with the same account as 128bit Play, Tracker and FIT to keep your recipes, grocery list, XP and colours on all your devices.</p>
        <input class="field" id="accEmail" type="email" autocomplete="email" placeholder="Email" value="${esc(session.accEmail || '')}" style="margin-bottom:8px">
        <input class="field" id="accPass" type="password" autocomplete="current-password" placeholder="Password">
        <div class="row" style="margin-top:10px"><button class="btn grow" id="accIn">SIGN IN</button><button class="btn ghost grow" id="accUp">CREATE ACCOUNT</button></div>
        <button class="pill" id="accForgot" style="margin-top:10px">Forgot password?</button>
        <div id="accMsg"></div>`}
    </div>
    ${signedIn() ? `<div class="panel">
      <div class="h">👪 FAMILY COOKBOOK</div>
      <p class="small muted" style="margin-bottom:10px">A recipe book you share with family. Everyone with the code can add recipes and save copies. Each person still has their own cookbook.</p>
      <label class="lbl">Your name (shown on recipes you share)</label>
      <input class="field" id="famName" value="${esc(db.family?.name || '')}" placeholder="e.g. Dad">
      ${(db.family?.books || []).map((b) => `<div class="setrow"><div class="grow"><b>${esc(b.name)}</b><span class="small muted">${((n) => `${n} recipe${n === 1 ? '' : 's'}`)(Object.keys(db.family.recipes?.[b.id] || {}).length)}</span><span class="codeline">CODE <b class="px code">${esc(b.code)}</b></span></div>
        <button class="btn ghost" data-sharecode="${esc(b.code)}" data-bookname="${esc(b.name)}">INVITE</button><button class="x pill" data-leave="${esc(b.id)}">leave</button></div>`).join('')}
      <div class="row" style="margin-top:10px"><input class="field grow" id="bookName" placeholder="New cookbook name"><button class="btn" id="mkBook">CREATE</button></div>
      <div class="row" style="margin-top:8px"><input class="field grow" id="bookCode" placeholder="Join code (6 letters)" style="text-transform:uppercase"><button class="btn alt" id="joinBook">JOIN</button></div>
      <div id="famMsg"></div>
    </div>` : ''}
    <div class="panel">
      <div class="h">⏱ TIMER ALERTS</div>
      ${!BitNative ? '<p class="small muted">Timer alarms ring through Do Not Disturb in the Android app. In this browser preview they only beep while the page is open.</p>' : !st ? '<p class="small muted">Checking…</p>' : `
        ${row(st.notifications, 'Notifications', 'So timers ring when Recipix is closed or the screen is off.', '<button class="btn alt" data-perm="notifications">ALLOW</button>')}
        ${row(st.exactAlarms, 'On-the-second timing', 'Without it, Android may ring a timer up to a minute late.', '<button class="btn alt" data-perm="exact">FIX</button>')}
        ${row(st.dnd, 'Ring through Do Not Disturb', 'Timers already use the alarm sound, which Do Not Disturb lets through unless you muted alarms. Turn this on to get through even then.', '<button class="btn alt" data-perm="dnd">ALLOW</button>')}
        <p class="hint" style="margin-top:8px">Running timers show a live countdown in your notifications and on the lock screen. For your home screen: long-press an empty spot › Widgets › Recipix timers.</p>
        <button class="btn ghost block" id="testTimer" style="margin-top:12px">TEST: RING IN 10 SECONDS</button>`}
    </div>

    <div class="panel">
      <div class="h">📌 PINTEREST BOARDS</div>
      <p class="small muted" style="margin-bottom:10px">Follow a <b>public</b> board. Pins you add to it that link to a recipe show up in your cookbook marked NEW for a quick check. Recipix looks for new pins whenever you open it.</p>
      <div class="row"><input class="field grow" id="boardUrl" placeholder="pinterest.com/you/dinner-ideas"><button class="btn" id="addBoard">FOLLOW</button></div>
      <div id="boardMsg"></div>
      ${boards.map((b, k) => `<div class="setrow"><div class="grow"><b>${esc(b.name)}</b><span class="small muted">${b.error ? `<span style="color:var(--accent)">${esc(b.error)}</span>` : b.last ? `checked ${ago(b.last)} · ${b.added || 0} added` : 'not checked yet'}</span></div><button class="x pill" data-unboard="${k}">✕ unfollow</button></div>`).join('')}
      ${boards.length ? `<button class="btn ghost block" id="syncNow" style="margin-top:10px" ${session.syncing ? 'disabled' : ''}>${session.syncing ? '⟳ CHECKING…' : '⟳ CHECK NOW'}</button>` : ''}
      ${!BitNative ? '<p class="hint">Board syncing works in the Android app (browsers block reading Pinterest).</p>' : ''}
    </div>

    <div class="panel">
      <div class="h">TIKTOK & REELS</div>
      <p class="small muted">TikTok and Instagram don’t let other apps read your saved collections, so there’s no auto-sync for those. Instead, tap <b>Share</b> on any video and pick <b>Recipix</b>, which takes two taps.</p>
    </div>

    <div class="panel">
      <div class="h">LOOK & FEEL</div>
      <button class="btn ghost block" data-go="#/theme">🎨 COLOURS & THEMES</button>
      <div class="setrow" style="margin-top:10px"><div class="grow"><b>Animations</b><span class="small muted">Steam, bubbling timers, confetti and wipes.</span></div>
        <div class="seg-ctl" style="width:150px"><button data-motion="1" class="${db.prefs.motion !== false ? 'on' : ''}">ON</button><button data-motion="0" class="${db.prefs.motion === false ? 'on' : ''}">CALM</button></div></div>
      <div class="setrow" style="margin-top:10px"><div class="grow"><b>Sounds & haptics</b><span class="small muted">Chiptune blips, fanfares and little buzzes.</span></div>
        <div class="seg-ctl" style="width:150px"><button data-sound="1" class="${db.prefs.sound !== false ? 'on' : ''}">ON</button><button data-sound="0" class="${db.prefs.sound === false ? 'on' : ''}">OFF</button></div></div>
    </div>
    <div class="panel">
      <div class="h">💾 BACKUP</div>
      <p class="small muted" style="margin-bottom:10px">Save everything (recipes, photos, grocery list, XP, boards, colours) to a file, or load one back. Restoring adds to what's here and never deletes.</p>
      <div class="row"><button class="btn ghost grow" id="backup">⬇ SAVE BACKUP</button><label class="btn ghost grow" style="text-align:center">⬆ RESTORE<input type="file" id="restore" accept="application/json,.json" hidden></label></div>
    </div>

    <div class="panel">
      <div class="h">ABOUT</div>
      <div class="setrow"><div class="grow"><b>Recipix v${esc(VERSION)}</b><span class="small muted">${session.update ? `v${esc(session.update.version)} is available` : 'Checks GitHub Releases for new builds'}</span></div>
        ${session.update ? '<button class="btn good" data-update>⬇ UPDATE</button>' : '<button class="btn ghost" id="checkUpd">CHECK</button>'}</div>
      <button class="btn ghost block" data-go="#/badges" style="margin-top:10px">${trophy(14)} BADGES & LEVEL</button>
    </div>
    <p class="small muted" style="text-align:center">★ ${db.xp || 0} XP · ${db.recipes.length} recipes</p>
  </main>`;
}

const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

async function refreshAlerts() {
  if (!BitNative) return;
  try { session.alerts = await BitNative.alertStatus(); } catch { session.alerts = null; }
  if (location.hash.startsWith('#/settings')) rerender();
}

// ---------- Pinterest sync ----------
async function runPinterestSync(manual = false) {
  const boards = db.pinterest?.boards || [];
  if (!boards.length || session.syncing || !BitNative && !manual) return;
  session.syncing = true;
  if (['', '#/', '#/settings'].includes(location.hash)) rerender();
  try {
    const { added } = await syncBoards(boards, {
      saveRecipe: (rec) => { db.recipes.unshift(rec); emit('recipe.saved', { recipeId: rec.id, title: rec.title, platform: 'pinterest' }); award(XP.save, 'saved'); ensurePhoto(rec); },
      isKnownUrl: (u) => db.recipes.some((r) => r.source?.url === u),
    });
    save();
    if (added) toast(`📌 ${added} new recipe${added > 1 ? 's' : ''} from Pinterest`);
    else if (manual) toast('No new recipe pins');
  } catch { if (manual) toast('Couldn’t reach Pinterest'); }
  session.syncing = false;
  if (['', '#/', '#/settings'].includes(location.hash)) rerender();
}

// "What can I make?": tick what you have, recipes sort by how little is missing.
const STAPLES = ['salt', 'pepper', 'oil', 'olive oil', 'water', 'black pepper', 'vegetable oil'];
function fridgeData() {
  db.fridge ||= { have: [], staples: true };
  const counts = new Map();
  const all = [...db.recipes, ...(db.family ? familyRecipes(db) : [])];
  for (const r of all) for (const i of r.ingredients) {
    const k = keyOf(i.item); if (!k) continue;
    const c = counts.get(k) || { key: k, name: i.item.toLowerCase(), n: 0 };
    c.n++; if (i.item.length < c.name.length) c.name = i.item.toLowerCase();
    counts.set(k, c);
  }
  const have = new Set([...db.fridge.have, ...pantryHave(db, counts.keys())]);
  const staple = (k) => db.fridge.staples && STAPLES.includes(k);
  const results = all.map((r) => {
    const need = [...new Map(r.ingredients.filter((i) => !i.loose).map((i) => [keyOf(i.item), i])).entries()].filter(([k]) => k && !staple(k));
    const missing = need.filter(([k]) => !have.has(k));
    return { r, need: need.length, missing: missing.map(([, i]) => i), got: need.length - missing.length };
  }).filter((x) => x.got > 0 || !have.size).sort((a, b) => a.missing.length - b.missing.length || b.got - a.got);
  return { chips: [...counts.values()].filter((c) => !staple(c.key)).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), have, results };
}

function fridgeView() {
  const { chips, have, results } = fridgeData();
  const q = (session.fq || '').toLowerCase();
  const shown = chips.filter((c) => !q || c.name.includes(q));
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">WHAT CAN I MAKE?</div></header>
  <main>
    <div class="panel">
      <div class="row" style="justify-content:space-between;margin-bottom:12px"><div class="h" style="margin:0">🧊 TAP WHAT YOU HAVE · ${have.size}</div><a class="pill" href="#/pantry">🥫 Pantry</a></div>
      <input class="field" id="fq" placeholder="Find an ingredient…" value="${esc(session.fq || '')}" style="margin-bottom:10px">
      <div class="chips">${shown.map((c) => `<button class="tchip${have.has(c.key) ? ' on' : ''}${have.has(c.key) && !db.fridge.have.includes(c.key) ? ' pan' : ''}" ${have.has(c.key) && !db.fridge.have.includes(c.key) ? 'data-go="#/pantry" title="In your pantry"' : `data-have-k="${esc(c.key)}"`}>${esc(c.name)}</button>`).join('') || '<span class="small muted">No ingredients match.</span>'}</div>
      <div class="row" style="margin-top:12px;justify-content:space-between">
        <label class="row small" style="gap:6px"><input type="checkbox" id="staples" ${db.fridge.staples ? 'checked' : ''}> I always have salt, pepper, oil & water</label>
        ${have.size ? '<button class="pill" id="fridgeClear">clear</button>' : ''}
      </div>
    </div>
    ${!have.size ? '<p class="small muted" style="text-align:center">Tick a few things in your kitchen and the best matches show up here.</p>' : results.length ? results.map(({ r, missing, need }) => `
      <div class="panel rcard fridgecard" data-open="${esc(r._shared ? 'f:' + r.id : r.id)}">
        ${r.photo ? photoTag(r, 'thumb') : `<div class="cattile" title="${esc(categoryLabel(categoryOf(r)))}">${foodIcon(categoryOf(r), 48)}</div>`}
        <div class="body">
          <h3>${esc(r.title)}</h3>
          ${missing.length ? `<div class="small"><b style="color:var(--accent2)">Missing ${missing.length} of ${need}:</b> <span class="muted">${missing.slice(0, 6).map((i) => esc(i.item)).join(', ')}${missing.length > 6 ? '…' : ''}</span></div>` : '<div class="small" style="color:var(--good);font-weight:700">✓ You have everything!</div>'}
          <div class="xpbar" style="margin:8px 0 0"><i style="width:${Math.round(((need - missing.length) / Math.max(1, need)) * 100)}%;background:var(--good)"></i></div>
        </div>
        ${missing.length && !r._shared ? `<button class="cardcart" data-cartmissing="${esc(r.id)}" aria-label="Add missing to grocery list">🛒</button>` : ''}
      </div>`).join('') : '<div class="empty">No recipes use those ingredients yet.</div>'}
  </main>`;
}

// ---------- AI chef ----------
// How the AI chef should cook it, and how "Cook it another way" converts a recipe.
const METHODS = [['', 'ANY', ''], ['slow cooker', '🍲 SLOW COOKER', 'Make it in a slow cooker (crock pot), not the oven. Brown things in a pan first only if it really helps the flavour; everything else goes straight into a "Slow cooker" track. Give the LOW cooking time as the timer (hands-off) and mention the HIGH time in a tip. Slow cookers lose almost no liquid, so use less liquid than a stovetop or oven recipe.'],
  ['oven', '♨ OVEN', 'Cook it in the oven.'], ['stovetop', '🔥 STOVETOP', 'Cook it on the stovetop only, no oven.'],
  ['air fryer', '💨 AIR FRYER', 'Cook it in an air fryer, not the oven. Give air-fryer temperatures and times, and say when to shake or flip.'],
  ['instant pot', '⚡ INSTANT POT', 'Cook it in an Instant Pot / electric pressure cooker: sauté mode first if useful, then pressure-cook on HIGH, with the natural or quick release as its own timed step.'],
  ['no-cook', '🥗 NO COOK', 'No cooking at all: no oven, stove or appliances.']];
const methodOf = (r) => { const t = [...(r.equipment || []), ...r.lanes.map((l) => l.name), ...r.steps.map((s) => s.text)].join(' ').toLowerCase(); return /slow cooker|crock ?pot/.test(t) ? 'slow cooker' : /instant pot|pressure cook/.test(t) ? 'instant pot' : /air fry/.test(t) ? 'air fryer' : /\boven\b|bake|roast/.test(t) ? 'oven' : /pan|pot|skillet|stove|simmer|boil|fry/.test(t) ? 'stovetop' : ''; };
const AI_IDEAS = ['Slow cooker chili', 'Quick weeknight pasta', 'Use up ripe bananas', 'High-protein breakfast', 'Kid-friendly dinner', 'One-pan chicken', 'Vegan curry', 'Easy birthday cake', 'Meal-prep lunches'];
function tastePanel(a) {
  const t = tasteOf(db), n = t.loved.length + t.disliked.length, on = a.taste !== false;
  const list = (h, v) => (v.length ? `<p class="lbl" style="margin-top:10px">${h}</p><ul class="small tastelist">${v.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  return `<details class="panel engpanel" id="tastePanel">
      <summary class="h">👅 MY TASTE · <span class="muted">${on ? (n || t.notes.length ? 'LEARNING' : 'NEW') : 'OFF'}</span></summary>
      <label class="row small" style="gap:8px;margin-top:12px"><input type="checkbox" id="aiTaste" ${on ? 'checked' : ''}> Shape new recipes and ideas to what I like</label>
      <label class="row small" style="gap:8px;margin-top:12px"><input type="checkbox" id="aiSecond" ${a.second !== false ? 'checked' : ''}> Have a second AI check every new recipe</label>
      <label class="lbl" for="aiAbout" style="margin-top:12px">Anything the chef should know?</label>
      <input class="field" id="aiAbout" maxlength="300" placeholder="e.g. love spicy, go easy on salt, kids hate mushrooms" value="${esc(a.about || '')}">
      ${n || t.notes.length ? `${list('You loved', t.loved)}${list('Not for you', t.disliked)}${list('Your cook notes', t.notes)}` : '<p class="hint">Nothing learned yet. Give recipes stars and leave a note after cooking, like “needed more garlic”.</p>'}
      <p class="hint">When this is on, the list above goes to the AI with your request, so keep private things out of your notes. Allergies belong in the allergy box, not here.</p>
    </details>`;
}
function aiView() {
  const a = (db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false });
  const eng = session.aiEngines;
  const busy = session.aiBusy;
  if (!signedIn()) return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">AI CHEF</div></header>
  <main><div class="panel empty">${chef(48)}<p style="margin:12px 0">The AI chef works with your 128bit account (it keeps everyone’s AI use fair).</p><button class="btn" data-go="#/settings">SIGN IN</button></div></main>`;
  const engBtn = (k, label, sub) => `<button data-engine="${k}" class="${a.engine === k ? 'on' : ''}" ${eng && !eng[k] ? 'disabled title="Not set up on the server yet"' : ''}>${label}<small>${a.models?.[k] ? esc(a.models[k].split('/').pop().replace(/:free$/, '')) : sub}</small></button>`;
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">✨ AI CHEF</div></header>
  <main>
    <div class="panel">
      <div class="h">WHAT DO YOU WANT TO MAKE?</div>
      <textarea class="field" id="aiPrompt" placeholder="e.g. cosy chicken soup with what I’ve got, or a chocolate cake for 12 that isn’t too sweet" ${busy ? 'disabled' : ''}>${esc(session.aiPrompt || '')}</textarea>
      <div class="chips" style="margin-top:10px">${AI_IDEAS.map((i) => `<button class="tchip" data-idea="${esc(i)}">${esc(i)}</button>`).join('')}</div>
    </div>
    <div class="panel">
      <div class="row">
        <div class="grow"><label class="lbl">Serves</label><input class="field" type="number" min="1" max="50" id="aiServ" value="${esc(a.servings)}"></div>
        <div class="grow"><label class="lbl">Time</label><select class="field" id="aiTime">${[['', 'Any'], ['15 minutes', '15 min'], ['30 minutes', '30 min'], ['1 hour', '1 hour'], ['all afternoon', 'Lots']].map(([v, l]) => `<option value="${v}" ${a.time === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <label class="lbl">Cook it in</label>
      <div class="chips" style="margin-bottom:10px">${METHODS.map(([k, l]) => `<button class="tchip${(a.method || '') === k ? ' on' : ''}" data-method="${esc(k)}">${esc(l)}</button>`).join('')}</div>
      <label class="lbl">Diet, allergies, things to avoid</label>
      <input class="field" id="aiDiet" placeholder="e.g. no nuts, vegetarian, dairy-free" value="${esc(a.diet || '')}">
      <label class="row small" style="gap:8px;margin-top:12px"><input type="checkbox" id="aiFridge" ${a.useFridge ? 'checked' : ''}> Use what’s in my fridge (${(db.fridge?.have || []).length} ticked in 🧊 What can I make?)</label>
    </div>
    ${session.aiTasting ? `<div class="loading">${chef(56)}<div class="loadbar"><i></i></div><span class="px small">TASTING IT…</span><p class="small muted">A second AI is checking the seasoning, amounts, times and safety. Up to a minute.</p><button class="pill" id="aiSkipCheck" style="margin-top:8px">skip the check</button></div>`
      : busy ? `<div class="loading">${chef(56)}<div class="loadbar"><i></i></div><span class="px small">COOKING UP ${session.aiPicked ? esc(session.aiPicked.toUpperCase()) : 'YOUR RECIPE'}</span><p class="small muted">${['groq', 'cerebras'].includes(a.engine) ? 'A few seconds…' : a.engine === 'claude' ? 'This takes about 20–40 seconds.' : 'About 10–30 seconds…'}</p></div>`
      : session.ideasBusy ? `<div class="loading">${chef(56)}<div class="loadbar"><i></i></div><span class="px small">THINKING OF IDEAS</span><p class="small muted">A few seconds…</p></div>`
      : session.aiIdeas?.length ? `<div class="h" style="margin-top:4px">✨ PICK ONE TO COOK</div>
        <div class="ideas">${session.aiIdeas.map((i, k) => `<button class="panel ideacard" data-pickidea="${k}">
          <b class="ideatitle">${esc(i.title)}</b><span class="small">${esc(i.desc)}</span>
          <span class="ideameta">${i.minutes ? `<span class="chip">⏱ ${minutesText(i.minutes)}</span>` : ''}${(i.tags || []).map((t) => `<span class="chip">${esc(t)}</span>`).join('')}<span class="ideago">COOK THIS ▶</span></span></button>`).join('')}</div>
        <div class="row" style="margin-top:10px"><button class="btn ghost grow" id="aiMoreIdeas">↻ MORE IDEAS</button><button class="btn ghost grow" id="aiIdeasClear">✕ START OVER</button></div>`
      : `<button class="btn ai block" id="aiIdeasGo">✨ SHOW ME IDEAS</button>
        <button class="pill" id="aiGo" style="display:block;margin:10px auto 0">or skip the ideas and make it straight away</button>`}
    <div id="aiMsg">${session.aiError ? `<div class="flag bad" style="margin-top:12px">${esc(session.aiError)}</div>` : ''}</div>
    ${db.plates?.length ? `<p class="small" style="margin:0 0 12px">🍽 ${db.plates.some((p) => p.inNew !== false) ? 'New recipes will work with your plates.' : 'Plates are left out of new recipes.'} <button class="pill" data-go="#/plates">change</button></p>` : ''}
    ${tastePanel(a)}
    <details class="panel engpanel" ${session.aiCheck || session.aiChecking ? 'open' : ''}>
      <summary class="h">⚙ AI ENGINE · <span class="muted">${esc({ gemini: 'GEMINI', openrouter: 'OPENROUTER', grok: 'GROK', groq: 'GROQ', cerebras: 'CEREBRAS', claude: 'CLAUDE' }[a.engine] || '')}</span></summary>
      <div class="engines">${engBtn('gemini', 'GEMINI', '1st choice')}${engBtn('groq', 'GROQ', 'gpt-oss-120b')}${engBtn('openrouter', 'OPENROUTER', 'free models')}${engBtn('grok', 'GROK', 'by xAI')}${engBtn('cerebras', 'CEREBRAS', 'lightning fast')}${engBtn('claude', 'CLAUDE', 'best recipes')}</div>
      ${['gemini', 'groq'].includes(a.engine) ? ((next) => (next.length ? `<p class="hint">If ${ENGINE_NAMES[a.engine]} fails, ${next.join(', then ')} take${next.length === 1 && next[0] !== 'OpenRouter’s free models' ? 's' : ''} over automatically.</p>` : ''))([a.engine === 'gemini' ? 'groq' : 'gemini', 'openrouter'].filter((e) => eng?.[e]).map((e) => ({ groq: 'Groq (gpt-oss-120b)', gemini: 'Gemini', openrouter: 'OpenRouter’s free models' })[e])) : ''}
      ${eng && !Object.values(eng).some(Boolean) ? '<p class="hint" style="color:var(--accent)">The 128bit server didn’t list any AI engines. <button class="pill" id="aiRecheck">↻ check again</button></p>' : ''}
      <button class="btn ghost block" id="aiCheck" style="margin-top:12px" ${session.aiChecking ? 'disabled' : ''}>${session.aiChecking ? '🔍 TESTING EACH ENGINE… (UP TO A MINUTE)' : '🔍 CHECK ENGINES'}</button>
      ${session.aiCheck ? engineReport(session.aiCheck) : ''}
    </details>
    <p class="small muted" style="text-align:center;margin-top:14px">You check and edit every AI recipe before it’s saved. AI can get things wrong, so trust your nose.</p>
  </main>`;
}

const ENGINE_NAMES = { gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter', grok: 'Grok', cerebras: 'Cerebras', claude: 'Claude' };
// Ask the server which engines have keys. Re-checked every time AI Chef opens
// (at most every 15 s), so keys added on the server show up without a restart.
let enginesAt = 0;
function refreshEngines(force = false) {
  if (!signedIn() || session.aiEnginesBusy || (!force && Date.now() - enginesAt < 15000)) return;
  session.aiEnginesBusy = true;
  callFunction('bitrecipe-ai', null, { method: 'GET' }).then((r) => {
    enginesAt = Date.now();
    const before = JSON.stringify(session.aiEngines);
    session.aiEngines = r.engines;
    db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false };
    if (r.engines && !r.engines[db.ai.engine]) db.ai.engine = ['gemini', 'groq', 'openrouter', 'grok', 'cerebras', 'claude'].find((e) => r.engines[e]) || db.ai.engine;
    if (location.hash === '#/ai' && JSON.stringify(r.engines) !== before) rerender();
  }).catch(() => {}).finally(() => { session.aiEnginesBusy = false; });
}

// Results of "Check engines": a tiny test recipe through every engine that has a key.
function engineReport(c) {
  const names = ENGINE_NAMES;
  const picks = db.ai?.models || {};
  const rows = Object.entries(names).map(([k, label]) => {
    const r = c[k] || {};
    if (!r.set) return `<div class="setrow"><div class="grow"><b>${label}</b></div><span class="small muted">no key</span></div>`;
    const state = r.ok ? `<b style="color:var(--good)">✓ works</b> · ${(r.ms / 1000).toFixed(1)}s` : '<b style="color:var(--accent)">✗ failed</b>';
    const scan = session.aiScan?.[k];
    const test = session.aiTest?.[k];
    const models = r.models || [];
    const sel = session.aiSel?.[k] || picks[k] || r.model || models[0] || '';
    return `<div class="engrow">
      <div class="setrow"><div class="grow"><b>${label}</b><span class="small muted">${r.ok ? `model: ${esc(r.model || '?')}` : esc(r.error || '')}${picks[k] ? ' · <b>your pick</b>' : ''}</span></div><span class="small">${state}</span></div>
      ${!r.ok ? `<button class="btn alt block" data-scan="${k}" ${scan?.busy ? 'disabled' : ''}>${scan?.busy ? `↻ TRYING ${label.toUpperCase()}’S OTHER MODELS…` : '↻ FIND A WORKING MODEL'}</button>` : ''}
      ${scan && !scan.busy ? `<p class="hint">${scan.found ? `✓ <b>${esc(scan.found)}</b> works, so ${label} will use it from now on.` : `No ${label} model worked: ${esc((scan.tried || []).map((t) => `${t.model} (${t.error || 'failed'})`).join('; ') || 'none to try')}`}</p>` : ''}
      ${models.length ? `<div class="row modelpick"><select class="field grow" data-modelsel="${k}">${models.map((m) => `<option value="${esc(m)}" ${m === sel ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select><button class="btn ghost" data-testmodel="${k}" ${test?.busy ? 'disabled' : ''}>${test?.busy ? '…' : 'TEST'}</button></div>` : ''}
      ${test && !test.busy ? `<p class="hint">${test.ok ? `✓ <b>${esc(test.model)}</b> made a recipe in ${(test.ms / 1000).toFixed(1)}s. <button class="pill" data-usemodel="${k}" data-model="${esc(test.model)}">USE THIS MODEL</button>` : `✗ ${esc(test.model || '')}: ${esc(test.error || 'failed')}`}</p>` : ''}
      ${picks[k] ? `<button class="pill" data-automodel="${k}">↺ back to automatic (${esc(picks[k])})</button>` : ''}
    </div>`;
  }).join('');
  const gm = c.geminiModels ? `<details class="small" style="margin-top:8px"><summary>All Gemini models your key can use (${c.geminiModels.available?.length || 0})</summary><p class="muted" style="margin-top:6px">${(c.geminiModels.available || []).map(esc).join(', ') || 'none returned. Check the key in Google AI Studio.'}</p></details>` : '';
  return `<div class="enginecheck">${rows}${gm}<p class="hint">Checked ${new Date(c.at).toLocaleTimeString()}. Checks and tests don’t use your daily AI recipes.</p></div>`;
}

// AI answer -> editable draft (the same review screen as imports).
function aiToDraft(rec, engine, model, parent) {
  const seen = new Set();
  const ingredients = rec.ingredients.map((i) => {
    let id = (i.id || 'i').replace(/[^\w-]/g, '') || 'i';
    while (seen.has(id)) id += '2';
    seen.add(id);
    const ing = { id, qty: i.qty, unit: i.unit || '', item: i.item, prep: i.prep || '' };
    if (i.qty2 != null) ing.qty2 = i.qty2;
    if (i.loose) ing.loose = i.loose;
    if (i.qty == null && !i.loose) { ing.missing = true; ing.note = 'The AI chef left this amount out'; }
    return ing;
  });
  const sid = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return {
    id: 'r' + Date.now().toString(36), title: rec.title, servings: rec.servings || 4, servingsLabel: rec.servingsLabel || 'servings',
    time: rec.time || {}, equipment: rec.equipment || [], lanes: rec.lanes?.length ? rec.lanes : [{ id: 'A', name: 'Main' }],
    ingredients,
    steps: rec.steps.map((s) => ({ id: sid(), lane: s.lane, text: s.text, merges: s.merges || [], timer: s.timer || null, wait: !!s.wait })),
    tips: rec.tips || [],
    source: { platform: 'ai', creator: `AI chef · ${{ claude: 'Claude', groq: 'Groq', gemini: 'Gemini', cerebras: 'Cerebras', openrouter: 'OpenRouter', grok: 'Grok' }[engine] || 'AI'}`, url: '', model },
    cooked: 0, created: Date.now(), image: null, ...(parent ? { parent } : {}),
  };
}

// Step 1: 3–5 dish ideas (title + short pitch). Cheap, and doesn't use the daily allowance.
async function aiIdeas(more = false) {
  const a = db.ai;
  const prompt = (session.aiPrompt || '').trim();
  if (!prompt) { session.aiError = 'Say what you’d like to make first.'; return rerender(); }
  session.ideasBusy = true; session.aiError = null;
  if (!more) session.aiSeen = [];
  session.aiSeen = [...(session.aiSeen || []), ...(more ? (session.aiIdeas || []).map((i) => i.title) : [])];
  rerender();
  try {
    const res = await callFunction('bitrecipe-ai', {
      task: 'ideas', prompt, servings: a.servings, time: a.time, diet: a.diet,
      equipment: METHODS.find(([k]) => k && k === a.method)?.[2], have: a.useFridge ? db.fridge?.have || [] : [], avoid: session.aiSeen, taste: tasteFor(db), plate: platesForNew(db),
    }, { timeoutMs: 60000 });
    if (res.recipe && !res.ideas) {
      // the 128bit server hasn't got the ideas step yet: it made the recipe straight away
      session.ideasBusy = false;
      return showAIDraft(res);
    }
    session.aiIdeas = res.ideas || [];
  } catch (e) { session.aiError = e.message; }
  session.ideasBusy = false; rerender();
  document.querySelector('.ideas')?.previousElementSibling?.scrollIntoView({ block: 'start' });
}

// An AI recipe -> the usual check-it screen.
function showAIDraft(res, parent, look) {
    const draft = aiToDraft(look?.recipe || res.recipe, res.engine, res.model, parent);
    session.draft = draft; session.editing = null; session.writing = false;
    draft.firstTry = look?.changes?.length ? { recipe: res.recipe, engine: res.engine, model: res.model } : undefined;
    session.flags = [
      { level: 'good', text: `✨ Made by the AI chef (${{ claude: 'Claude', groq: 'Groq', gemini: 'Gemini', cerebras: 'Cerebras', openrouter: 'OpenRouter', grok: 'Grok' }[res.engine] || 'AI'}). Check it over, change anything you like, then save.` },
      ...(look?.changes?.length ? [{ level: 'info', text: `👅 Second check by ${ENGINE_NAMES[look.engine] || 'another AI'}:`, list: look.changes }] : look?.recipe ? [{ level: 'info', text: `👅 ${ENGINE_NAMES[look.engine] || 'Another AI'} checked it and had nothing to fix.` }] : look?.failed ? [{ level: 'info', text: 'The second check didn’t answer this time, so this is the first version.' }] : []),
      ...(res.backupFor ? [{ level: 'warn', text: `${ENGINE_NAMES[res.backupFor] || res.backupFor} didn’t manage it (${res.firstError || 'no answer'}), so ${ENGINE_NAMES[res.engine] || res.engine} (${res.model}) made this one.` }] : []),
      ...(typeof res.remaining === 'number' ? [{ level: 'info', text: `${res.remaining} AI recipe${res.remaining === 1 ? '' : 's'} left today.` }] : []),
    ];
    db.stats.ai = (db.stats.ai || 0) + 1; save();
    session.aiBusy = false;
    track('ai');
    go('#/review');
}

async function runAI(extra = {}) {
  const a = db.ai;
  const prompt = (extra.prompt ?? session.aiPrompt ?? '').trim();
  if (!prompt) { session.aiError = 'Say what you’d like to make first.'; return rerender(); }
  session.aiBusy = true; session.aiError = null;
  if (!extra.base) rerender(); else toast('✨ The AI chef is reworking it…');
  try {
    const res = await callFunction('bitrecipe-ai', {
      prompt, engine: a.engine, model: a.models?.[a.engine] || undefined, models: a.models || {}, servings: extra.base ? undefined : a.servings, time: extra.base ? undefined : a.time,
      diet: a.diet, units: db.prefs.system === 'orig' ? null : db.prefs.system,
      equipment: extra.base ? undefined : METHODS.find(([k]) => k && k === a.method)?.[2],
      have: a.useFridge && !extra.base ? db.fridge?.have || [] : [], base: extra.base, taste: extra.base ? undefined : tasteFor(db), plate: extra.base ? undefined : platesForNew(db),
    });
    let look = null;
    if (!extra.base && a.second !== false && res.recipe) {
      const redraw = () => { if (location.hash === '#/ai') rerender(); };
      session.aiTasting = true; redraw();
      look = await Promise.race([
        secondLook(db, res.recipe, res.engine, { prompt, diet: a.diet, equipment: METHODS.find(([k]) => k && k === a.method)?.[2] }, allergyFlag),
        new Promise((ok) => { session.skipCheck = () => ok(null); }),
      ]);
      session.aiTasting = false;
    }
    showAIDraft(res, extra.parent, look);
  } catch (e) {
    session.aiBusy = false; session.aiError = e.message;
    refreshEngines(true);
    if (extra.base) toast(e.message); else rerender();
  }
}

// Re-read an import's original text with the AI (great for Gemini/ChatGPT answers).
async function aiFixImport() {
  const d = session.draft;
  if (!d?.importDebug?.input || session.aiFixBusy) return;
  if (!signedIn()) { toast('Sign in to your 128bit account to use the AI chef'); return go('#/settings'); }
  syncDraft();
  session.aiFixBusy = true; rerender();
  try {
    const res = await callFunction('bitrecipe-ai', { task: 'text', text: d.importDebug.input, engine: db.ai?.engine, model: db.ai?.models?.[db.ai?.engine] || undefined, models: db.ai?.models || {} });
    const fresh = aiToDraft(res.recipe, res.engine, res.model);
    // keep what the import already knew: link, creator, photo
    fresh.source = { ...d.source, model: res.model };
    for (const k of ['image', 'photo', 'photoV', 'importDebug']) if (d[k]) fresh[k] = d[k];
    fresh.id = d.id;
    session.draft = fresh;
    session.flags = [
      { level: 'good', text: '✨ Re-read by the AI chef. Check it against the original, then save.' },
      ...(typeof res.remaining === 'number' ? [{ level: 'info', text: `${res.remaining} AI recipe${res.remaining === 1 ? '' : 's'} left today.` }] : []),
    ];
    track('ai');
  } catch (e) { toast(e.message); }
  session.aiFixBusy = false; rerender();
}

// Photo of a recipe page -> Gemini reads it -> the usual check-it screen.
async function readPhoto() {
  if (!signedIn()) { toast('Sign in to your 128bit account to read photos'); return go('#/settings'); }
  const pages = session.photoPages || [];
  if (!pages.length || session.photoBusy) return;
  session.photoBusy = true; session.photoError = null; rerender();
  try {
    const res = await callFunction('bitrecipe-ai', { task: 'photo', images: pages.map(({ mime, data }) => ({ mime, data })), units: db.prefs.system === 'orig' ? null : db.prefs.system });
    const draft = aiToDraft(res.recipe, res.engine, res.model);
    draft.source = { platform: 'photo', creator: db.family?.name || '', url: '', model: res.model };
    draft.ingredients.forEach((i) => { if (i.missing) i.note = 'Couldn’t read this amount on the page'; });
    session.draft = draft; session.editing = null; session.writing = false;
    session.flags = [
      { level: 'good', text: '📸 Read from your photo. Check it against the page, fix anything it misread, then save.' },
      ...(res.backupFor ? [{ level: 'warn', text: `Gemini didn’t manage it, so ${ENGINE_NAMES[res.engine] || res.engine} (${res.model}) read this one.` }] : []),
      ...(typeof res.remaining === 'number' ? [{ level: 'info', text: `${res.remaining} AI recipe${res.remaining === 1 ? '' : 's'} left today.` }] : []),
    ];
    session.photoPages = []; session.photoBusy = false;
    db.stats.ai = (db.stats.ai || 0) + 1; track('ai');
    go('#/review');
  } catch (e) {
    session.photoBusy = false; session.photoError = e.message; rerender();
  }
}

function listView() {
  const g = db.grocery;
  const sections = buildList(listPool(), g.entries, g.manual, db.prefs.system, pantrySet());
  const shop = sections.filter((x) => x.aisle !== PANTRY_AISLE);
  const pantry = sections.find((x) => x.aisle === PANTRY_AISLE);
  const total = shop.reduce((a, x) => a + x.lines.length, 0);
  const done = shop.reduce((a, x) => a + x.lines.filter((l) => g.checked[l.key]).length, 0);
  const books = db.family?.books || [];
  const sharedBook = books.find((b) => b.id === g.shareBook);
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">GROCERY LIST</div>${total ? '<button class="icon-btn" id="shareList" aria-label="Share list">⇪</button>' : ''}</header>
  <main>
    ${g.entries.length ? `<div class="panel"><div class="h">COOKING</div><div class="chips">${g.entries.map((e) => {
      const r = listRecipe(e.rid);
      return r ? `<span class="chip lchip"><a href="#/r/${esc(r.id)}">${esc(r.title)}</a> · ${e.servings} ${esc(r.servingsLabel || 'servings')}${e.skip?.length ? ` · ${e.skip.length} you have` : ''} <button data-unlist="${esc(e.rid)}" aria-label="Remove">✕</button></span>` : '';
    }).join('')}</div></div>` : `<div class="panel">${mascotEmpty('sleepy', '<b>THE CART IS SNOOZING</b>Tap 🛒 on recipes you want to cook, or plan your week in 📅, and everything you still need lands here, merged and sorted by aisle.')}</div>`}
    ${sharedBook ? `<div class="flag good sharedbar">👪 Shared with <b>${esc(sharedBook.name)}</b>. Everyone sees what’s ticked.</div>` : ''}
    ${total ? `<div class="quest" style="margin-bottom:14px"><i style="width:${Math.round((done / total) * 100)}%"></i></div>` : ''}
    ${shop.map((sec) => `<div class="panel"><div class="h">${esc(sec.aisle.toUpperCase())}</div><ul class="checklist">${sec.lines.map((l) => `
      <li data-gcheck="${esc(l.key)}" class="${g.checked[l.key] ? 'on' : ''}"><span class="box">${g.checked[l.key] ? '✓' : ''}</span><span class="txt">
        ${l.amount ? `<b class="amt${l.missing ? ' missing' : ''}">${esc(l.amount)}</b> ` : ''}${esc(l.item)}${((a) => (a ? ` <b style="color:var(--accent)">⚠ ${esc(a)}</b>` : ''))(allergyFlag(l.item))}<span class="ingnote">${esc(l.from.join(' · '))}</span></span>
        ${l.manual ? `<button class="x pill" data-unmanual="${esc(l.manual)}">✕</button>` : `<button class="x pill" data-pantry="${esc(l.key)}" title="I always have this">🏠</button>`}</li>`).join('')}</ul></div>`).join('')}
    ${pantry ? `<details class="panel pantry"><summary><b>🏠 ${esc(PANTRY_AISLE)} · ${pantry.lines.length}</b> <span class="small muted">skipped, tap to see</span></summary><ul class="checklist">${pantry.lines.map((l) => `
      <li><span class="txt">${l.amount ? `<b class="amt">${esc(l.amount)}</b> ` : ''}${esc(l.item)}</span><button class="x pill" data-unpantry="${esc(l.key)}">+ NEED IT</button></li>`).join('')}</ul></details>` : ''}
    <p class="hint" style="margin:-4px 0 14px">🏠 marks things you always have, so they skip the list next time.</p>
    <div class="panel">
      <div class="h">+ ADD SOMETHING ELSE</div>
      <div class="row"><input class="field grow" id="manualItem" placeholder="Paper towels, coffee…"><button class="btn" id="addManual">ADD</button></div>
    </div>
    ${signedIn() && books.length ? `<div class="panel"><div class="h">👪 SHOP TOGETHER</div>${sharedBook
      ? `<p class="small muted" style="margin-bottom:10px">Changes sync with everyone in ${esc(sharedBook.name)} within a few seconds.</p><button class="btn ghost block" id="unshareList">STOP SHARING THIS LIST</button>`
      : `<p class="small muted" style="margin-bottom:10px">Share this list with your family cookbook. Anyone can add things and tick them off in the shop.</p>${books.map((b) => `<button class="btn alt block" data-sharelist="${esc(b.id)}" style="margin-top:6px">SHARE WITH ${esc(b.name.toUpperCase())}</button>`).join('')}`}</div>` : ''}
    ${total ? '<button class="btn alt block" data-go="#/dinners/prices" style="margin-bottom:14px">💲 COMPARE PRICES</button>' : ''}
    ${total ? `<div class="row"><button class="btn ghost grow" id="clearChecked">CLEAR TICKED</button><button class="btn ghost grow" id="clearList">CLEAR ALL</button></div>` : ''}
  </main>`;
}

function badgesView() {
  const L = levelOf(db.xp || 0);
  const got = db.badges || {};
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">BADGES</div></header>
  <main>
    ${levelBar()}
    <div class="badges">${BADGES.map((b) => `<div class="badge${got[b.id] ? ' got' : ''}">${badgeArt(b.id, 40)}<b>${esc(b.name)}</b><span>${esc(b.desc)}</span></div>`).join('')}</div>
    <p class="small muted" style="text-align:center;margin-top:16px">XP: cook a recipe +${XP.cook} · save a recipe +${XP.save} · write your own +${XP.write} · make your own version +${XP.version} · start a grocery list +${XP.grocery}<br>Level ${L.level}: ${esc(L.title)}</p>
  </main>`;
}

function themeView() {
  const cur = theme();
  const report = contrastReport(cur);
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">COLOURS</div></header>
  <main>
    <div class="panel"><div class="logo-big">${logoSvg({ size: 128 })}</div><p class="small muted" style="text-align:center">The logo and every screen follow your colours.</p></div>
    <div class="panel">
      <div class="h">PRESETS</div>
      <div class="presets">${Object.entries(PRESETS).map(([k, p]) => `
        <button class="preset${!db.theme.custom && db.theme.preset === k ? ' on' : ''}" data-preset="${k}" style="background:${p.bg};color:${p.ink};border-color:${p.edge}">
          <div class="sws">${['accent', 'accent2', 'lane1', 'lane2', 'lane3'].map((t) => `<i style="background:${p[t]}"></i>`).join('')}</div><span>${esc(p.name)}</span>
        </button>`).join('')}</div>
    </div>
    <div class="panel">
      <div class="h">MAKE YOUR OWN${db.theme.custom ? ' · CUSTOM ON' : ''}</div>
      <div class="colors">${TOKENS.map(([k, label]) => `<label><input type="color" data-color="${k}" value="${cur[k]}">${esc(label)}</label>`).join('')}</div>
      <div style="margin-top:14px">${report.map((c) => `<div class="cr"><span>${c.label}</span><b class="${c.ok ? 'ok' : 'no'}">${c.ratio.toFixed(1)}:1 ${c.ok ? '✓' : '✗ hard to read'}</b></div>`).join('')}</div>
      <div class="row" style="margin-top:12px">
        ${report.some((c) => !c.ok) ? '<button class="btn alt grow" id="fixc">FIX READABILITY</button>' : ''}
        ${db.theme.custom ? '<button class="btn ghost grow" id="resetc">BACK TO PRESET</button>' : ''}
      </div>
    </div>
  </main>`;
}


// ---------- ratings, notes, swaps, nutrition ----------
const starsHtml = (n, attr) => `<span class="stars">${[1, 2, 3, 4, 5].map((k) => `<button data-${attr}="${k}" class="${k <= (n || 0) ? 'on' : ''}" aria-label="${k} star${k > 1 ? 's' : ''}">★</button>`).join('')}</span>`;
function rateRecipe(r, n) {
  if (r._shared) return;
  const first = !r.rating;
  r.rating = r.rating === n ? 0 : n;
  save();
  if (first && r.rating) { award(XP.rate, 'rated'); track('rate'); }
}
function addNote(r, text) {
  r.notes = [{ at: Date.now(), text: text.slice(0, 500) }, ...(r.notes || [])].slice(0, 20);
  save();
  award(XP.note, 'note'); track('note');
  toast('📝 Note saved for next time');
}

// Tap ⇄ on an ingredient: the AI suggests swaps; "Use this" changes your recipe
// (the original is kept, so ↺ puts it back).
async function openSwap(r, ingId, after) {
  const ing = r.ingredients.find((i) => i.id === ingId);
  if (!ing) return;
  if (!signedIn()) { toast('Sign in to your 128bit account to use AI swaps'); return; }
  const box = document.createElement('div');
  box.className = 'sheet';
  const label = `${amountText(ing, 1, 'orig') ?? ''} ${ing.item}`.trim();
  const fill = (inner) => { box.innerHTML = `<div class="sheetbox"><div class="row" style="justify-content:space-between"><div class="h" style="margin:0">⇄ SWAP ${esc(ing.item.toUpperCase())}</div><button class="icon-btn" data-close aria-label="Close">✕</button></div>${inner}</div>`; };
  fill(`<div class="loading">${chef(40)}<div class="loadbar"><i></i></div><span class="px small">FINDING SWAPS</span></div>`);
  document.body.append(box);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (e.target === box || b?.dataset.close != null) return box.remove();
    if (b?.dataset.use != null) {
      const w = swaps[+b.dataset.use];
      ing.was ||= { qty: ing.qty, qty2: ing.qty2, unit: ing.unit, item: ing.item, prep: ing.prep };
      Object.assign(ing, { qty: w.qty, unit: w.unit, item: w.item, prep: w.prep || '', swapNote: w.note });
      delete ing.qty2; delete ing.missing; delete ing.raw;
      save(); toast(`⇄ Using ${w.item}`); box.remove(); after?.();
    }
  });
  let swaps = [];
  try {
    const res = await callFunction('bitrecipe-ai', { task: 'swap', recipe: { title: r.title, ingredients: r.ingredients.map((i) => `${amountText(i, 1, 'orig') ?? ''} ${i.item}`.trim()) }, ingredient: label, diet: db.ai?.diet || '' }, { timeoutMs: 60000 });
    swaps = res.swaps || [];
    track('swap');
    fill(swaps.length ? `<p class="small muted" style="margin:8px 0">Instead of <b>${esc(label)}</b>:</p>${swaps.map((w, k) => `<div class="swapopt"><b>${esc(`${amountText(w, 1, 'orig') ?? ''} ${w.item}`.trim())}</b>${w.prep ? `<span class="muted">, ${esc(w.prep)}</span>` : ''}<p class="small muted">${esc(w.note)}</p>${r._shared ? '' : `<button class="btn alt" data-use="${k}">USE THIS</button>`}</div>`).join('')}<p class="hint">AI suggestion: check it suits your diet and allergies.</p>` : '<p class="small" style="margin-top:10px">No good swap found for that one.</p>');
  } catch (e) { fill(`<div class="flag bad" style="margin-top:10px">${esc(e.message)}</div>`); }
}

const sigOf = (r) => { let h = 0x811c9dc5; const str = JSON.stringify([r.servings, r.ingredients.map((i) => [i.qty, i.unit, i.item])]); for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
async function estimateNutrition(r) {
  if (!signedIn()) { toast('Sign in to your 128bit account to estimate nutrition'); return go('#/settings'); }
  session.nutriBusy = r.id; rerender();
  try {
    const res = await callFunction('bitrecipe-ai', { task: 'nutrition', recipe: { title: r.title, servings: r.servings, ingredients: r.ingredients.map((i) => `${amountText(i, 1, 'orig') ?? 'some'} ${i.item}${i.prep ? ', ' + i.prep : ''}`) } }, { timeoutMs: 60000 });
    const n = { ...res.nutrition, sig: sigOf(r), at: Date.now() };
    if (r._shared) (session.nutri ||= {})[r.id] = n; else { r.nutrition = n; save(); }
  } catch (e) { toast(e.message); }
  session.nutriBusy = null; rerender();
}
function nutritionPanel(r) {
  const n = r.nutrition || session.nutri?.[r.id];
  const busy = session.nutriBusy === r.id;
  if (!n) return `<button class="btn ghost block" id="nutri" style="margin-bottom:14px" ${busy ? 'disabled' : ''}>${busy ? '🥗 ESTIMATING…' : '🥗 ESTIMATE NUTRITION'}</button>`;
  const stale = n.sig !== sigOf(r);
  const cell = (v, u, l) => `<div class="stat"><b>${v}${u}</b><span>${l}</span></div>`;
  return `<div class="panel">
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><div class="h" style="margin:0">🥗 PER SERVING</div><button class="pill" id="nutri" ${busy ? 'disabled' : ''}>${busy ? '…' : stale ? '↻ recipe changed, update' : '↻'}</button></div>
    <div class="stats nutri">${cell(n.calories, '', 'kcal')}${cell(n.protein, 'g', 'protein')}${cell(n.carbs, 'g', 'carbs')}${cell(n.fat, 'g', 'fat')}</div>
    <p class="small muted">Fibre ${n.fiber} g · sugar ${n.sugar} g · salt (sodium) ${n.sodium} mg</p>
    <p class="hint">AI estimate for 1 of ${r.servings} ${esc(r.servingsLabel || 'servings')}${n.note ? `. ${esc(n.note)}` : ''}. Not medical advice.</p>
  </div>`;
}


// ---------- meal planner ----------
// db.plan.days: { 'YYYY-MM-DD': [recipeId, …] }. Old days are tidied away.
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dayInfo(d) {
  const key = today(d);
  return { key, date: d, label: key === today() ? 'Today' : `${DAY[d.getDay()]} ${d.getDate()}`, long: `${DAY[d.getDay()].toUpperCase()} ${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' }).toUpperCase()}` };
}
function nextDays(n, from = new Date()) {
  return Array.from({ length: n }, (_, k) => { const d = new Date(from); d.setDate(d.getDate() + k); return dayInfo(d); });
}
function weekDays(offset = 0) {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7); // Monday
  return nextDays(7, d);
}
function planDays() {
  db.plan ||= { days: {} };
  const cutoff = today(new Date(Date.now() - 21 * 86400000));
  for (const k of Object.keys(db.plan.days)) if (k < cutoff || !db.plan.days[k].length) delete db.plan.days[k];
  return db.plan.days;
}
function togglePlan(key, rid) {
  const days = planDays();
  const list = (days[key] ||= []);
  const i = list.indexOf(rid);
  if (i >= 0) { list.splice(i, 1); toast('Taken off the plan'); }
  else { list.push(rid); toast(`📅 Planned for ${dayInfo(new Date(key + 'T12:00')).label}`); track('plan'); }
  save();
}
function planView() {
  const days = planDays();
  const week = weekDays(session.planWeek || 0);
  const mine = [...db.recipes].sort((a, b) => a.title.localeCompare(b.title));
  const count = week.reduce((a, w) => a + (days[w.key] || []).length, 0);
  return `
  <header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">MEAL PLAN</div></header>
  <main>
    <div class="row weeknav"><button class="btn ghost" data-week="-1">◀</button><b class="grow px small" style="text-align:center">${session.planWeek ? `${week[0].long} – ${week[6].long}` : 'THIS WEEK'}</b><button class="btn ghost" data-week="1">▶</button></div>
    <button class="btn alt block" data-go="#/dinners" style="margin-bottom:14px">💲 BUDGET DINNERS AND BEST PRICES</button>
    <div class="panel">
      <div class="h">✨ PLAN MY WEEK</div>
      <input class="field" id="planAsk" placeholder="e.g. quick dinners, no fish, something veggie on Monday" value="${esc(session.planAsk || '')}">
      <label class="row small" style="gap:8px;margin-top:10px"><input type="checkbox" id="planReplace" ${session.planReplace ? 'checked' : ''}> Replace meals already planned</label>
      <button class="btn ai block" id="planAI" style="margin-top:10px" ${session.planBusy ? 'disabled' : ''}>${session.planBusy ? 'PLANNING…' : '✨ FILL THE WEEK FROM MY RECIPES'}</button>
    </div>
    ${week.map((w) => `<div class="panel planday${w.key === today() ? ' now' : ''}">
      <div class="row" style="justify-content:space-between"><b class="px small">${esc(w.long)}${w.key === today() ? ' · TODAY' : ''}</b></div>
      ${(days[w.key] || []).map((rid) => { const r = byId(rid); return r ? `<div class="planrow"><a href="#/r/${esc(r.id)}">${r.photo ? photoTag(r, 'mini') : ''}<span>${esc(r.title)}</span></a>${session.planWhy?.[w.key + rid] ? `<span class="small muted">${esc(session.planWhy[w.key + rid])}</span>` : ''}<button class="x" data-unplan="${w.key}:${esc(rid)}" aria-label="Remove">✕</button></div>` : ''; }).join('')}
      <select class="field addsel" data-plansel="${w.key}"><option value="">+ add a recipe…</option>${mine.map((r) => `<option value="${esc(r.id)}">${esc(r.title)}</option>`).join('')}</select>
    </div>`).join('')}
    ${count ? `<div class="row"><button class="btn alt grow" id="planList">🛒 ADD THE WEEK TO MY LIST</button><button class="btn ghost" id="planClear">CLEAR</button></div>` : ''}
  </main>`;
}
async function aiPlan() {
  if (!signedIn()) { toast('Sign in to your 128bit account to use the AI planner'); return go('#/settings'); }
  const week = weekDays(session.planWeek || 0);
  const days = planDays();
  const todo = session.planReplace ? week : week.filter((w) => !(days[w.key] || []).length);
  if (!todo.length) return toast('Every day is planned. Tick “Replace meals already planned” to redo it.');
  if (!db.recipes.length) return toast('Save a few recipes first');
  session.planBusy = true; rerender();
  try {
    const res = await callFunction('bitrecipe-ai', {
      task: 'plan', prompt: session.planAsk || '', days: todo.map((w) => w.long),
      recipes: db.recipes.slice(0, 150).map((r) => ({ id: r.id, title: r.title, minutes: r.time?.total || null, tags: [...(r.tags || []), ...(r.fav ? ['favourite'] : []), ...(r.rating ? [`${r.rating} stars`] : [])], main: r.ingredients.slice(0, 6).map((i) => i.item).join(', ') })),
    }, { timeoutMs: 60000 });
    session.planWhy ||= {};
    const got = (res.plan || []).filter((p) => todo[p.day] && byId(p.recipeId));
    if (session.planReplace) for (const p of got) days[todo[p.day].key] = [];
    for (const p of got) { const k = todo[p.day].key; (days[k] ||= []).push(p.recipeId); session.planWhy[k + p.recipeId] = p.why; }
    const n = got.length;
    save(); if (n) track('plan', n);
    toast(n ? `📅 Planned ${n} meal${n > 1 ? 's' : ''}` : 'The AI couldn’t make a plan. Try different wishes.');
  } catch (e) { toast(e.message); }
  session.planBusy = false; rerender();
}

// ---------- cook mode ----------
let voice = null;
const stepSpeech = (r, s) => plainStep(s.text, r, ctxFor(r)) + (s.timer ? `. Say "start timer" for ${s.timer.min} minutes.` : '');
function getVoice() {
  voice ||= createVoice(BitNative, {
    onState: () => document.querySelectorAll('#voiceBtn').forEach((b) => b.classList.toggle('on', voice.on)),
    onCommand: (cmd) => {
      const c = session.cook; const r = byId(c?.id);
      if (!c || !r) return;
      const s = r.steps[c.i];
      const tap = (id) => document.getElementById(id)?.click();
      if (cmd === 'next' || (cmd === 'finish' && c.i === r.steps.length - 1)) tap('next');
      else if (cmd === 'back') tap('prev');
      else if (cmd === 'repeat' && s) voice.say(stepSpeech(r, s));
      else if (cmd === 'timer' && s?.timer) { startTimer(r, s.id); voice.say(`${s.timer.label} timer started, ${s.timer.min} minutes.`); }
      else if (cmd === 'stop') { timers.filter((t) => t.end <= Date.now()).forEach(stopTimer); voice.hush(); }
      else if (cmd === 'ingredients' && s) {
        const used = [...s.text.matchAll(/\{([\w-]+)(?:\*([\d.]+))?\}/g)].map((m) => plainStep(m[0], r, ctxFor(r)));
        voice.say(used.length ? 'You need ' + used.join(', ') : 'This step uses nothing new.');
      }
      toast(`🎙 “${cmd}”`);
    },
  });
  return voice;
}
async function toggleVoice() {
  const v = getVoice();
  try {
    if (v.on) { await v.stop(); toast('Hands-free off'); return; }
    await v.start();
    toast('🎙 Listening: say NEXT, BACK, REPEAT, TIMER, STOP');
    const c = session.cook; const r = byId(c?.id);
    if (db.prefs.readAloud !== false && r?.steps[c.i]) { c.spoken = c.i; v.say(stepSpeech(r, r.steps[c.i])); }
  } catch (e) { toast(e.message || 'Microphone not available'); }
}

function openCook(r) {
  session.cook = { id: r.id, i: 0, finished: false };
  keepAwake(true);
  renderCook();
}
function closeCook() {
  session.cook = null;
  if (voice?.on) voice.stop();
  voice?.hush();
  keepAwake(false);
  document.querySelector('.cook')?.remove();
}
function renderCook() {
  const c = session.cook;
  const r = byId(c?.id);
  document.querySelector('.cook')?.remove();
  if (!r) return;
  const ctx = ctxFor(r);
  const el = document.createElement('div');
  el.className = 'cook';
  if (c.finished) {
    el.innerHTML = `<div class="stage win">${logoSvg({ size: 80 })}<div class="xp">QUEST<br>COMPLETE<br>+<span id="xpn">0</span> XP</div><p class="muted">${esc(r.title)} · cooked ${r.cooked}×${c.streak ? ` · 🔥 ${c.streak}-day streak` : ''}</p>
        ${r._shared ? '' : `<div class="rate"><span class="small muted">How was it?</span>${starsHtml(r.rating, 'rate')}</div>
        <textarea class="field" id="cookNote" placeholder="Note for next time (e.g. less salt, 5 more minutes in the oven)">${esc(c.note || '')}</textarea>`}${plateDoneHtml(r)}${pantryFinishHtml(db, r, ctx.factor, c.pantryUsed)}${cookLeftoverPanel(r, ctx.servings, P)}</div>
      <button class="btn block" id="cookClose">${r._shared ? 'BACK TO RECIPE' : 'SAVE & BACK TO RECIPE'}</button>`;
    if (!c.celebrated) { c.celebrated = true; confetti(); }
    // count the XP up like an arcade score
    let n = 0;
    const up = setInterval(() => { n += 5; const el = document.getElementById('xpn'); if (!el || n > 50) return clearInterval(up); el.textContent = n; }, 60);
  } else {
    const s = r.steps[c.i];
    const k = laneIndex(r).indexOf(s.lane) + 1;
    const pct = Math.round((c.i / r.steps.length) * 100);
    const running = timers.filter((t) => t.recipe === r.id && t.end > Date.now()).map((t) => t.label);
    el.innerHTML = `
      <div class="bar"><button class="icon-btn" id="cookClose" aria-label="Close">✕</button><div class="quest"><i style="width:${pct}%"></i></div><span class="px" style="font-size:15px">${c.i + 1}/${r.steps.length}</span>
        <button class="icon-btn${voice?.on ? ' on' : ''}" id="voiceBtn" aria-label="Hands-free voice control">🎙</button><button class="icon-btn${db.prefs.readAloud !== false ? ' on' : ''}" id="readBtn" aria-label="Read steps aloud">🔊</button></div>
      ${renderCookRail(r, c.i, ctx.done)}

      <div class="stage lane-${k}${s.wait ? ' wait' : ''} ${c.dir || ''}">
        <div class="where"><span class="tag lane-${k}">${esc(s.lane)} · ${esc(laneName(r, s.lane))}</span>${s.wait ? `<span class="pill off">${flame(12)} hands-off</span>` : ''}
          ${(s.merges || []).map((m) => `<span class="pill">⤵ ${esc(laneName(r, m))} joins</span>`).join('')}</div>
        ${c.i === 0 && r.notes?.length ? `<div class="flag info">📝 Last time: ${esc(r.notes[0].text)}</div>` : ''}
        ${plateNowHtml(r, c.i)}
        <div class="bigtext">${renderText(s.text, r, ctx)}</div>
        ${(() => { const ids = [...new Set([...s.text.matchAll(/\{([\w-]+)/g)].map((m) => m[1]))]; const ings = ids.map((id) => r.ingredients.find((i) => i.id === id)).filter(Boolean); return ings.length ? `<div class="swaprow"><span class="small muted">Missing something?</span>${ings.map((i) => `<button class="pill" data-swap="${esc(i.id)}">⇄ ${esc(i.item)}</button>`).join('')}</div>` : ''; })()}
        ${s.timer ? `<button class="btn alt" data-timer="${esc(s.id)}">⏱ START ${esc(s.timer.label.toUpperCase())} · ${minutesText(s.timer.min)}</button>` : ''}
        ${running.length ? `<p class="small muted">Still going: ${running.map(esc).join(', ')}</p>` : ''}
      </div>
      ${voice?.on ? '<div class="listening"><i></i><i></i><i></i> Listening · say <b>NEXT</b>, <b>BACK</b>, <b>REPEAT</b>, <b>TIMER</b>, <b>STOP</b></div>' : ''}
      <div class="nav"><button class="btn ghost" id="prev" ${c.i === 0 ? 'disabled' : ''}>◀ BACK</button><button class="btn good" id="next">${c.i === r.steps.length - 1 ? '★ FINISH' : 'DONE ▶'}</button></div>`;
  }
  document.body.append(el);
  if (voice?.on && db.prefs.readAloud !== false && !c.finished && c.spoken !== c.i) { c.spoken = c.i; voice.say([...plateNow(r, c.i).map((y) => `${y.who}: ${y.text}`), stepSpeech(r, r.steps[c.i])].join('. ')); }
  if (c.finished && voice?.on) voice.say('Quest complete! Plus fifty X P.');
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'cookClose') {
      const note = document.getElementById('cookNote')?.value.trim();
      if (note && !r._shared) addNote(r, note);
      return closeCook(), render();
    }
    if (t.dataset.lo) { c.note = document.getElementById('cookNote')?.value || c.note; cookLeftoverClick(t, r, ctx.servings, P); return renderCook(); }
    if (t.dataset.pl) { c.note = document.getElementById('cookNote')?.value || c.note; return plateClick(t, r, renderCook); }
    if (t.dataset.rate) { c.note = document.getElementById('cookNote')?.value || ''; rateRecipe(r, +t.dataset.rate); return renderCook(); }
    if (t.dataset.swap) return openSwap(r, t.dataset.swap, renderCook);
    if (t.id === 'pantryUse') { c.note = document.getElementById('cookNote')?.value || ''; c.pantryUsed = pantryUseUp(pctx, r, ctx.factor); return renderCook(); }
    if (t.id === 'voiceBtn') return toggleVoice().then(renderCook);
    if (t.id === 'readBtn') { db.prefs.readAloud = db.prefs.readAloud === false; save(); if (db.prefs.readAloud) getVoice().say(stepSpeech(r, r.steps[c.i])); else voice?.hush(); return renderCook(); }
    if (t.id === 'prev') { c.i = Math.max(0, c.i - 1); c.dir = 'back'; sfx.play('whoosh'); return renderCook(); }
    if (t.dataset.timer) return startTimer(r, t.dataset.timer);
    if (t.id === 'next') {
      ctx.done.add(r.steps[c.i].id);
      if (c.i < r.steps.length - 1) { c.i++; c.dir = 'fwd'; sfx.play('tick'); return renderCook(); }
      sfx.play('quest');
      r.cooked = (r.cooked || 0) + 1;
      if (r.lanes.length >= 3) db.stats.threeTrack = (db.stats.threeTrack || 0) + 1;
      setTimeout(() => award(XP.cook, 'cooked'), 1400);
      const grew = cookedToday(db);
      c.streak = streakNow(db);
      setTimeout(() => {
        track('cook');
        if (r.cooked === 1) track('firstcook');
        if ((r.time?.total || r.time?.active || 99) <= 30) track('quickcook');
        if (r.lanes.length >= 2) track('bigcook');
        if (STREAK_BONUS[grew]) { celebrate(`${grew}-DAY STREAK!`, `🔥 +${STREAK_BONUS[grew]} XP`, true); award(STREAK_BONUS[grew], 'streak'); }
      }, 1800);
      emit('recipe.cooked', { recipeId: r.id, title: r.title, xp: 50, cookedCount: r.cooked });
      save();
      c.finished = true;
      beep(3);
      renderCook();
    }
  });
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  const cols = ['var(--accent)', 'var(--accent2)', 'var(--lane1)', 'var(--lane3)', 'var(--good)'];
  for (let i = 0; i < 40; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + '%';
    p.style.background = cols[i % cols.length];
    p.style.animationDelay = Math.random() * 0.6 + 's';
    box.append(p);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 2600);
}

// ---------- named timers ----------
// In the Android app each timer is also a real alarm (BitNative.scheduleTimer):
// it rings with the alarm sound even when Recipix is closed, the screen is
// off, or Do Not Disturb is on. The chips here are the in-app view of them.
const timers = (db.timers || []).filter((t) => !t.dismissed && t.end > Date.now() - 10 * 60000);
const saveTimers = () => { db.timers = timers.filter((t) => !t.dismissed); save(); };

async function ensureAlerts() {
  if (!BitNative) return true;
  try {
    let st = await BitNative.alertStatus();
    if (!st.notifications) {
      toast('Allow notifications so timers can ring when the app is closed');
      st = await BitNative.requestNotifications();
    }
    if (st.notifications && !db.prefs.dndAsked && !st.dnd) {
      db.prefs.dndAsked = true; save();
      setTimeout(() => toast('Tip: Settings ⚙ › Timer alerts lets timers ring through Do Not Disturb'), 2800);
    }
    return st.notifications;
  } catch { return false; }
}

async function startTimer(r, stepId) {
  const s = r.steps.find((x) => x.id === stepId);
  if (!s?.timer) return;
  if (timers.some((t) => t.step === stepId && t.end > Date.now() && !t.dismissed)) return sfx.play('error'), toast('That timer is already running');
  const t = { id: Math.random().toString(36).slice(2), nid: Math.floor(Math.random() * 2e9), recipe: r.id, title: r.title, step: stepId, label: s.timer.label, start: Date.now(), end: Date.now() + s.timer.min * 60000, rang: false };
  timers.push(t);
  sfx.play('timerStart');
  db.stats.timers = (db.stats.timers || 0) + 1;
  badgeCheck();
  if (r.id !== 'test') track('timer');
  saveTimers();
  toast(`⏱ ${s.timer.label} · ${minutesText(s.timer.min)} started`);
  tick();
  if (BitNative && (await ensureAlerts())) {
    BitNative.scheduleTimer({ id: t.nid, at: t.end, label: t.label, recipe: r.title }).then((res) => {
      if (res && !res.exact) toast('Timer set, but may ring up to a minute late — see Settings ⚙ › Timer alerts');
    }).catch(() => toast('Could not set the alarm; keep Recipix open'));
  }
}
function stopTimer(t) {
  t.dismissed = true;
  BitNative?.cancelTimer({ id: t.nid }).catch(() => {});
  saveTimers();
  tick();
}
let audio;
function beep(n = 4) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < n; i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = i % 2 ? 660 : 880;
      g.gain.value = 0.08;
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + i * 0.18); o.stop(audio.currentTime + i * 0.18 + 0.12);
    }
    navigator.vibrate?.([200, 100, 200]);
  } catch { /* no audio */ }
}
let tickHandle;
function tick() {
  clearTimeout(tickHandle);
  const box = document.getElementById('timers');
  const now = Date.now();
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i].dismissed) timers.splice(i, 1);
  box.innerHTML = timers.map((t) => {
    const left = Math.max(0, t.end - now);
    // the native alarm rings in the Android app; the browser preview beeps instead
    if (!left && !t.rang) {
      t.rang = true; saveTimers();
      if (!BitNative) {
        beep();
        // desktop / browser: a system notification too, in case the window is behind others
        try { if (window.Notification && Notification.permission !== 'denied') new Notification(`⏱ ${t.label} is done!`, { body: t.title || 'Recipix', requireInteraction: true }); } catch { /* not allowed */ }
      }
    }
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    const pct = t.start ? Math.min(100, ((now - t.start) / (t.end - t.start)) * 100) : 0;
    return `<div class="tchip${left ? '' : ' ring'}"><span class="pot${left ? ' boil' : ''}"></span>${esc(t.label.toUpperCase())} ${left ? `${m}:${String(s).padStart(2, '0')}` : 'DONE!'}<button data-stop="${t.id}" aria-label="Stop">✕</button><i class="tprog" style="width:${pct}%"></i></div>`;
  }).join('');
  if (timers.length) tickHandle = setTimeout(tick, 500);
}
document.getElementById('timers').addEventListener('click', (e) => {
  const id = e.target.closest('[data-stop]')?.dataset.stop;
  const t = timers.find((x) => x.id === id);
  if (t) stopTimer(t);
});
if (timers.length) tick();
// Timers cancelled from their notification while Recipix was closed.
async function syncNativeTimers() {
  if (!BitNative) return;
  try {
    const { ids } = await BitNative.takeCancelledTimers();
    const gone = String(ids || '').split(',').filter(Boolean).map(Number);
    let n = 0;
    for (const t of timers) if (gone.includes(t.nid) && !t.dismissed) { t.dismissed = true; n++; }
    if (n) { saveTimers(); tick(); }
  } catch { /* older app build */ }
}
syncNativeTimers();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNativeTimers(); });

// ---------- import flow ----------
async function runImport(input) {
  const text = input.trim();
  if (!text) return toast('Paste a link or some recipe text first');
  const box = document.getElementById('importing');
  if (box) box.innerHTML = `<div class="loading"><div class="runway">${chef(40)}</div><div class="loadbar"><i></i></div><span class="px small">READING</span></div>`;
  try {
    const { recipe, flags } = await importAnything(text);
    const caught = recipe.importDebug?.input;
    recipe.importDebug = { ...(recipe.importDebug || {}), input: (caught && caught !== text ? `${text}\n\n--- caption read from the link ---\n${caught}` : text).slice(0, 6000) };
    session.draft = recipe;
    session.flags = flags;
    session.pendingInput = '';
    session.editing = null; session.writing = false;
    go('#/review');
  } catch (err) {
    if (box) box.innerHTML = `<div class="flag bad" style="margin-top:12px">${esc(err.message || 'Could not read that.')}</div>`;
  }
}

// Android share sheet -> Recipix
if (BitNative) {
  const takeShare = async () => {
    try {
      const { text } = await BitNative.takeShared();
      if (text) { closeCook(); session.pendingInput = text; go('#/add'); setTimeout(() => runImport(text), 50); }
    } catch { /* nothing shared */ }
  };
  BitNative.addListener('shared', takeShare);
  takeShare();
  // Long-press the app icon: Grocery list / Make with AI / Meal plan / Last recipe
  const takeRoute = async () => {
    try {
      const { route } = await BitNative.takeRoute();
      if (!route) return;
      closeCook();
      const to = { list: '#/list', ai: '#/ai', plan: '#/plan', photo: '#/add', last: db.prefs.lastRecipe && byId(db.prefs.lastRecipe) ? '#/r/' + db.prefs.lastRecipe : '#/' }[route];
      if (to) go(to);
    } catch { /* older app build */ }
  };
  BitNative.addListener('route', takeRoute);
  takeRoute();
}

// ---------- router + events ----------
const P = { db, session, save, rerender, toast, go, byId, runAI, addToList, planDays, signedIn, track }; // helpers for prep.js
const colCtx = { db, save: () => save(), go, rerender: () => rerender(), toast, byId, BitNative };
function render() {
  const [route, arg] = location.hash.replace(/^#\/?/, '').split('/');
  let html = '';
  if (route === 'add') html = addView();
  else if (route === 'review') html = reviewView();
  else if (route === 'theme') html = themeView();
  else if (route === 'list') html = listView();
  else if (route === 'fridge') html = fridgeView();
  else if (route === 'pantry') html = pantryView(pctx);
  else if (route === 'plan') html = planView();
  else if (route === 'dinners') html = dinnersView(arg);
  else if (route === 'prep') html = prepView(P);
  else if (route === 'ai') { html = aiView(); refreshEngines(); }
  else if (route === 'f' && findFamilyRecipe(db, arg)) html = recipeView(findFamilyRecipe(db, arg));
  else if (route === 'plates') html = platesView();
  else if (route === 'badges') html = badgesView();
  else if (route === 'more') html = moreView();
  else if (route === 'collections' || route === 'c') html = collectionsView(route, arg, colCtx);
  else if (route === 'together') html = togetherView();
  else if (route === 'connect') html = connectView();
  else if (route === 'settings') { html = settingsView(); if (!session.alerts) refreshAlerts(); }
  else if (route === 'r' && byId(arg)) { html = recipeView(byId(arg)); if (db.prefs.lastRecipe !== arg) { db.prefs.lastRecipe = arg; store(); } }
  else if (route === 'edit' && byId(arg)) {
    if (session.editing !== arg) {
      session.draft = structuredClone(byId(arg));
      session.flags = [{ level: 'info', text: 'Editing — your changes replace this recipe when you save.' }];
      session.editing = arg;
    }
    html = reviewView();
  } else html = libraryView();
  $app.innerHTML = html + tabBar(location.hash, db.grocery.entries.length + db.grocery.manual.length);
  if (route !== 'review' && route !== 'edit') window.scrollTo(0, 0);
}
let lastRoute = '';
let enterT;
window.addEventListener('hashchange', () => {
  const route = location.hash.split('/')[1] || '';
  if (!['review', 'edit'].includes(route)) { session.editing = null; session.writing = false; }
  const keepScroll = route === lastRoute;
  lastRoute = route;
  const y = window.scrollY;
  render();
  if (keepScroll) window.scrollTo(0, y);
  else { sfx.play('whoosh'); document.body.classList.add('enter'); clearTimeout(enterT); enterT = setTimeout(() => document.body.classList.remove('enter'), 900); }
});

function rerender() { const y = window.scrollY; document.body.classList.remove("enter"); render(); window.scrollTo(0, y); }

$app.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    session.search = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const s = document.getElementById('search');
    s.focus(); s.setSelectionRange(pos, pos);
  }
  if (e.target.id === 'fq') {
    session.fq = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const el = document.getElementById('fq'); el.focus(); el.setSelectionRange(pos, pos);
  }
  if (e.target.dataset.color) {
    db.theme.custom = { ...theme(), [e.target.dataset.color]: e.target.value };
    paint(db.theme.custom);
    save();
  }
});
$app.addEventListener('change', (e) => {
  if (e.target.dataset.plf) return plateChange(e.target);
  if (['aiTaste', 'aiSecond', 'aiAbout'].includes(e.target.id)) {
    const k = { aiTaste: 'taste', aiSecond: 'second', aiAbout: 'about' }[e.target.id];
    db.ai[k] = k === 'about' ? e.target.value.trim() : e.target.checked; db.ai.tasteAt = Date.now();
    return save();
  }
  if (e.target.dataset.color) rerender();
  if (e.target.id === 'staples') { db.fridge.staples = e.target.checked; save(); rerender(); }
  if (e.target.dataset.plansel && e.target.value) { session.planAsk = document.getElementById('planAsk')?.value ?? session.planAsk; togglePlan(e.target.dataset.plansel, e.target.value); rerender(); }
});

$app.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-open], [data-have], [data-step], [data-gcheck], a');
  if (!t) return;
  const d = t.dataset;
  const [route, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const r = route === 'r' ? byId(arg) : route === 'f' ? findFamilyRecipe(db, arg) : null;
  if (['collections', 'c', 'r'].includes(route) && await collectionsClick(t, d, colCtx)) return;
  if (d.tg) return togetherClick(t, r);
  if (d.cn) return connectClick(t);
  if (d.dn) return dinnersClick(t);
  if (d.pl) return plateClick(t, r);

  if (route === 'pantry' && await pantryClick(t, d, pctx)) return;
  if ('back' in d) return history.length > 1 ? history.back() : go('#/');
  if (d.go) return go(d.go);
  if (d.open) return go(d.open.startsWith('f:') ? '#/f/' + d.open.slice(2) : '#/r/' + d.open);
  if (d.filter) { session.filter = d.filter; return rerender(); }
  if (prepClick(t, P)) return;
  if (t.id === 'writeNew') return startWriting();
  if (t.id === 'firstTry' && session.draft?.firstTry) {
    const f = session.draft.firstTry, old = session.draft;
    session.draft = { ...aiToDraft(f.recipe, f.engine, f.model), photo: old.photo, image: old.image, tags: old.tags };
    session.flags = [{ level: 'info', text: 'This is the first version, before the second check.' }];
    return rerender();
  }
  if (route === 'ai') {
    db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false };
    const keepForm = () => {
      session.aiPrompt = document.getElementById('aiPrompt')?.value ?? session.aiPrompt;
      db.ai.servings = Math.max(1, parseInt(document.getElementById('aiServ')?.value, 10) || db.ai.servings);
      db.ai.time = document.getElementById('aiTime')?.value ?? db.ai.time;
      db.ai.diet = (document.getElementById('aiDiet')?.value ?? db.ai.diet).trim();
      db.ai.useFridge = !!document.getElementById('aiFridge')?.checked;
      db.ai.about = (document.getElementById('aiAbout')?.value ?? db.ai.about ?? '').trim();
    };
    if (d.idea) { keepForm(); session.aiPrompt = d.idea; return rerender(); }
    if (d.engine) { keepForm(); db.ai.engine = d.engine; save(); return rerender(); }
    if (d.method != null) { keepForm(); db.ai.method = d.method; save(); return rerender(); }
    if (t.id === 'aiSkipCheck') return session.skipCheck?.();
    if (t.id === 'aiGo') { keepForm(); save(); session.aiPicked = null; return runAI(); }
    if (t.id === 'aiIdeasGo' || t.id === 'aiMoreIdeas') { keepForm(); save(); return aiIdeas(t.id === 'aiMoreIdeas'); }
    if (t.id === 'aiIdeasClear') { session.aiIdeas = null; session.aiSeen = []; return rerender(); }
    if (d.pickidea != null) {
      const i = session.aiIdeas?.[+d.pickidea];
      if (!i) return;
      session.aiPicked = i.title;
      return runAI({ prompt: `${i.title}: ${i.desc}${session.aiPrompt && !session.aiPrompt.includes(i.title) ? ` (I asked for: ${session.aiPrompt})` : ''}` });
    }
    if (t.id === 'aiRecheck') { toast('Checking the 128bit server…'); return refreshEngines(true); }
    db.ai.models ||= {};
    const label = (k) => ({ claude: 'Claude', gemini: 'Gemini', groq: 'Groq', cerebras: 'Cerebras', openrouter: 'OpenRouter', grok: 'Grok' })[k];
    if (d.scan) {
      const k = d.scan; keepForm();
      (session.aiScan ||= {})[k] = { busy: true }; rerender();
      try {
        const r = await callFunction('bitrecipe-ai', { check: true, engine: k, scan: true }, { timeoutMs: 130000 });
        session.aiScan[k] = { found: r.found, tried: r.tried };
        if (r.found) {
          db.ai.models[k] = r.found; db.ai.engine = k; save();
          const ok = r.tried.find((t) => t.ok);
          if (session.aiCheck?.[k]) Object.assign(session.aiCheck[k], { ok: true, model: r.found, ms: ok?.ms || 0, error: null });
          toast(`✓ ${label(k)} works with ${r.found}`);
        } else toast(`No ${label(k)} model worked`);
      } catch (err) { session.aiScan[k] = null; toast(err.message); }
      return rerender();
    }
    if (d.testmodel) {
      const k = d.testmodel; keepForm();
      const model = document.querySelector(`[data-modelsel="${k}"]`)?.value;
      (session.aiSel ||= {})[k] = model;
      (session.aiTest ||= {})[k] = { busy: true }; rerender();
      try {
        const r = await callFunction('bitrecipe-ai', { check: true, engine: k, model }, { timeoutMs: 90000 });
        session.aiTest[k] = r.result;
      } catch (err) { session.aiTest[k] = { ok: false, model, error: err.message }; }
      return rerender();
    }
    if (d.usemodel) {
      db.ai.models[d.usemodel] = d.model; db.ai.engine = d.usemodel; save();
      if (session.aiCheck?.[d.usemodel]) Object.assign(session.aiCheck[d.usemodel], { ok: true, model: d.model, ms: session.aiTest?.[d.usemodel]?.ms || 0, error: null });
      session.aiTest[d.usemodel] = null;
      toast(`${label(d.usemodel)} will use ${d.model}`); return rerender();
    }
    if (d.automodel) { delete db.ai.models[d.automodel]; save(); toast(`${label(d.automodel)} back to automatic`); return rerender(); }
    if (t.id === 'aiCheck') {
      keepForm(); session.aiChecking = true; rerender();
      try {
        const r = await callFunction('bitrecipe-ai', { check: true, models: db.ai.models || {} }, { timeoutMs: 100000 });
        session.aiScan = {}; session.aiTest = {};
        session.aiCheck = { ...r.check, at: Date.now() };
        session.aiEngines = Object.fromEntries(Object.entries(r.check).filter(([, v]) => v && typeof v.set === 'boolean').map(([k, v]) => [k, v.set]));
        const good = Object.values(r.check).filter((v) => v?.ok).length;
        toast(good ? `${good} engine${good > 1 ? 's' : ''} working` : 'No engine worked. See the details below');
      } catch (err) { toast(err.message); }
      session.aiChecking = false; return rerender();
    }
  }

  // meal plan
  if (route === 'plan') {
    session.planAsk = document.getElementById('planAsk')?.value ?? session.planAsk;
    session.planReplace = !!document.getElementById('planReplace')?.checked;
    if (d.week) { session.planWeek = (session.planWeek || 0) + +d.week; return rerender(); }
    if (d.unplan) { const [k, rid] = d.unplan.split(':'); togglePlan(k, rid); return rerender(); }
    if (t.id === 'planAI') return aiPlan();
    if (t.id === 'planClear') { if (!confirm('Clear this week’s plan?')) return; const days = planDays(); weekDays(session.planWeek || 0).forEach((w) => delete days[w.key]); save(); return rerender(); }
    if (t.id === 'planList') {
      const days = planDays(); const counts = new Map();
      for (const w of weekDays(session.planWeek || 0)) for (const rid of days[w.key] || []) counts.set(rid, (counts.get(rid) || 0) + 1);
      let n = 0;
      for (const [rid, k] of counts) { const rr = db.recipes.find((x) => x.id === rid); if (rr) { addToList(rr, [], rr.servings * k, true); n++; } }
      touchList(); toast(`🛒 Added ${n} recipe${n === 1 ? '' : 's'} to your list`); return go('#/list');
    }
  }

  // what can I make
  if (route === 'fridge') {
    db.fridge ||= { have: [], staples: true };
    if (d.haveK) { const h = new Set(db.fridge.have); h.has(d.haveK) ? h.delete(d.haveK) : h.add(d.haveK); db.fridge.have = [...h]; save(); return rerender(); }
    if (t.id === 'fridgeClear') { db.fridge.have = []; save(); return rerender(); }
    if (d.cartmissing) {
      const rr = byId(d.cartmissing); const h = new Set([...db.fridge.have, ...pantryHave(db, rr.ingredients.map((i) => keyOf(i.item)))]);
      addToList(rr, rr.ingredients.filter((i) => h.has(keyOf(i.item)) || (db.fridge.staples && STAPLES.includes(keyOf(i.item)))).map((i) => i.id));
      save(); return rerender();
    }
  }

  // add screen
  if (d.unpage != null) { session.photoPages.splice(+d.unpage, 1); return rerender(); }
  if (t.id === 'readPhoto') return readPhoto();
  if (t.id === 'go') return runImport(document.getElementById('src').value);
  if (t.id === 'trysample') { document.getElementById('src').value = SAMPLE_CAPTION; return; }
  if (t.id === 'paste') {
    return navigator.clipboard?.readText?.().then((txt) => { document.getElementById('src').value = txt; }).catch(() => toast('Long-press the box and choose Paste'));
  }

  // review screen
  const dr = session.draft;
  if (dr && (route === 'review' || route === 'edit')) {
    if (d.lane) { syncDraft(); const [sid, lid] = d.lane.split(':'); const s = dr.steps.find((x) => x.id === sid); s.lane = lid; s.merges = (s.merges || []).filter((m) => m !== lid); return rerender(); }
    if (d.join) { syncDraft(); const [sid, lid] = d.join.split(':'); const s = dr.steps.find((x) => x.id === sid); s.merges = s.merges?.includes(lid) ? s.merges.filter((m) => m !== lid) : [...(s.merges || []), lid]; return rerender(); }
    if (d.delstep != null) { syncDraft(); dr.steps.splice(+d.delstep, 1); return rerender(); }
    if (d.deling != null) { syncDraft(); dr.ingredients.splice(+d.deling, 1); return rerender(); }
    if (t.id === 'addIng') { syncDraft(); dr.ingredients.push({ id: 'i' + Date.now().toString(36), qty: null, unit: '', item: '', raw: '', edited: true }); return rerender(); }
    if (t.id === 'addStep') { syncDraft(); dr.steps.push({ id: 's' + Date.now().toString(36), lane: dr.steps.at(-1)?.lane || dr.lanes[0].id, text: '', merges: [] }); return rerender(); }
    if (t.id === 'addLane') { syncDraft(); const id = ['A', 'B', 'C'].find((l) => !dr.lanes.some((x) => x.id === l)); dr.lanes.push({ id, name: `Track ${id}` }); return rerender(); }
    if (t.id === 'aiFix') return aiFixImport();
    if (t.id === 'report') { syncDraft(); return shareOut(importReport(finalize(structuredClone(dr), true)), 'Recipix import report'); }
    if (t.id === 'photoOut') { syncDraft(); delete dr.photo; delete dr.photoV; dr.image = null; return rerender(); }
    if (t.id === 'saveDraft') {
      syncDraft();
      if (!dr.title || dr.title === 'Untitled recipe') { if (session.writing) { toast('Give your recipe a name first'); document.querySelector('[data-f=title]')?.focus(); return; } }
      const shareAfter = !!document.getElementById('alsoFamily')?.checked;
      const rec = finalize(structuredClone(dr));
      rec.ingredients.forEach((i) => { delete i.edited; });
      delete rec.needsReview; delete rec.reviewFlags; delete rec.firstTry;
      const idx = db.recipes.findIndex((x) => x.id === rec.id);
      if (idx >= 0) db.recipes[idx] = rec; else { db.recipes.unshift(rec); emit('recipe.saved', { recipeId: rec.id, title: rec.title, platform: rec.source?.platform }); setTimeout(() => { award(XP.save, 'saved'); track('save'); }, 600); }
      ensurePhoto(rec);
      if (!session.editing) emit('recipe.scraped', { recipeId: rec.id, platform: rec.source?.platform });
      save();
      const wrote = session.writing;
      session.draft = null; session.editing = null; session.writing = false;
      if (wrote) { db.stats.written = (db.stats.written || 0) + 1; setTimeout(() => award(XP.write, 'wrote'), 900); }
      if (shareAfter && db.family?.books?.[0]) shareToBook(db, db.family.books[0].id, rec).then(() => { save(); toast(`👪 Also shared to ${db.family.books[0].name}`); }).catch((e) => toast(e.message));
      else toast('Saved to your cookbook');
      return location.replace('#/r/' + rec.id);
    }
  }

  // recipe screen
  if (r) {
    if (d.serv) {
      const cur = session.servings[r.id] || r.servings;
      session.servings[r.id] = d.serv === 'reset' ? r.servings : Math.max(1, cur + +d.serv);
      return rerender();
    }
    if (d.sys) { db.prefs.system = d.sys; save(); return rerender(); }
    if (d.view) { db.prefs.view = d.view; save(); return rerender(); }
    if (d.timer) return startTimer(r, d.timer);
    if (d.have) { const h = (session.have[r.id] ||= new Set()); h.has(d.have) ? h.delete(d.have) : h.add(d.have); sfx.play(h.has(d.have) ? 'tick' : 'untick'); return rerender(); }
    if (d.step && !e.target.closest('a')) { const s = ctxFor(r).done; s.has(d.step) ? s.delete(d.step) : s.add(d.step); sfx.play(s.has(d.step) ? 'tick' : 'untick'); return rerender(); }
    if (t.id === 'cook') return openCook(r);
    if (d.rstar) { rateRecipe(r, +d.rstar); return rerender(); }
    if (d.swap) return openSwap(r, d.swap, rerender);
    if (d.unswap) { const i = r.ingredients.find((x) => x.id === d.unswap); if (i?.was) { Object.assign(i, i.was); delete i.was; delete i.swapNote; if (i.qty2 == null) delete i.qty2; save(); toast('↺ Back to the original'); } return rerender(); }
    if (t.id === 'addNote') { const v = document.getElementById('noteIn')?.value.trim(); if (!v) return toast('Type a note first'); addNote(r, v); return rerender(); }
    if (d.delnote != null) { r.notes.splice(+d.delnote, 1); save(); return rerender(); }
    if (t.id === 'nutri') return estimateNutrition(r);
    if (t.id === 'planIt') { session.planPick = session.planPick === r.id ? null : r.id; return rerender(); }
    if (d.planday) { togglePlan(d.planday, r.id); return rerender(); }
    if (t.id === 'shareCard') return shareCard(r);
    if (d.convert) {
      if (!signedIn()) { toast('Sign in to your 128bit account to use the AI chef'); return go('#/settings'); }
      db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false };
      const how = METHODS.find(([k]) => k === d.convert);
      const base = { title: r.title, servings: r.servings, ingredients: r.ingredients.map((i) => ({ id: i.id, qty: i.qty, qty2: i.qty2 ?? null, unit: i.unit, item: i.item, prep: i.prep || '', loose: i.loose || null })), lanes: r.lanes, steps: r.steps.map((s) => ({ lane: s.lane, text: s.text, merges: s.merges || [], timer: s.timer || null, wait: !!s.wait })), tips: r.tips || [] };
      return runAI({ prompt: `Convert this recipe to a ${how[0]} version (call it "${r.title} (${how[0]})"). Keep the same dish and flavours. ${how[2]}`, base, parent: r._shared ? undefined : r.id });
    }
    if (t.id === 'aiTweak') {
      if (!signedIn()) { toast('Sign in to your 128bit account to use the AI chef'); return go('#/settings'); }
      db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false };
      const ask = prompt('How should the AI chef change this recipe?\n(e.g. make it vegetarian, double the sauce, no oven, gluten-free)');
      if (!ask?.trim()) return;
      const base = { title: r.title, servings: r.servings, ingredients: r.ingredients.map((i) => ({ id: i.id, qty: i.qty, qty2: i.qty2 ?? null, unit: i.unit, item: i.item, prep: i.prep || '', loose: i.loose || null })), lanes: r.lanes, steps: r.steps.map((s) => ({ lane: s.lane, text: s.text, merges: s.merges || [], timer: s.timer || null, wait: !!s.wait })), tips: r.tips || [] };
      return runAI({ prompt: ask, base, parent: r._shared ? undefined : r.id });
    }
    if (t.id === 'fav') { r.fav = !r.fav; save(); if (r.fav) toast('★ Added to favourites'); return rerender(); }
    if (d.course) {
      // tapping the guessed category pins it; tapping your pick again goes back to guessing
      if (r.course === d.course) delete r.course; else r.course = d.course;
      save(); return rerender();
    }
    if (d.tag) { const tg = new Set(r.tags || []); tg.has(d.tag) ? tg.delete(d.tag) : tg.add(d.tag); r.tags = [...tg]; save(); return rerender(); }
    if (t.id === 'newTag') { const n = (prompt('New collection name (e.g. Holiday, Mum’s)') || '').trim().slice(0, 20); if (n) { r.tags = [...new Set([...(r.tags || []), n])]; save(); rerender(); } return; }
    if (t.id === 'toFamily') return shareFamily(r);
    if (t.id === 'saveShared') {
      const copy = structuredClone(r);
      for (const k of ['_shared', '_book', '_bookName', '_by', '_updated']) delete copy[k];
      copy.id = 'r' + Date.now().toString(36); copy.cooked = 0; copy.created = Date.now();
      copy.source = { ...(copy.source || {}), via: 'family' };
      db.recipes.unshift(copy); save(); award(XP.save, 'saved'); track('save');
      toast('Saved to your cookbook'); return location.replace('#/r/' + copy.id);
    }
    if (t.id === 'toList') { addToList(r, [...(session.have[r.id] || [])].filter((k) => !k.startsWith('prep-')), ctxFor(r).servings); save(); return rerender(); }
    if (t.id === 'report') return shareOut(importReport(r), 'Recipix import report');
    if (t.id === 'looksGood') { delete r.needsReview; delete r.reviewFlags; save(); toast('Saved for good'); return rerender(); }
    if (t.id === 'dup') {
      const copy = structuredClone(r);
      copy.id = 'r' + Date.now().toString(36);
      copy.title = `${r.title} (my version)`;
      copy.parent = r.id; copy.cooked = 0; delete copy.sample; delete copy.importDebug;
      setTimeout(() => award(XP.version, 'version'), 600);
      db.recipes.unshift(copy); save();
      toast('Copy made — edit away, the original stays as it was');
      return go('#/edit/' + copy.id);
    }
    if (t.id === 'del') {
      if (!confirm(`Delete “${r.title}”?`)) return;
      db.recipes = db.recipes.filter((x) => x.id !== r.id); save();
      return location.replace('#/');
    }
  }

  // anywhere
  if (d.update != null && session.update) return openExternal(session.update.url);
  if (d.cart) {
    e.stopPropagation();
    const rr = byId(d.cart);
    const g = db.grocery;
    if (g.entries.some((x) => x.rid === rr.id)) { g.entries = g.entries.filter((x) => x.rid !== rr.id); toast('Removed from the list'); touchList(); }
    else addToList(rr, []);
    return rerender();
  }
  if (t.tagName === 'A' && /^https?:/.test(t.getAttribute('href') || '') && BitNative) { e.preventDefault(); return openExternal(t.href); }

  // grocery list
  if (route === 'list') {
    const g = db.grocery;
    if (d.gcheck) { g.checked[d.gcheck] = !g.checked[d.gcheck]; sfx.play(g.checked[d.gcheck] ? 'tick' : 'untick'); touchList(); if (g.checked[d.gcheck]) pantryBought(pctx, d.gcheck); return rerender(); }
    if (d.unlist) { g.entries = g.entries.filter((x) => x.rid !== d.unlist); touchList(); return rerender(); }
    if (d.unmanual) { g.manual = g.manual.filter((x) => x.id !== d.unmanual); touchList(); return rerender(); }
    if (d.pantry) { db.prefs.pantry = [...pantrySet(), d.pantry]; save(); toast('🏠 Skipped from now on'); return rerender(); }
    if (d.unpantry) { db.prefs.pantry = [...pantrySet()].filter((k) => k !== d.unpantry); save(); return rerender(); }
    if (d.sharelist) { try { await shareListWith(d.sharelist); toast('👪 List shared'); } catch (err) { g.shareBook = null; toast(err.message); } return rerender(); }
    if (t.id === 'unshareList') { g.shareBook = null; save(); toast('This list is just yours again'); return rerender(); }
    if (t.id === 'addManual') {
      const v = document.getElementById('manualItem').value.trim();
      if (!v) return;
      g.manual.push({ id: Date.now().toString(36), text: v }); touchList(); return rerender();
    }
    if (t.id === 'clearChecked') {
      const lines = buildList(listPool(), g.entries, g.manual, db.prefs.system, pantrySet()).flatMap((x) => x.lines);
      g.manual = g.manual.filter((m) => !g.checked['m:' + m.id]);
      // a recipe whose lines are all ticked (or in the pantry) is done shopping: drop it
      g.entries = g.entries.filter((en) => {
        const rr = listRecipe(en.rid);
        return rr && lines.some((l) => !l.pantry && !g.checked[l.key] && l.from.includes(rr.title));
      });
      lines.filter((l) => g.checked[l.key]).forEach((l) => delete g.checked[l.key]);
      touchList(); return rerender();
    }
    if (t.id === 'clearList') { if (!confirm('Clear the whole list?')) return; db.grocery = { entries: [], manual: [], checked: {}, shareBook: g.shareBook }; touchList(); return rerender(); }
    if (t.id === 'shareList') return shareOut(listAsText(buildList(listPool(), g.entries, g.manual, db.prefs.system, pantrySet()), g.checked), 'Grocery list');
  }

  // settings screen
  if (d.perm && BitNative) {
    const go = d.perm === 'notifications' ? BitNative.requestNotifications() : d.perm === 'exact' ? BitNative.openExactAlarmSettings() : BitNative.openDndSettings();
    return go.then(refreshAlerts).catch(() => {});
  }
  if (t.id === 'testTimer') {
    const fake = { id: 'test', title: 'Test', steps: [{ id: 'test-step', timer: { min: 10 / 60, label: 'Test' } }] };
    return startTimer(fake, 'test-step');
  }
  if (t.id === 'addBoard') {
    const input = document.getElementById('boardUrl').value;
    const msg = document.getElementById('boardMsg');
    if (!input.trim()) return toast('Paste a board link first');
    msg.innerHTML = '<div class="loading"><div class="loadbar"><i></i></div></div>';
    return resolveBoard(input).then((b) => {
      db.pinterest ||= { boards: [] };
      if (db.pinterest.boards.some((x) => x.feed === b.feed)) throw new Error('Already following that board');
      db.pinterest.boards.push(b); save();
      toast(`Following “${b.name}”`);
      rerender();
      runPinterestSync(true);
    }).catch((err) => { msg.innerHTML = `<div class="flag bad" style="margin-top:10px">${esc(/fetch|network|Failed/i.test(err.message) && !BitNative ? 'The browser preview can’t read Pinterest. Use the Android app.' : err.message)}</div>`; });
  }
  if (d.unboard != null) { db.pinterest.boards.splice(+d.unboard, 1); save(); return rerender(); }
  if (t.id === 'syncNow') return runPinterestSync(true);
  if (t.id === 'checkUpd') return checkUpdate(true);
  if (['accIn', 'accUp', 'accForgot'].includes(t.id)) {
    const email = document.getElementById('accEmail').value, pass = document.getElementById('accPass').value;
    session.accEmail = email;
    const msg = document.getElementById('accMsg');
    const say = (text, level = 'info') => { msg.innerHTML = `<div class="flag ${level}" style="margin-top:10px">${esc(text)}</div>`; };
    t.disabled = true;
    const work = t.id === 'accIn' ? signIn(email, pass).then(() => 'in')
      : t.id === 'accUp' ? signUp(email, pass).then((r) => (r === 'confirm' ? 'confirm' : 'in'))
      : resetPassword(email).then(() => 'reset');
    return work.then((r) => {
      if (r === 'confirm') return say('Account made! Check your email for the 128bit confirmation link, then come back and sign in.', 'good');
      if (r === 'reset') return say('If that email has an account, a reset link is on its way.', 'good');
      resetSync(db); store();
      toast('Signed in · syncing');
      rerender();
      runSync(true);
    }).catch((err) => { t.disabled = false; say(err.message, 'bad'); });
  }
  if (t.id === 'syncAcc') return runSync(true);
  if (['mkBook', 'joinBook'].includes(t.id) || d.leave || d.sharecode) {
    db.family ||= { books: [], recipes: {}, cursors: {}, name: '' };
    db.family.name = (document.getElementById('famName')?.value || '').trim().slice(0, 40);
    const msg = document.getElementById('famMsg');
    const say = (text, level) => { if (msg) msg.innerHTML = `<div class="flag ${level}" style="margin-top:10px">${esc(text)}</div>`; };
    try {
      if (d.sharecode) return shareOut(`Join my Recipix family cookbook “${d.bookname}”: open Recipix › Settings › Family cookbook and enter code ${d.sharecode}`, 'Family cookbook invite');
      if (d.leave) { if (!confirm('Leave this cookbook? Your own recipes stay.')) return; await leaveBook(db, d.leave); save(); toast('Left the cookbook'); return rerender(); }
      t.disabled = true;
      if (t.id === 'mkBook') { const b = await createBook(db, document.getElementById('bookName').value); save(); toast(`Made “${b.name}” · code ${b.code}`); }
      else { const code = document.getElementById('bookCode').value; if (!code.trim()) { t.disabled = false; return say('Type the 6-letter code first.', 'warn'); } const b = await joinBook(db, code); save(); toast(`Joined “${b.name}”`); }
      return rerender();
    } catch (err) {
      t.disabled = false;
      return say(/does not exist|schema cache|bitrecipe_books|bitrecipe_create_book|bitrecipe_join_book|isn’t set up/i.test(err.message) ? 'The 128bit server isn’t set up for family cookbooks yet (run supabase/bitrecipe-family.sql).' : err.message, 'bad');
    }
  }
  if (d.feed) { db.prefs.shareFeed = d.feed === '1'; if (db.prefs.shareFeed) db.prefs.shareFeedFrom = Date.now(); save(); rerender(); if (db.prefs.shareFeed) runSync(); return; }
  if (t.id === 'signOut') {
    if (!confirm('Sign out? Your recipes stay on this phone.')) return;
    await signOut(); resetSync(db); store(); toast('Signed out'); return rerender();
  }
  if (t.id === 'wipeServer') {
    if (!confirm('Remove all your Recipix data from the 128bit server? This phone keeps its copy; other devices stop getting updates.')) return;
    try { const n = await api('rpc/bitrecipe_wipe', { method: 'POST', body: {} }); resetSync(db); store(); toast(`Removed ${n} items from the server`); } catch (err) { toast(err.message); }
    return rerender();
  }
  if (t.id === 'backup') return saveBackup();
  if (d.motion) { db.prefs.motion = d.motion === '1'; save(); setMotion(); return rerender(); }
  if (d.sound) { db.prefs.sound = d.sound === '1'; save(); sfx.setEnabled(db.prefs.sound); sfx.play('coin'); return rerender(); }

  // theme screen
  if (d.preset) { db.theme = { preset: d.preset, custom: null }; paint(theme()); save(); return rerender(); }
  if (t.id === 'fixc') { db.theme.custom = fixContrast(theme()); paint(db.theme.custom); save(); return rerender(); }
  if (t.id === 'resetc') { db.theme.custom = null; paint(theme()); save(); return rerender(); }
});

// Keyboard: when a box is focused, hide the bottom button bar (it would sit
// on top of the keyboard) and keep the box in view as the app shrinks.
const isTyping = () => document.activeElement?.matches?.('input:not([type=checkbox]):not([type=color]), textarea, select');
document.addEventListener('focusin', () => {
  if (!isTyping()) return;
  document.body.classList.add('typing');
  setTimeout(() => document.activeElement?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300);
});
document.addEventListener('focusout', () => setTimeout(() => { if (!isTyping()) document.body.classList.remove('typing'); }, 50));
window.addEventListener('resize', () => { if (isTyping()) document.activeElement.scrollIntoView({ block: 'center' }); });

document.addEventListener('keydown', (e) => {
  if (!session.cook) return;
  if (e.key === 'ArrowRight') document.getElementById('next')?.click();
  if (e.key === 'ArrowLeft') document.getElementById('prev')?.click();
  if (e.key === 'Escape') document.getElementById('cookClose')?.click();
});

function startWriting() {
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  session.draft = {
    id: 'r' + id(), title: '', servings: 4, servingsLabel: 'servings', time: { active: null, total: null },
    source: { platform: 'mine', creator: db.family?.name || '', url: '' },
    equipment: [], lanes: [{ id: 'A', name: 'Main' }],
    ingredients: [0, 1, 2].map(() => ({ id: 'i' + id(), qty: null, unit: '', item: '', raw: '', edited: true })),
    steps: [0, 1].map(() => ({ id: 's' + id(), lane: 'A', text: '', merges: [] })),
    cooked: 0, created: Date.now(), image: null,
  };
  session.flags = [{ level: 'info', text: '✍ Your recipe, your way. Fill in what you know. You can always edit it later.' }];
  session.editing = null; session.writing = true;
  go('#/review');
}

async function shareCard(r) {
  toast('Drawing your recipe card…');
  try {
    const png = await recipeCard(r, ctxFor(r));
    const name = (r.title.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'recipe') + '.png';
    if (BitNative) { await BitNative.shareImage({ base64: png.split(',')[1], name, title: r.title, text: `${r.title} — made with Recipix` }); return; }
    const blob = await (await fetch(png)).blob();
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: r.title }); return; }
    const a = document.createElement('a'); a.href = png; a.download = name; a.click();
    toast('Card downloaded');
  } catch (e) { if (e?.name !== 'AbortError') toast('Couldn’t make the card'); }
}

async function shareFamily(r) {
  const books = db.family?.books || [];
  let book = books[0];
  if (books.length > 1) {
    const pick = prompt('Share to which cookbook?\n' + books.map((b, i) => `${i + 1}. ${b.name}`).join('\n'), '1');
    book = books[(parseInt(pick, 10) || 0) - 1];
    if (!book) return;
  }
  try { await shareToBook(db, book.id, r); save(); toast(`👪 Shared to ${book.name}`); } catch (e) { toast(e.message); }
}

function addToList(r, skip = [], servings, quiet = false) {
  const g = db.grocery;
  const first = !g.entries.length && !g.manual.length;
  const entry = { rid: r.id, servings: servings || r.servings, skip };
  const i = g.entries.findIndex((x) => x.rid === r.id);
  if (i >= 0) g.entries[i] = entry; else g.entries.push(entry);
  const n = r.ingredients.length - skip.length;
  if (!quiet) toast(`🛒 ${n} item${n === 1 ? '' : 's'} for ${r.title}${skip.length ? ` (skipped ${skip.length} you have)` : ''}`);
  if (first) { db.stats.lists = (db.stats.lists || 0) + 1; award(XP.grocery, 'grocery'); }
  track('list');
  bumpCart();
  touchList();
}

// ---------- grocery list: pantry + family sharing ----------
const pantrySet = () => new Set((db.prefs.pantry || DEFAULT_PANTRY).map(keyOf));
// recipes the list can use: yours, plus copies that came with a shared list
const listPool = () => { const snap = Object.values(db.grocery.snap || {}).filter((x) => !db.recipes.some((r) => r.id === x.id)); return [...db.recipes, ...snap]; };
const listRecipe = (rid) => db.recipes.find((r) => r.id === rid) || db.grocery.snap?.[rid] || null;
const pctx = { db, save, toast, rerender, go, touchList }; // what pantry.js may touch
let listPushT;
function touchList() {
  const g = db.grocery;
  g.modified = Date.now();
  save();
  if (!g.shareBook || !signedIn()) return;
  clearTimeout(listPushT);
  listPushT = setTimeout(() => pushSharedList().catch((e) => toast(e.message)), 1500);
}
async function pushSharedList() {
  const g = db.grocery;
  if (!g.shareBook) return;
  g.snap = Object.fromEntries(g.entries.map((e) => listRecipe(e.rid)).filter(Boolean).map((r) => [r.id, { id: r.id, title: r.title, servings: r.servings, servingsLabel: r.servingsLabel, ingredients: r.ingredients.map(({ id, qty, qty2, unit, item, prep, loose, missing }) => ({ id, qty, qty2, unit, item, prep, loose, missing })) }]));
  const { shareBook, ...data } = g;
  await pushList(db, shareBook, data);
  store();
}
// After a family pull: take the shared list if someone changed it after us.
function adoptSharedList() {
  const g = db.grocery;
  if (!g.shareBook) return false;
  const remote = sharedList(db, g.shareBook);
  if (!remote?.data || (remote.data.modified || 0) <= (g.modified || 0)) return false;
  db.grocery = { entries: [], manual: [], checked: {}, ...remote.data, shareBook: g.shareBook };
  store();
  return true;
}
async function shareListWith(bookId) {
  const g = db.grocery;
  const remote = sharedList(db, bookId)?.data;
  if (remote) { // merge what the family already has with this phone's list
    for (const e of remote.entries || []) if (!g.entries.some((x) => x.rid === e.rid)) g.entries.push(e);
    for (const m of remote.manual || []) if (!g.manual.some((x) => x.id === m.id)) g.manual.push(m);
    g.checked = { ...(remote.checked || {}), ...g.checked };
    g.snap = { ...(remote.snap || {}), ...(g.snap || {}) };
  }
  g.shareBook = bookId; g.modified = Date.now();
  await pushSharedList();
  save();
}
function bumpCart() {
  const b = document.querySelector('.cartbtn');
  b?.classList.remove('bump'); void b?.offsetWidth; b?.classList.add('bump');
}

async function saveBackup() {
  const data = JSON.stringify({ app: 'bitrecipe', version: VERSION, exported: new Date().toISOString(), db }, null, 1);
  const name = `bitrecipe-backup-${new Date().toISOString().slice(0, 10)}.json`;
  if (BitNative) {
    try { await BitNative.saveFile({ name, text: data, mime: 'application/json' }); toast('Backup saved'); } catch (e) { if (!/cancel/i.test(e?.message || '')) toast('Couldn’t save the backup'); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup downloaded');
}
$app.addEventListener('change', async (e) => {
  if (e.target.id === 'pagesIn' && e.target.files?.length) {
    session.photoPages ||= []; session.photoError = null;
    for (const f of [...e.target.files].slice(0, 4 - session.photoPages.length)) {
      try { session.photoPages.push(await imageForAI(f)); } catch { toast('Couldn’t read that picture'); }
    }
    return rerender();
  }
  if (e.target.id === 'photoIn' && e.target.files?.[0] && session.draft) {
    syncDraft();
    const url = URL.createObjectURL(e.target.files[0]);
    toast('Adding photo…');
    const data = await makePhoto(url);
    URL.revokeObjectURL(url);
    if (!data) return toast('Couldn’t read that picture');
    session.draft.photo = data; session.draft.photoV = PHOTO_VERSION; session.draft.image = null;
    return rerender();
  }
  if (e.target.id === 'alsoFamily') { session.alsoFamily = e.target.checked; return; }
  if (e.target.id !== 'restore' || !e.target.files?.[0]) return;
  try {
    const parsed = JSON.parse(await e.target.files[0].text());
    const b = parsed.db || parsed;
    if (!Array.isArray(b.recipes)) throw new Error('not a Recipix backup');
    let added = 0, updated = 0;
    for (const r of b.recipes) {
      const i = db.recipes.findIndex((x) => x.id === r.id);
      if (i < 0) { db.recipes.push(r); added++; } else if ((r.cooked || 0) >= (db.recipes[i].cooked || 0)) { db.recipes[i] = r; updated++; }
    }
    db.xp = Math.max(db.xp || 0, b.xp || 0);
    db.badges = { ...(b.badges || {}), ...(db.badges || {}) };
    db.stats = { ...(b.stats || {}), ...db.stats };
    if (b.grocery && !db.grocery.entries.length && !db.grocery.manual.length) db.grocery = b.grocery;
    if (b.pinterest?.boards?.length) { db.pinterest ||= { boards: [] }; for (const bd of b.pinterest.boards) if (!db.pinterest.boards.some((x) => x.feed === bd.feed)) db.pinterest.boards.push(bd); }
    if (b.theme && confirm('Use the colours from the backup too?')) { db.theme = b.theme; paint(theme()); }
    save();
    toast(`Restored: ${added} new, ${updated} updated`);
    rerender();
  } catch (err) { toast('That file isn’t a Recipix backup'); }
});

function setMotion() {
  const calm = db.prefs.motion === false || matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.toggle('calm', calm);
}
setMotion();
sfx.setEnabled(db.prefs.sound !== false);
// a gentle blip on buttons; specific sounds (tick, timer, whoosh...) replace it
document.addEventListener('click', (e) => { if (e.target.closest?.('.btn, .icon-btn, .seg-ctl button, .tchip, .pill[data-swap], [data-rstar], [data-rate]')) sfx.play('tap'); }, true);

// Check followed Pinterest boards on launch and when coming back to the app.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  refreshAlerts();
  runSync();
  const last = Math.min(...(db.pinterest?.boards || []).map((b) => b.last || 0));
  if (Date.now() - last > 15 * 60000) runPinterestSync();
});
setTimeout(() => runPinterestSync(), 1500);
// A shared family list: check for the family's changes while it's open.
setInterval(async () => {
  if (location.hash !== '#/list' || !db.grocery.shareBook || !signedIn() || document.hidden) return;
  try { await pullBooks(db); if (adoptSharedList() && !isTyping()) rerender(); store(); } catch { /* offline */ }
}, 15000);
setTimeout(() => runSync(), 800);
if (Date.now() - (db.prefs.updateChecked || 0) > 6 * 3600000) setTimeout(() => checkUpdate(), 2500);
// make pixel photos for any recipe that has an image but no photo yet
setTimeout(() => db.recipes.filter((r) => r.image && !r.photoFailed && (!r.photo || r.photoV !== PHOTO_VERSION)).slice(0, 8).forEach(ensurePhoto), 3000);

initTogether({ db, save, toast, go, rerender, esc, award, celebrate, renderText, laneName, ctxFor, startTimer });
initPlates({ db, save, rerender, toast, touchList });
initDinners({ db, save, rerender, toast, go, byId, aiToDraft, planDays, addToList, pantrySet, pantryHave, listPool, openExternal, sync: () => runSync(), track, touchList, platesForNew: () => platesForNew(db), tasteFor: () => tasteFor(db), secondLook: (...a) => secondLook(db, ...a) });
initConnect({ db, save, toast, rerender, esc, aiToDraft, touchList, shopFromAI });
render();

// ---------- computer extras: paste or drop a recipe anywhere ----------
// Ctrl+V a link or recipe text (when not typing in a box) imports it;
// dropping a link, text or photos of a recipe page does the same.
const looksLikeRecipeInput = (txt) => /^https?:\/\/\S+$/i.test(txt.trim()) || txt.trim().split('\n').length >= 4;
document.addEventListener('paste', (e) => {
  if (isTyping() || session.cook) return;
  const txt = e.clipboardData?.getData('text') || '';
  if (!txt.trim() || !looksLikeRecipeInput(txt)) return;
  e.preventDefault();
  session.pendingInput = txt; go('#/add'); setTimeout(() => runImport(txt), 60);
});
document.addEventListener('dragover', (e) => { if (session.cook) return; e.preventDefault(); document.body.classList.add('dropping'); });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', async (e) => {
  document.body.classList.remove('dropping');
  if (session.cook) return;
  e.preventDefault();
  const files = [...(e.dataTransfer?.files || [])].filter((f) => /^image\//.test(f.type));
  if (files.length) {
    session.photoPages ||= [];
    for (const f of files.slice(0, 4 - session.photoPages.length)) { try { session.photoPages.push(await imageForAI(f)); } catch { /* skip */ } }
    toast('📸 Added to "From a photo". Tap READ IT.');
    if (location.hash !== '#/add') go('#/add'); else rerender();
    return;
  }
  const txt = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text') || '';
  if (txt.trim()) { session.pendingInput = txt.trim(); go('#/add'); setTimeout(() => runImport(txt.trim()), 60); }
});
if (window.bitDesktop) document.documentElement.classList.add('desktop');
