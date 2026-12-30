// Connect an AI (#/connect): lets Grok, Muse, Claude... save recipes here.
// Server side: supabase/functions/bitrecipe-connect and supabase/bitrecipe-connect.sql.
// This file also collects what an AI left for us: dish ideas (Recipix's own AI
// chef writes them up) and grocery items.
import { api, callFunction, signedIn, FAMILY } from './account.js';
import { linkSteps } from './parse.js';

const BASE = `${FAMILY.url}/functions/v1/bitrecipe-connect`;
const AIS = ['Muse', 'Grok', 'Grok Bot', 'Claude', 'Other'];
const HOW = {
  Muse: ['Ask Muse in chat: “Add a custom connector to this MCP server, using a bearer token” and paste the address there.', 'Muse shows a <b>Secure credentials store</b> box. Paste the key under the address and save. The short codes other AIs use don’t work in that box.', 'For PC Express, connect Loblaw in Muse’s own connectors too.'],
  Grok: ['On <b>grok.com/connectors</b>, choose <b>New Connector › Custom</b> and paste the address. Leave any extra boxes as they are.', 'Grok opens a Recipix page. Type the code and tap <b>ALLOW</b>.'],
  'Grok Bot': ['Ask Grok Bot: “Add a custom MCP server named Recipix at” and paste the address, then approve.', 'Tap <b>Authorize</b>, type the code and tap <b>ALLOW</b>.'],
  Claude: ['In Claude, open <b>Settings › Connectors › Add custom connector</b> and paste the address.', 'Claude opens a Recipix page. Type the code and tap <b>ALLOW</b>.'],
  Other: ['Find custom connectors (also called MCP servers) in your AI’s settings and paste the address.', 'When a Recipix page opens, type the code and tap <b>ALLOW</b>.'],
};
const TRY = ['What can we make with what’s in my Recipix pantry?', 'Save those two recipes to Recipix.', 'Get my Recipix shopping list for those recipes and build a PC Express cart. Let me check it before you order.'];

let c; // { db, save, toast, rerender, esc, aiToDraft, track }
const ui = { cooking: null, ai: 'Muse', code: null, until: 0, key: null, keyFor: null, list: null, error: null, busy: false, poll: 0 };
export const initConnect = (ctx) => { c = ctx; };
const onScreen = () => location.hash.startsWith('#/connect');
const queue = () => (c.db.ideaQueue ||= []);
const redraw = () => { if (onScreen()) c.rerender(); };

export function connectView() {
  const { esc } = c;
  const top = '<header class="top"><button class="icon-btn" data-back aria-label="Back">◀</button><div class="title">CONNECT AN AI</div></header>';
  if (!signedIn()) return `${top}<main><div class="panel"><p>Sign in to your 128bit account first, so your AI knows which cookbook is yours.</p><button class="btn block" data-go="#/settings" style="margin-top:12px">SIGN IN</button></div></main>`;
  if (!ui.list && !ui.busy) refresh();
  const live = ui.code && Date.now() < ui.until;
  const ago = (t) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const q = queue();
  const keyed = ui.ai === 'Muse'; // Muse asks for a key instead of opening our sign-in page
  const codeBox = live ? `<div class="cn-code" aria-label="Your code">${esc(ui.code)}</div><p class="hint">Works once, for 10 minutes. Only type it on the page your own AI opens.</p>` : '<button class="btn block" data-cn="code">GET A CODE</button>';
  const secret = ui.key && ui.keyFor === ui.ai ? (keyed ? ui.key.split('/').pop() : ui.key) : null;
  const keyBox = (label, cls) => (secret ? `<div class="row"><input class="field grow" readonly aria-label="${keyed ? 'Your key' : 'Private address'}" value="${esc(secret)}"><button class="btn alt" data-cn="copy" data-v="${esc(secret)}">COPY</button></div><p class="hint">Copy it now: it’s only shown once.</p>` : `<button class="${cls} block" data-cn="key">${label}</button>`)
    + '<p class="hint">Treat it like a password: anyone who has it can use this connection.</p>';
  return `${top}<main class="cn">
    <div class="panel"><p>Talk over dinner with an AI like Muse or Grok, then say <b>“send that to Recipix”</b>. Recipes land here marked NEW.</p>
      <p class="small muted" style="margin-top:8px">A connected AI can add recipes, ideas, grocery items, prices, your cart and your orders, and see your recipes, pantry, grocery list and any shopping request you’ve made. It can’t change or delete recipes, or see your other 128bit apps.</p></div>
    ${q.length ? `<div class="panel"><div class="h">✨ IDEAS TO WRITE UP · ${q.length}</div>${q.map((i) => `<div class="setrow"><div class="grow"><b>${esc(i.title)}</b><span class="small muted">${i.error ? esc(i.error) : ui.cooking === i.id ? 'The AI chef is writing it…' : 'Waiting'}</span></div><button class="x pill" data-cn="drop" data-id="${esc(i.id)}">✕ remove</button></div>`).join('')}
      ${ui.cooking ? '' : '<button class="btn ghost block" data-cn="retry" style="margin-top:10px">✨ WRITE THEM NOW</button>'}</div>` : ''}
    <div class="panel"><div class="h">🔌 ADD ONE</div>
      <div class="chips">${AIS.map((a) => `<button class="chip ${ui.ai === a ? 'on' : ''}" data-cn="ai" data-v="${a}">${a}</button>`).join('')}</div>
      <label class="lbl" for="cnUrl">1. Recipix’s address</label>
      <div class="row"><input class="field grow" id="cnUrl" readonly value="${BASE}/mcp"><button class="btn alt" data-cn="copy" data-v="${BASE}/mcp">COPY</button></div>
      <p class="small" style="margin:8px 0">${HOW[ui.ai][0]}</p>
      <label class="lbl">2. Your ${keyed ? 'key' : 'code'}</label>
      ${keyed ? keyBox('MAKE A KEY', 'btn') : codeBox}
      <p class="small" style="margin:8px 0">${HOW[ui.ai][1]}</p>
      ${HOW[ui.ai][2] ? `<p class="small" style="margin:8px 0"><b>Groceries:</b> ${HOW[ui.ai][2]}</p>` : ''}
      <details style="margin-top:10px"><summary class="small muted">${keyed ? 'Muse opened a Recipix page asking for a code' : 'My AI has no sign-in page'}</summary>
        ${keyed ? `<div style="margin-top:8px">${codeBox}</div>` : `<p class="small" style="margin:8px 0">Make a private address and paste that instead.</p>${keyBox('MAKE A PRIVATE ADDRESS', 'btn ghost')}`}
      </details></div>
    <div class="panel"><div class="h">CONNECTED</div>
      ${ui.error ? `<div class="flag bad">${esc(ui.error)}</div>` : !ui.list ? '<p class="small muted">Checking…</p>' : ui.list.length ? ui.list.map((x) => `<div class="setrow"><div class="grow"><b>${esc(x.name)}</b><span class="small muted">${x.last_used ? `last used ${ago(x.last_used)}` : 'not used yet'}</span></div><button class="x pill" data-cn="off" data-id="${esc(x.id)}">✕ disconnect</button></div>`).join('') : '<p class="small muted">Nothing connected yet.</p>'}</div>
    <div class="panel"><div class="h">THINGS TO SAY</div>${TRY.map((t) => `<p class="cn-say">“${t}”</p>`).join('')}</div>
  </main>`;
}

async function refresh() {
  ui.busy = true;
  const before = ui.list?.length;
  try {
    ui.list = await api('bitrecipe_connections?select=id,name,created_at,last_used&order=created_at.desc'); ui.error = null;
    if (before != null && ui.list.length > before && ui.code) { c.toast(`${ui.list[0].name} is connected`); ui.code = null; }
  } catch (e) { ui.error = e.message; ui.list ||= []; }
  ui.busy = false;
  // Don't redraw a page someone is reading unless something changed.
  if (before !== ui.list.length || ui.error) redraw();
}
// While a code is showing, watch for the AI finishing its sign-in.
function watch() {
  clearInterval(ui.poll);
  ui.poll = setInterval(() => {
    if (!onScreen() || !ui.code || Date.now() > ui.until) { clearInterval(ui.poll); if (ui.code) { ui.code = null; redraw(); } return; }
    if (!document.hidden && !ui.busy) refresh();
  }, 4000);
}

export async function connectClick(t) {
  const { cn, v, id } = t.dataset;
  try {
    if (cn === 'ai') { ui.ai = v; return c.rerender(); }
    if (cn === 'copy') { try { await navigator.clipboard.writeText(v); c.toast('Copied'); } catch { const f = t.previousElementSibling; f.focus(); f.select(); c.toast('Long-press the address and choose Copy'); } return; }
    if (cn === 'retry') { for (const i of queue()) { i.tries = 0; delete i.error; } return cookIdeas(); }
    if (cn === 'drop') { c.db.ideaQueue = queue().filter((i) => i.id !== id); c.save(); return c.rerender(); }
    if (cn === 'off') {
      if (!confirm('Disconnect this AI? It stops working straight away. Recipes it added stay.')) return;
      await api(`bitrecipe_connections?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
      ui.list = ui.list.filter((x) => x.id !== id); c.toast('Disconnected'); return c.rerender();
    }
    t.disabled = true;
    const ai_name = ui.ai === 'Other' ? 'My AI' : ui.ai;
    if (cn === 'code') { ui.code = await api('rpc/bitrecipe_connect_pair', { method: 'POST', body: { ai_name } }); ui.until = Date.now() + 600e3; ui.list ||= []; watch(); return c.rerender(); }
    if (cn === 'key') { ui.key = `${BASE}/${(await api('rpc/bitrecipe_connect_new', { method: 'POST', body: { ai_name } })).key}`; ui.keyFor = ui.ai; await refresh(); return c.rerender(); }
  } catch (e) { t.disabled = false; c.toast(e.message); }
}

// After each sync: finish recipes an AI sent, then empty the inbox.
export async function collectFromAIs() {
  if (!c || !signedIn()) return;
  const { db } = c;
  let changed = false;
  for (const r of db.recipes) if (r.autoLink) { linkSteps(r.ingredients, r.steps); delete r.autoLink; changed = true; }
  // Deleting and reading in one go means two devices never take the same item.
  const got = await api('bitrecipe_inbox?id=not.is.null', { method: 'DELETE', headers: { Prefer: 'return=representation' } }).catch(() => []);
  const food = (got || []).filter((g) => g.kind === 'grocery' && g.data?.text);
  for (const g of food) db.grocery.manual.push({ id: 'm' + g.id.replace(/-/g, '').slice(0, 12), text: String(g.data.text).slice(0, 100) });
  for (const g of (got || []).filter((x) => x.kind === 'idea' && x.data?.title)) queue().push({ id: g.id, title: String(g.data.title), desc: String(g.data.desc || ''), servings: g.data.servings || null, via: g.via || 'Your AI', tries: 0 });
  const shop = (got || []).filter((g) => ['price', 'cart', 'order'].includes(g.kind));
  if (shop.length) c.shopFromAI(shop);
  if (food.length) c.touchList();
  if (got?.length || changed) c.save();
  if (food.length) { c.toast(`🛒 ${food[0].via || 'Your AI'} added ${food.length} item${food.length === 1 ? '' : 's'} to your list`); if (location.hash === '#/list') c.rerender(); }
  cookIdeas();
}

async function cookIdeas() {
  if (ui.cooking) return;
  const { db } = c;
  for (;;) {
    const i = queue().find((x) => (x.tries || 0) < 2 && !x.error);
    if (!i) break;
    ui.cooking = i.id; redraw();
    try {
      db.ai ||= { engine: 'gemini', diet: '', servings: 4, time: '', useFridge: false };
      const res = await callFunction('bitrecipe-ai', { prompt: `${i.title}. ${i.desc}`.slice(0, 590), engine: db.ai.engine, model: db.ai.models?.[db.ai.engine] || undefined, models: db.ai.models || {}, servings: i.servings || db.ai.servings, diet: db.ai.diet, units: db.prefs.system === 'orig' ? null : db.prefs.system, have: [] });
      const r = c.aiToDraft(res.recipe, res.engine, res.model);
      r.id += Math.random().toString(36).slice(2, 6); r.needsReview = true; r.source.via = 'connect'; r.source.askedBy = i.via;
      if (!queue().some((x) => x.id === i.id)) continue; // removed while it was being written
      db.recipes.unshift(r); db.ideaQueue = queue().filter((x) => x.id !== i.id);
      c.save(); c.toast(`✨ ${r.title} is ready`);
      if (location.hash === '' || location.hash === '#/') c.rerender();
    } catch (e) { i.tries = (i.tries || 0) + 1; if (i.tries >= 2) { i.error = e.message; c.toast(`Couldn’t write “${i.title}”. See More › Connect an AI.`); } c.save(); }
  }
  ui.cooking = null; redraw();
}
