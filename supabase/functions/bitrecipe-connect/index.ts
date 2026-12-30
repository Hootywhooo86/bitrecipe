// Recipix connector: an MCP server so other AIs (Grok, Muse, Claude...) can
// add recipes, look at the cookbook and pantry, and work out a shopping list.
//
// Two ways to connect, both started in the app (More > Connect an AI):
//   .../bitrecipe-connect/mcp        the AI opens an approval page (OAuth), the
//                                    person types a short code from the app
//   .../bitrecipe-connect/br_<key>   a private address, for AIs without sign-in
// Either way the AI ends up with a br_ key. The key only opens the
// bitrecipe_connect_* database functions in supabase/bitrecipe-connect.sql, so
// this function never holds a login or the service key.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

type Obj = Record<string, any>;
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
  "Cache-Control": "no-store",
};
const BASE = `${Deno.env.get("SUPABASE_URL")}/functions/v1/bitrecipe-connect`;
const APPROVE_PAGE = "https://hootywhooo86.github.io/bitrecipe/connect.html";
const send = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, "Content-Type": "application/json" } });
class Say extends Error {} // a message the AI may pass on to the person

const TROUBLE: Record<string, string> = {
  BR_KEY: "This Recipix address has been disconnected or is wrong. Make a new one in Recipix: More > Connect an AI.",
  BR_CODE: "That code isn't right, or it has run out. Get a new one in Recipix: More > Connect an AI.",
  BR_REQUEST: "The AI app sent an incomplete request. Start again from the AI app.",
  BR_LIMIT: "That's a lot for one day. Recipix will accept more tomorrow.",
  BR_FULL: "Recipix has a pile of things waiting. Open the app so it can catch up, then try again.",
};
async function rpc(name: string, args: Obj) {
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/bitrecipe_connect_${name}`, {
    method: "POST", headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" }, body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => null);
  if (res.ok) return body;
  const msg = String(body?.message ?? "");
  for (const [code, text] of Object.entries(TROUBLE)) if (msg.includes(code)) throw new Say(text);
  console.error("rpc", name, res.status, msg);
  throw new Say(/^(Send|That recipe)/.test(msg) ? msg : "Recipix had a problem. Try again in a minute.");
}

// ---------- amounts ----------
const UNITS = ["", "g", "kg", "oz", "lb", "ml", "l", "tsp", "tbsp", "cup", "fl oz", "clove", "can", "pinch", "dash", "slice", "stick", "sprig", "bunch", "head", "piece", "packet", "jar", "knob", "sheet", "fillet", "stalk", "leaf"];
const ALIAS: Record<string, string> = { gram: "g", kilogram: "kg", kilo: "kg", ounce: "oz", pound: "lb", millilitre: "ml", milliliter: "ml", litre: "l", liter: "l", teaspoon: "tsp", tablespoon: "tbsp", "fluid ounce": "fl oz", tin: "can", pack: "packet", package: "packet", leave: "leaf", whole: "", each: "", unit: "", count: "" };
function unitOf(u: unknown): string | null {
  const s = String(u ?? "").trim().toLowerCase().replace(/\.$/, "");
  for (const x of [s, s.replace(/s$/, ""), s.replace(/es$/, "")]) { if (UNITS.includes(x)) return x; if (x in ALIAS) return ALIAS[x]; }
  return null;
}
const MASS: Record<string, number> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const VOL: Record<string, number> = { ml: 1, l: 1000, tsp: 4.929, tbsp: 14.787, cup: 236.6, "fl oz": 29.57 };
const DENSITY: [string, number][] = [["powdered sugar", 120], ["icing sugar", 120], ["brown sugar", 213], ["chocolate chips", 170], ["cocoa", 85], ["flour", 120], ["sugar", 200], ["butter", 227], ["yogurt", 245], ["yoghurt", 245], ["honey", 340], ["oats", 90], ["rice", 185], ["parmesan", 90], ["cheese", 113]];
const STAPLES = ["salt", "pepper", "black pepper", "oil", "olive oil", "vegetable oil", "water", "sugar", "flour"]; // same as the app's DEFAULT_PANTRY
const SKIP = /\b(all-purpose|all purpose|plain|unsalted|salted|extra virgin|fresh|large|small|medium|chopped|minced|sliced|diced|grated|softened|melted|packed|room temperature|finely|roughly|to taste)\b/gi;
const keyOf = (s: string) => s.toLowerCase().replace(SKIP, "").replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim().replace(/(oes|ies|s)$/, (m) => (m === "ies" ? "y" : m === "oes" ? "o" : ""));
const nice = (n: number) => String(Math.round(n * 100) / 100);
function base(qty: number, unit: string, item: string): { qty: number; unit: string } {
  if (MASS[unit]) return { qty: qty * MASS[unit], unit: "g" };
  if (VOL[unit]) { const d = DENSITY.find(([n]) => item.toLowerCase().includes(n)); return d ? { qty: ((qty * VOL[unit]) / 236.6) * d[1], unit: "g" } : { qty: qty * VOL[unit], unit: "ml" }; }
  return { qty, unit };
}
function show(qty: number, unit: string): string {
  if (unit === "g") return qty >= 1000 ? `${nice(qty / 1000)} kg` : `${Math.ceil(qty)} g`;
  if (unit === "ml") return qty >= 1000 ? `${nice(qty / 1000)} L` : `${Math.ceil(qty)} ml`;
  return `${nice(Math.ceil(qty * 4) / 4)}${unit ? " " + unit : ""}`;
}
const PLAIN = /^(canned|tinned|whole|dried|ground|frozen|organic|ripe|crushed|peeled|boneless|skinless|boneless skinless|kosher|sea|fine|coarse|yellow|white|red)$/;
const same = (have: string, need: string) => !!have && !!need && (have === need || have.endsWith(" " + need) || (need.endsWith(" " + have) && PLAIN.test(need.slice(0, -have.length - 1))));

// ---------- recipes in, recipes out ----------
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const num = (v: unknown) => { const n = typeof v === "string" ? parseFloat(v) : v; return typeof n === "number" && isFinite(n) && n > 0 ? n : null; };
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const newId = (p: string) => p + crypto.randomUUID().replace(/-/g, "").slice(0, 16);

// What the AI sent -> the exact shape Recipix stores.
function toRecipe(x: Obj, via: string): Obj {
  const title = str(x?.title, 100);
  const ingredients = arr(x?.ingredients).slice(0, 60).map((i) => {
    const item = str(i?.item, 80); if (!item) return null;
    const qty = num(i.qty), u = unitOf(i.unit), loose = !!i.to_taste && qty == null;
    return { id: newId("i"), qty, unit: u ?? "", item: u === null && i.unit ? `${str(i.unit, 20)} ${item}` : item, prep: str(i.prep, 120), ...(loose ? { loose: "to taste" } : qty == null ? { missing: true, note: `${via} didn’t give an amount` } : {}) };
  }).filter(Boolean);
  const names = arr(x?.tracks).map((t) => str(t, 30)).filter(Boolean).slice(0, 3);
  const lanes = (names.length ? names : ["Main"]).map((name, k) => ({ id: "ABC"[k], name }));
  const lane = (n: unknown) => lanes.find((l) => l.name.toLowerCase() === str(n, 30).toLowerCase())?.id;
  const steps = arr(x?.steps).slice(0, 40).map((s) => {
    const o: Obj = typeof s === "string" ? { text: s } : s ?? {};
    const text = str(o.text, 700).replace(/[{}]/g, ""); if (!text) return null;
    const id = lane(o.track) ?? "A", min = num(o.timer_minutes);
    return { id: newId("s"), lane: id, text, merges: [...new Set(arr(o.joins).map(lane).filter((l) => l && l !== id))], timer: min ? { min: Math.min(1440, Math.max(1, Math.round(min))), label: str(o.timer_label, 30) || "Timer" } : null, wait: !!o.hands_off };
  }).filter(Boolean);
  if (!title || !ingredients.length || !steps.length) throw new Say(`"${title || "Untitled"}" needs a title, ingredients and steps. If you only have an idea for a dish, use request_recipes instead.`);
  return {
    id: newId("r"), title, servings: Math.min(50, Math.round(num(x.servings) ?? 4)), servingsLabel: str(x.servings_label, 20) || "servings",
    time: { active: Math.round(num(x.active_minutes) ?? 0) || null, total: Math.round(num(x.total_minutes) ?? 0) || null },
    equipment: arr(x.equipment).slice(0, 12).map((e) => str(e, 40)).filter(Boolean), lanes, ingredients, steps,
    tips: arr(x.tips).slice(0, 5).map((t) => str(t, 300)).filter(Boolean),
    source: { platform: "ai", via: "connect", creator: via, url: "" }, needsReview: true, autoLink: true,
    cooked: 0, created: Date.now(), image: null,
  };
}
const amount = (i: Obj, f = 1) => (i.qty == null ? "" : `${nice(i.qty * f)}${i.qty2 ? "-" + nice(i.qty2 * f) : ""}${i.unit ? " " + i.unit : ""} `);
function recipeText(r: Obj): string {
  const ing = new Map(arr(r.ingredients).map((i) => [i.id, i]));
  const text = (s: string) => s.replace(/\{([\w-]+)(?:\*([\d.]+))?\}/g, (_, id, part) => { const i = ing.get(id); return i ? amount(i, part ? +part : 1) + i.item : id; });
  return [`${r.title} (id: ${r.id})`, `Serves ${r.servings}${r.time?.total ? `, ${r.time.total} min` : ""}`, "", "Ingredients:", ...arr(r.ingredients).map((i) => `- ${amount(i)}${i.item}${i.prep ? ", " + i.prep : ""}${i.loose ? " " + i.loose : ""}`),
    "", "Steps:", ...arr(r.steps).map((s, k) => `${k + 1}. ${text(String(s.text ?? ""))}`), ...(arr(r.notes).length ? ["", "Cook's notes:", ...arr(r.notes).slice(0, 5).map((n) => `- ${n.text}`)] : [])].join("\n");
}
const pantryLine = (p: Obj) => (p.unit === "level" ? `${p.item} (${p.qty <= 0 ? "empty" : p.qty <= 0.25 ? "low" : p.qty <= 0.5 ? "about half" : "plenty"})` : p.qty <= 0 ? `${p.item} (out)` : `${show(p.qty, p.unit)} ${p.item}`);
const staplesOf = (d: Obj): string[] => (Array.isArray(d.profile?.pantry) ? d.profile.pantry : STAPLES);

function shoppingList(d: Obj, picks: Obj[], extras: string[]): string {
  const need = new Map<string, { item: string; key: string; qty: number; unit: string; unknown: boolean; from: Set<string> }>();
  const staples = new Set(staplesOf(d).map(keyOf)), atHome = new Set<string>();
  for (const { r, servings, skip } of picks) {
    const f = servings / (r.servings || servings);
    for (const i of arr(r.ingredients)) {
      if (skip?.includes(i.id)) continue;
      const key = keyOf(String(i.item)) || String(i.item).toLowerCase();
      if (staples.has(key)) { atHome.add(i.item); continue; }
      const b = i.qty == null ? { qty: 0, unit: "" } : base((i.qty2 ?? i.qty) * f, i.unit || "", i.item);
      const id = `${key}|${i.qty == null ? "?" : b.unit}`;
      const n = need.get(id) ?? { item: i.item, key, qty: 0, unit: b.unit, unknown: i.qty == null, from: new Set<string>() };
      n.qty += b.qty; n.from.add(r.title); need.set(id, n);
    }
  }
  const buy: string[] = [], have: string[] = [], check: string[] = [];
  const left = arr(d.profile?.pantryItems).filter((p) => p?.item).map((p) => ({ ...p, qty: Number(p.qty) || 0, key: keyOf(String(p.item)) }));
  const ticked = arr(d.profile?.fridge?.have).map(String);
  for (const n of need.values()) {
    const line = (q: number) => `${n.unknown ? "" : show(q, n.unit) + " "}${n.item} (for ${[...n.from].join(", ")})`;
    const p = left.find((x) => same(x.key, n.key));
    if (p && p.qty > 0) {
      if (n.unknown || (p.unit === n.unit && p.qty >= n.qty)) { have.push(`${n.item}: ${pantryLine(p)}`); if (!n.unknown) p.qty -= n.qty; continue; }
      if (p.unit === n.unit) { const short = n.qty - p.qty; p.qty = 0; buy.push(line(short) + " - tops up what's in the pantry"); continue; }
      check.push(`${line(n.qty)} - pantry has ${pantryLine(p)}, which may be enough`); continue;
    }
    if (!p && ticked.some((t) => same(t, n.key))) { check.push(`${line(n.qty)} - ticked as in the fridge, amount unknown`); continue; }
    buy.push(line(n.qty));
  }
  buy.push(...extras.map((e) => `${e} (added by hand)`));
  const part = (t: string, l: string[]) => (l.length ? `\n${t}\n${l.map((x) => "- " + x).join("\n")}\n` : "");
  return (part("TO BUY", buy) + part("ASK FIRST (may already have enough)", check) + part("ALREADY IN THE PANTRY", have) + part("STAPLES ASSUMED AT HOME", [...atHome])).trim()
    + "\n\nIf you can shop at a grocery store (for example PC Express), search for each TO BUY item, choose the smallest pack that covers the amount, and put it in the cart. Then show the cart and total, and let the person approve before any checkout.";
}

// ---------- tools ----------
const S = (description: string) => ({ type: "string", description }), N = (description: string) => ({ type: "number", description });
const L = (items: Obj, description: string, maxItems: number) => ({ type: "array", items, description, maxItems });
const O = (properties: Obj, required: string[] = []) => ({ type: "object", properties, required });
const READ = { readOnlyHint: true, openWorldHint: false }, ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const TOOLS = [
  { name: "list_recipes", title: "List saved recipes", annotations: READ, description: "Recipes in the person's Recipix cookbook: id, title, time, rating, main ingredients. Check this before suggesting dishes, to avoid repeats and learn their taste.", inputSchema: O({ search: S("Only recipes whose title, tags or ingredients contain this") }) },
  { name: "get_recipe", title: "Read a recipe", annotations: READ, description: "One saved recipe in full, with the cook's own notes.", inputSchema: O({ id: S("Recipe id from list_recipes") }, ["id"]) },
  { name: "get_pantry", title: "See the pantry", annotations: READ, description: "What food the person has at home. Use it to suggest dishes that use things up.", inputSchema: O({}) },
  { name: "save_recipes", title: "Save recipes to Recipix", annotations: ADD, description: "Save 1-5 complete recipes you and the person agreed on. Use when they say things like 'send that to Recipix'. Write real amounts and clear steps. They appear in the app marked NEW for a quick check. Returns the new ids.",
    inputSchema: O({ recipes: L(O({
      title: S("Dish name"), servings: N("How many it serves"), servings_label: S("servings, cookies, bowls..."), active_minutes: N("Hands-on minutes"), total_minutes: N("Start to finish, in minutes"),
      equipment: L({ type: "string" }, "Main equipment", 12),
      tracks: L({ type: "string" }, "Up to 3 bowls, pans or appliances used side by side, e.g. ['Pan','Oven']. Leave out for a simple recipe.", 3),
      ingredients: L(O({ item: S("Ingredient name only, e.g. 'garlic'"), qty: N("Amount as a number, e.g. 1.5"), unit: S("One of: " + UNITS.filter(Boolean).join(", ") + ". Leave out for counted things like eggs."), prep: S("e.g. 'minced'"), to_taste: { type: "boolean", description: "True for seasoning with no amount" } }, ["item"]), "All ingredients", 60),
      steps: L(O({ text: S("One instruction. Name ingredients, but not their amounts: the app fills those in and scales them."), track: S("Which track this happens on"), joins: L({ type: "string" }, "Tracks combined into this one at this step", 2), timer_minutes: N("If the step takes a set time"), timer_label: S("e.g. 'Simmer sauce'"), hands_off: { type: "boolean", description: "True for baking, resting, simmering" } }, ["text"]), "In cooking order", 40),
      tips: L({ type: "string" }, "Short useful tips", 5) }, ["title", "servings", "ingredients", "steps"]), "The recipes", 5) }, ["recipes"]) },
  { name: "request_recipes", title: "Ask Recipix's AI chef", annotations: ADD, description: "Send 1-5 dish ideas and let Recipix's own AI chef write the recipes. They get written the next time the person opens Recipix. Use when they want to see what Recipix comes up with. If they want to shop for it now, use save_recipes instead.",
    inputSchema: O({ ideas: L(O({ title: S("Dish name"), description: S("What was agreed: flavours, ingredients to use or avoid, method, time"), servings: N("How many it serves") }, ["title", "description"]), "The ideas", 5) }, ["ideas"]) },
  { name: "get_shopping_list", title: "What to buy", annotations: READ, description: "What still needs buying for the given recipes, after taking off what's in the pantry. Use it before filling a cart at a grocery store such as PC Express. With no recipes given, uses the person's current Recipix grocery list.",
    inputSchema: O({ recipes: L(O({ id: S("Recipe id"), servings: N("Servings to shop for; the recipe's own if left out") }, ["id"]), "Recipes to shop for", 20) }) },
  { name: "add_to_grocery_list", title: "Add to the grocery list", annotations: ADD, description: "Add items to the person's Recipix grocery list. They show up when the app next syncs.", inputSchema: O({ items: L({ type: "string" }, "e.g. '2 L milk'", 40) }, ["items"]) },
  { name: "get_shopping_request", title: "What Recipix wants from the store", annotations: READ, description: "The request the person made by tapping a button in Recipix: look up prices, fill a cart, change or empty it, or read the cart and orders, with the store, items, amounts and any product codes already known. Call this first when they say 'check my Recipix request' or 'grab my groceries'. Then use your own grocery connection (e.g. PC Express).", inputSchema: O({}) },
  { name: "save_prices", title: "Send prices to Recipix", annotations: ADD, description: "Send real prices you just looked up at a store, so Recipix can cost dinners and compare stores. Only send prices the store actually returned. Leave out anything you didn't find: never estimate.",
    inputSchema: O({ store: S("Store name, e.g. 'No Frills'"), items: L(O({ item: S("Item name exactly as in get_shopping_request"), product: S("Product name at the store"), price: N("Dollars for one pack, or per kg when by_weight is true"), size: N("Pack size as a number, e.g. 900"), size_unit: S("g, kg, ml, l, or leave out for a count such as 12 eggs"), by_weight: { type: "boolean", description: "True when priced per kg" }, code: S("Store product code (e.g. PC Express LIAM), to reuse next time") }, ["item", "price"]), "Prices found", 40) }, ["store", "items"]) },
  { name: "save_cart", title: "Show the cart in Recipix", annotations: ADD, description: "After filling or checking the store cart, send what is really in it so the person can review it in Recipix. This does not order anything.",
    inputSchema: O({ store: S("Store name"), total: N("Cart total in dollars, as the store shows it"), items: L(O({ item: S("Item name from get_shopping_request, if it matches"), product: S("Product name"), qty: N("How many"), price: N("Line price in dollars"), code: S("Store product code, so it can be changed later") }, ["product"]), "Everything in the cart", 80), not_found: L({ type: "string" }, "Requested items you couldn't get", 40) }, ["store", "items"]) },
  { name: "save_orders", title: "Show orders in Recipix", annotations: ADD, description: "Send the person's current and recent grocery orders, as the store reports them, so Recipix can show their progress and history. Send an order again with the same id when its status changes.",
    inputSchema: O({ store: S("Store name"), orders: L(O({ id: S("The store's order number"), status: { type: "string", enum: ["placed", "picking", "ready", "collected"], description: "collected = picked up, delivered or finished" }, date: S("Date ordered, YYYY-MM-DD"), pickup: S("Pickup time, e.g. 'Fri 17:00'"), total: N("Total in dollars"), items: L(O({ product: S("Product name"), qty: N("How many") }, ["product"]), "What was ordered", 80) }, ["id", "status"]), "Newest first", 10) }, ["store", "orders"]) },
];

async function run(name: string, a: Obj, k: string): Promise<string> {
  if (name === "save_recipes") {
    const list = arr(a.recipes); if (!list.length || list.length > 5) throw new Say("Send 1 to 5 recipes at a time.");
    const via = await rpc("ping", { k });
    const recipes = list.map((x) => toRecipe(x, via));
    await rpc("add", { k, recipes });
    return `Saved to Recipix:\n${recipes.map((r) => `- ${r.title} (id: ${r.id})`).join("\n")}\nThey'll show up in the app, marked NEW, at its next sync. For groceries, call get_shopping_list with these ids.`;
  }
  if (name === "request_recipes") {
    const items = arr(a.ideas).slice(0, 5).map((i) => ({ title: str(i?.title, 100), desc: str(i?.description, 450), servings: num(i?.servings) ? Math.min(50, Math.round(num(i.servings)!)) : null })).filter((i) => i.title);
    if (!items.length) throw new Say("Send at least one idea with a title.");
    await rpc("inbox", { k, item_kind: "idea", items });
    return `Sent ${items.length} idea${items.length > 1 ? "s" : ""} to Recipix's AI chef. Tell the person to open Recipix: it writes the recipes then.`;
  }
  if (name === "add_to_grocery_list") {
    const items = arr(a.items).slice(0, 40).map((t) => ({ text: str(t, 100) })).filter((t) => t.text);
    if (!items.length) throw new Say("Say what to add.");
    await rpc("inbox", { k, item_kind: "grocery", items });
    return `Added ${items.length} item${items.length > 1 ? "s" : ""}. They'll show up when Recipix next syncs.`;
  }
  const money = (v: unknown) => { const n = num(v); return n && n < 2000 ? Math.round(n * 100) / 100 : null; };
  if (name === "save_prices") {
    const store = str(a.store, 40); if (!store) throw new Say("Say which store the prices are from.");
    const items = arr(a.items).slice(0, 40).map((i) => ({ store, item: str(i?.item, 60), product: str(i?.product, 100), price: money(i?.price), size: num(i?.size), unit: unitOf(i?.size_unit) ?? "", kg: i?.by_weight === true, code: str(i?.code, 40) })).filter((i) => i.item && i.price);
    if (!items.length) throw new Say("Send at least one item with a price.");
    await rpc("inbox", { k, item_kind: "price", items });
    return `Sent ${items.length} ${store} price${items.length > 1 ? "s" : ""}. They show in Recipix at its next sync.`;
  }
  if (name === "save_cart") {
    const store = str(a.store, 40); if (!store) throw new Say("Say which store the cart is at.");
    const items = arr(a.items).slice(0, 80).map((i) => ({ item: str(i?.item, 60), product: str(i?.product, 80), qty: num(i?.qty) ?? 1, price: money(i?.price), code: str(i?.code, 40) })).filter((i) => i.product);
    await rpc("inbox", { k, item_kind: "cart", items: [{ store, total: money(a.total), items, missing: arr(a.not_found).slice(0, 40).map((x) => str(x, 60)).filter(Boolean), at: Date.now() }] });
    return "Recipix will show this cart at its next sync. Nothing was ordered: the person reviews the cart and checks out themselves.";
  }
  if (name === "save_orders") {
    const store = str(a.store, 40); if (!store) throw new Say("Say which store the orders are from.");
    const items = arr(a.orders).slice(0, 10).map((o) => { const t = Date.parse(`${str(o?.date, 10)}T12:00:00Z`); return { store, id: str(o?.id, 40), status: ["placed", "picking", "ready", "collected"].includes(o?.status) ? o.status : "placed", pickup: str(o?.pickup, 30), total: money(o?.total), at: t > 0 ? Math.min(t, Date.now()) : Date.now(), items: arr(o?.items).slice(0, 80).map((i) => ({ product: str(i?.product, 80), qty: num(i?.qty) ?? 1 })).filter((i) => i.product) }; }).filter((o) => o.id);
    if (!items.length) throw new Say("Send at least one order with its id.");
    await rpc("inbox", { k, item_kind: "order", items });
    return `Sent ${items.length} order${items.length > 1 ? "s" : ""} to Recipix.`;
  }
  const d: Obj = await rpc("read", { k });
  if (name === "get_shopping_request") {
    const q = d.profile?.shopReq;
    if (!q?.at || (!arr(q.items).length && q.kind !== "clear" && q.kind !== "check")) return "There's no request waiting. The person makes one in Recipix: Plan > Budget dinners > Prices or Cart.";
    if (Date.now() - q.at > 3 * 86400e3) return "The last request is over 3 days old, so don't act on it. Ask the person to tap the button in Recipix again.";
    if ((q.kind === "edit" || q.kind === "clear") && Date.now() - q.at > 2 * 3600e3) return "The person asked to change their cart over 2 hours ago, so it may be out of date. Don't change anything: ask them to tap the button in Recipix again.";
    const after = " Then call save_cart with everything now in the cart, with product codes. NEVER place an order.";
    if (q.kind === "check") return `READ ONLY at ${q.store}. Don't change anything. Call save_orders with current and recent orders (up to 10), if you can see them. Then call save_cart with everything in the cart, with product codes. If the cart is empty, still call save_cart with an empty items list.`;
    if (q.kind === "clear") return `EMPTY THE CART at ${q.store}. The person tapped twice in Recipix to confirm this.${after}`;
    if (q.kind === "edit") return `CHANGE THE CART at ${q.store}. Make exactly these changes and touch nothing else:\n${arr(q.items).slice(0, 80).map((i) => `- ${i.product}${i.code ? ` [product code ${i.code}]` : ""}: ${i.set > 0 ? `set the quantity to ${i.set} (it was ${i.was})` : "remove it"}`).join("\n")}\nIf a product isn't in the cart any more, skip it and say so.${after}`;
    const list = arr(q.items).slice(0, 80).map((i) => `- ${i.amount ? i.amount + " " : ""}${i.item}${i.code ? ` [product code ${i.code}${i.product ? `, ${i.product}` : ""}]` : ""}`).join("\n");
    const avoid = arr(q.allergies).length ? `\n\nALLERGIES in this house: ${q.allergies.join(", ")}. Never pick a product containing these.` : "";
    return q.kind === "cart"
      ? `FILL THE CART at ${q.store}. Amounts are what the recipes need.\n${list}${avoid}\n\nAdd the smallest pack that covers each amount. Search only items without a product code. If a suitable product is already in the cart, don't add it twice. Don't clear the cart or remove anything already in it. When done, call save_prices with the real prices and save_cart with what's in the cart, with product codes. NEVER place the order: the person checks out themselves.`
      : `LOOK UP PRICES ONLY at ${q.store}. Don't change any cart.\n${list}${avoid}\n\nSearch in small groups (about 4 at a time) so every result has a real price, then call save_prices using these exact item names. Leave out anything without a real price.`;
  }
  const recipes = arr(d.recipes);
  if (name === "list_recipes") {
    const q = str(a.search, 60).toLowerCase();
    const hit = recipes.filter((r) => !q || JSON.stringify([r.title, r.tags, arr(r.ingredients).map((i) => i.item)]).toLowerCase().includes(q));
    return hit.length ? `${hit.length} recipe${hit.length > 1 ? "s" : ""}${hit.length > 150 ? " (first 150; use search)" : ""}:\n` + hit.slice(0, 150).map((r) => `- ${r.title} (id: ${r.id})${r.time?.total ? `, ${r.time.total} min` : ""}${r.rating ? `, rated ${r.rating}/5` : ""}${r.cooked ? `, cooked ${r.cooked}x` : ""}: ${arr(r.ingredients).slice(0, 5).map((i) => i.item).join(", ")}`).join("\n") : "No matching recipes.";
  }
  if (name === "get_recipe") {
    const r = recipes.find((x) => x.id === a.id); if (!r) throw new Say("No recipe with that id. Use list_recipes to find it.");
    return recipeText(r);
  }
  if (name === "get_pantry") {
    const items = arr(d.profile?.pantryItems).filter((p) => p?.item);
    return `In the pantry:\n${items.length ? items.map((p) => "- " + pantryLine(p)).join("\n") : "(nothing recorded yet)"}\n\nAlways at home: ${staplesOf(d).join(", ") || "nothing set"}${arr(d.profile?.fridge?.have).length ? `\nAlso ticked as in the fridge (amounts unknown): ${d.profile.fridge.have.join(", ")}` : ""}`;
  }
  if (name === "get_shopping_list") {
    const find = (id: string) => recipes.find((x) => x.id === id);
    if (arr(a.recipes).length) {
      const gone = a.recipes.filter((x: Obj) => !find(x?.id)); if (gone.length) throw new Say(`No recipe with id ${gone.map((x: Obj) => str(x?.id, 60)).join(", ")}. Use list_recipes to find it.`);
      return shoppingList(d, a.recipes.map((x: Obj) => ({ r: find(x.id), servings: num(x.servings) ?? find(x.id).servings })), []);
    }
    const picks = arr(d.grocery?.entries).map((e) => ({ r: find(e.rid), servings: e.servings ?? find(e.rid)?.servings, skip: arr(e.skip) })).filter((e) => e.r);
    const extras = arr(d.grocery?.manual).map((m) => str(m.text, 100)).filter(Boolean);
    if (!picks.length && !extras.length) throw new Say("The grocery list is empty. Give recipe ids to shop for.");
    return shoppingList(d, picks, extras);
  }
  throw new Say("Recipix doesn't have that tool.");
}

async function handle(m: Obj, k: string): Promise<Obj | null> {
  if (m?.jsonrpc !== "2.0" || typeof m.method !== "string") return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  if (m.id === undefined || m.id === null) return null; // a notification: nothing to say
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") {
    const want = m.params?.protocolVersion;
    return ok({ protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "recipix", title: "Recipix", version: "1.0.0" },
      instructions: "Recipix (formerly called bitrecipe) is the person's own cookbook app. Talk over what they'd like to eat, checking list_recipes and get_pantry. When they choose, save_recipes. If they want to shop, call get_shopping_list and fill a cart with your grocery connection (e.g. PC Express). When they say to check their Recipix request or grab the groceries, call get_shopping_request, do only what it asks, and report back with save_prices, save_cart and save_orders. Never check out: they place orders themselves." });
  }
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: TOOLS });
  if (m.method === "tools/call") {
    const t0 = Date.now(), tool = String(m.params?.name ?? "");
    try {
      const text = await run(tool, m.params?.arguments ?? {}, k);
      console.log(JSON.stringify({ fn: "bitrecipe-connect", tool, ok: true, ms: Date.now() - t0 }));
      return ok({ content: [{ type: "text", text }] });
    } catch (e) {
      console.log(JSON.stringify({ fn: "bitrecipe-connect", tool, ok: false, ms: Date.now() - t0, error: (e as Error).message.slice(0, 160) }));
      return ok({ content: [{ type: "text", text: e instanceof Say ? e.message : "Recipix had a problem. Try again in a minute." }], isError: true });
    }
  }
  return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } };
}

// ---------- signing in (OAuth 2.1 with PKCE) ----------
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
function goodRedirect(u: unknown): boolean {
  try { const x = new URL(String(u)); return !x.hash && !x.username && (x.protocol === "https:" || (x.protocol === "http:" && ["localhost", "127.0.0.1"].includes(x.hostname))); } catch { return false; }
}
// A registered client's id simply carries its own return addresses.
function redirectsOf(clientId: string): string[] | null {
  if (!clientId.startsWith("brc_")) return null;
  try { return arr(JSON.parse(unb64(clientId.slice(4)))).map(String); } catch { return []; }
}
const oauthFail = (error: string, error_description: string, status = 400) => send(status, { error, error_description });
async function oauth(req: Request, path: string): Promise<Response | null> {
  if (req.method === "GET" && /\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(path)) {
    return send(200, { resource: `${BASE}/mcp`, authorization_servers: [BASE], bearer_methods_supported: ["header"], resource_name: "Recipix" });
  }
  if (req.method === "GET" && /\/\.well-known\/(openid-configuration|oauth-authorization-server)$/.test(path)) {
    return send(200, { issuer: BASE, authorization_endpoint: `${BASE}/authorize`, token_endpoint: `${BASE}/token`, registration_endpoint: `${BASE}/register`, response_types_supported: ["code"], response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["recipes"], authorization_response_iss_parameter_supported: true,
      subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"], jwks_uri: `${BASE}/jwks` });
  }
  // Some AI apps (Muse) need every sign-in address on one domain, so this one
  // passes the browser on to the approval page. The page is fixed on purpose
  // (never taken from the request) and the query is copied exactly as it came.
  if (req.method === "GET" && path.endsWith("/bitrecipe-connect/authorize")) {
    const to = new URL(APPROVE_PAGE);
    to.search = new URL(req.url).search;
    return new Response(null, { status: 302, headers: { ...HEADERS, Location: to.toString() } });
  }
  if (req.method === "GET" && path.endsWith("/jwks")) return send(200, { keys: [] });
  if (req.method !== "POST") return null;
  if (path.endsWith("/register")) {
    const b: Obj = await req.json().catch(() => ({}));
    const uris = arr(b.redirect_uris).map(String);
    if (!uris.length || uris.length > 10 || !uris.every(goodRedirect) || JSON.stringify(uris).length > 1500) return oauthFail("invalid_redirect_uri", "redirect_uris must be https addresses");
    return send(201, { client_id: `brc_${b64(JSON.stringify(uris))}`, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: str(b.client_name, 60) || "AI app", redirect_uris: uris, grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" });
  }
  if (path.endsWith("/approve")) { // from the approval page
    const b: Obj = await req.json().catch(() => ({}));
    const known = redirectsOf(String(b.client_id ?? ""));
    if (!goodRedirect(b.redirect_uri) || (known && !known.includes(b.redirect_uri))) return send(400, { error: "This request doesn't match the AI app it claims to be from. Start again from the AI app." });
    try {
      const code = await rpc("approve", { pair: str(b.pair, 20), challenge: str(b.challenge, 60), redirect_uri: String(b.redirect_uri), client_id: String(b.client_id ?? "") });
      return send(200, { code, iss: BASE });
    } catch (e) { return send(400, { error: (e as Error).message }); }
  }
  if (path.endsWith("/token")) {
    const f = new URLSearchParams(await req.text());
    if (f.get("grant_type") !== "authorization_code") return oauthFail("unsupported_grant_type", "Use authorization_code");
    let clientId = f.get("client_id");
    if (!clientId) { try { clientId = decodeURIComponent(atob(req.headers.get("Authorization")?.match(/^Basic (.+)$/i)?.[1] ?? "").split(":")[0]); } catch { /* not basic */ } }
    const key = await rpc("token", { code: f.get("code") ?? "", verifier: f.get("code_verifier") ?? "", redirect_uri: f.get("redirect_uri") ?? "", client_id: clientId ?? "" }).catch(() => null);
    return key ? send(200, { access_token: key, token_type: "Bearer", scope: "recipes" }) : oauthFail("invalid_grant", "That approval has run out or was already used. Connect again.");
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  const path = new URL(req.url).pathname;
  const k = path.match(/\/(br_[0-9a-f]{64})\/?$/)?.[1] ?? req.headers.get("Authorization")?.match(/^(?:Bearer\s+)?(?:https:\/\/\S+\/)?(br_[0-9a-f]{64})\/?\s*$/i)?.[1]; // the key, or the whole private address pasted into an AI's key box
  const auth = await oauth(req, path);
  if (auth) return auth;
  const signIn = (status = 401) => new Response(JSON.stringify({ error: "Connect Recipix first: More > Connect an AI." }), { status, headers: { ...HEADERS, "Content-Type": "application/json", "WWW-Authenticate": `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource"` } });
  if (!k) return /\/(mcp|bitrecipe-connect)\/?$/.test(path) ? signIn() : send(404, { error: "Nothing here." });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { ...HEADERS, Allow: "POST" } });
  if (Number(req.headers.get("content-length") ?? 0) > 400_000) return send(413, { error: "Too big" });
  let body: unknown;
  try { body = await req.json(); } catch { return send(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
  const list = Array.isArray(body) ? body.slice(0, 20) : [body];
  // Connecting with a dead address should fail there and then, not at the first tool call.
  if (list.some((m) => (m as Obj)?.method === "initialize")) {
    try { await rpc("ping", { k }); } catch (e) {
      if ((e as Error).message !== TROUBLE.BR_KEY) return send(503, { error: (e as Error).message });
      return path.includes(k) ? send(403, { error: TROUBLE.BR_KEY }) : signIn(); // signed-in AIs can ask for approval again
    }
  }
  const out = [];
  for (const m of list) { const r = await handle(m as Obj, k); if (r) out.push(r); }
  if (!out.length) return new Response(null, { status: 202, headers: HEADERS });
  return send(200, Array.isArray(body) ? out : out[0]);
});
