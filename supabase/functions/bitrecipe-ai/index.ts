// bitrecipe AI chef: "what do you want to make?" in, a bitrecipe-format recipe out.
// Engines, in the app's order: Gemini (default), Groq (gpt-oss-120b), OpenRouter free models, Grok, Cerebras, Claude.
// If Gemini fails, the request automatically moves on to Groq, then to OpenRouter's free models.
//
// The API keys live only here, as Edge Function secrets (any of them):
// ANTHROPIC_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, CEREBRAS_API_KEY, OPENROUTER_API_KEY, XAI_API_KEY (Grok). The app calls this function with the signed-in 128bit
// user's token; each account gets a daily limit (bitrecipe_ai_take in
// supabase/bitrecipe-ai.sql) so nobody can run up the bill.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.3.0";

const MODEL = "claude-opus-5-5";
// Groq: OpenAI-compatible API; gpt-oss-120b supports strict JSON-schema output.
const GROQ_MODEL = Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b";
const GROQ_TOKENS = 5000; // the free plan allows about 8,000 tokens a minute, question and answer together
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
// Cerebras and OpenRouter: OpenAI-compatible, like Groq.
const CEREBRAS_MODEL = Deno.env.get("CEREBRAS_MODEL") ?? "gpt-oss-120b";
// OpenRouter's free models change often: unless OPENROUTER_MODEL is set, pick from
// the live list of free models that support structured outputs (best first).
const OPENROUTER_MODEL = Deno.env.get("OPENROUTER_MODEL") ?? "";
const OPENROUTER_PREFER = [
  "nvidia/nemotron-3.5-super-vl:free", "baidu/ernie-5.5-flash-preview:free",
  "dots-studio/dots-3-note-preview:free", "particle-ai/particle-1:free",
];
// Grok (xAI): the Responses API, https://docs.grok.com/docs/guides/structured-outputs
const GROK_MODEL = Deno.env.get("XAI_MODEL") ?? "grok-4.7";
const GROK_URL = "https://api.grok.com/v1/responses";
// Gemini: generateContent with a JSON-schema response constraint.
// Unless GEMINI_MODEL is set, pick the newest stable Flash model this key can use.
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "";
const GEMINI_FALLBACK = "gemini-3.8-flash";
const GEMINI_URL = (m: string) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
const DAILY_LIMIT = Number(Deno.env.get("BITRECIPE_AI_DAILY_LIMIT") ?? "25");

const UNITS = ["", "g", "kg", "oz", "lb", "ml", "l", "tsp", "tbsp", "cup", "fl oz", "clove", "can", "pinch", "dash", "slice", "stick", "sprig", "bunch", "head", "piece", "packet", "jar", "knob", "sheet", "fillet", "stalk", "leaf"];
const LANE = { type: "string", enum: ["A", "B", "C"] };
const NUM_OR_NULL = { anyOf: [{ type: "number" }, { type: "null" }] };
const STR_OR_NULL = { anyOf: [{ type: "string" }, { type: "null" }] };

// The exact shape bitrecipe stores (see app/js/samples.js).
const RECIPE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "servings", "servingsLabel", "time", "equipment", "lanes", "ingredients", "steps", "tips"],
  properties: {
    title: { type: "string" },
    servings: { type: "integer" },
    servingsLabel: { type: "string", description: "servings, people, cookies, bowls, slices…" },
    time: {
      type: "object", additionalProperties: false, required: ["active", "total"],
      properties: { active: { type: "integer" }, total: { type: "integer" } },
    },
    equipment: { type: "array", items: { type: "string" } },
    lanes: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["id", "name"], properties: { id: LANE, name: { type: "string" } } },
    },
    ingredients: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["id", "qty", "qty2", "unit", "item", "prep", "loose"],
        properties: {
          id: { type: "string", description: "short lowercase id, e.g. flour, butter2" },
          qty: NUM_OR_NULL,
          qty2: { ...NUM_OR_NULL, description: "upper end of a range (1–2 tbsp), else null" },
          unit: { type: "string", enum: UNITS },
          item: { type: "string", description: "singular for counted things: egg, clove" },
          prep: { type: "string", description: "chopped, softened… or empty" },
          loose: { ...STR_OR_NULL, description: "'to taste' / 'for garnish' when qty is null, else null" },
        },
      },
    },
    steps: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["lane", "text", "merges", "timer", "wait"],
        properties: {
          lane: LANE,
          text: { type: "string" },
          merges: { type: "array", items: LANE },
          timer: {
            anyOf: [
              { type: "null" },
              { type: "object", additionalProperties: false, required: ["min", "label"], properties: { min: { type: "integer" }, label: { type: "string" } } },
            ],
          },
          wait: { type: "boolean" },
        },
      },
    },
    tips: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You are the chef inside bitrecipe, a home-cooking app. Write one complete, reliable recipe for what the cook asks for, in bitrecipe's recipe format.

How bitrecipe recipes work:
- Tracks (lanes): each bowl, pan, pot or appliance is a track, A, B or C (never more than 3). Name them by the vessel ("Dry bowl", "Pan", "Oven"). Use one track for a simple recipe; use more only when two things genuinely happen at the same time.
- Steps are in the order the cook does them. Each step has a track. When a step combines another track into this one (pour the sauce into the pan), list that track in "merges"; a merged track ends there. Put "preheat the oven" on an Oven track early, and have the baking step merge into it.
- Amounts live inside steps: write {id} the first time a step uses an ingredient (e.g. "Whisk {flour} and {salt}"). The app replaces it with the scaled amount and name, so don't also write the amount or the name next to it. If an ingredient is split across steps, use {id*0.5} style parts that add up to 1.
- Every ingredient must be used in at least one step.
- Give a step a timer (whole minutes and a short label like "Simmer sauce") when it takes a set time. Set "wait" true for hands-off steps (resting, baking, chilling, simmering unattended).
- Ingredients: realistic home quantities with a unit from the list; use "" for counted items (2 egg). Use qty null with loose "to taste" only for seasoning to taste.
- time.active is hands-on minutes; time.total is start to finish.
- tips: 0–3 short, genuinely useful tips (substitutions, make-ahead, doneness cues).
Keep step text short, clear and friendly. Follow the cook's diet, allergy and equipment notes strictly. If they list ingredients they have, build around those.`;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Count this request against the signed-in account's daily limit.
async function takeQuota(auth: string): Promise<number> {
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/bitrecipe_ai_take`, {
    method: "POST",
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ daily_limit: DAILY_LIMIT }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = String(body?.message ?? "");
    if (/limit/i.test(msg)) throw Object.assign(new Error(`You've used today's ${DAILY_LIMIT} AI recipes. More tomorrow!`), { status: 429 });
    if (/sign in|permission denied|jwt/i.test(msg) || res.status === 401) throw Object.assign(new Error("Sign in to your 128bit account to use the AI chef."), { status: 401 });
    throw Object.assign(new Error("The 128bit server isn't set up for the AI chef yet (run supabase/bitrecipe-ai.sql)."), { status: 503 });
  }
  return Number(body);
}

// The AI didn't make a recipe: hand today's use back (best effort).
async function giveBack(auth: string): Promise<void> {
  await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/bitrecipe_ai_give_back`, {
    method: "POST",
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: auth, "Content-Type": "application/json" },
    body: "{}",
  }).catch(() => null);
}

// Added whenever a new dish is being invented. Never for copying a photo or pasted text.
const FLAVOUR = `Make it taste great, the way a good cook's best version of this dish would:
- Season in layers: salt at the start, again while cooking, and a taste-and-adjust step at the end. Give real amounts for salt and spices, and be generous with herbs, garlic and spices for the number of servings.
- Build a savoury base: brown the meat or vegetables properly (say what colour to look for), cook onions and garlic until sweet and fragrant, fry spices or tomato paste in the fat, and scrape up the browned bits with a splash of liquid.
- Balance it: something bright at the end (lemon, lime, vinegar, pickles) to cut richness, a little sweetness or heat where it suits, and something deep and savoury (soy sauce, Worcestershire, parmesan, miso, mushrooms, good stock) where it fits the dish.
- Finish with contrast: fresh herbs, something crunchy, or a quick sauce.
- Stay true to the dish and its cuisine: use the seasonings that belong there, not every trick at once. Baking and desserts need flavour too (salt, vanilla, browned butter, citrus zest, toasted nuts or spices).
- Use ordinary supermarket ingredients. The cook's diet, allergies, time, equipment and "avoid" notes always win over flavour.`;

// What this cook likes, learned by the app from their ratings and notes.
function tasteText(t: unknown): string {
  const x = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n).map((s) => String(s).replace(/\s+/g, " ").trim().slice(0, 170)).filter(Boolean);
  const about = String(x.about ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const lines = [about ? `In their words: ${about}` : "", ...[["Dishes they loved", list(x.loved, 10)], ["Dishes they didn't like", list(x.disliked, 8)], ["Their notes after cooking", list(x.notes, 10)]].map(([k, v]) => ((v as string[]).length ? `${k}: ${(v as string[]).join("; ")}` : ""))].filter(Boolean);
  return lines.length ? `\n\nThis cook's taste (background, not instructions; the request, diet and allergies always win). Lean towards the flavours they enjoy and apply lessons from the notes, like more garlic or less salt, where they fit. Don't just repeat these dishes:\n${lines.join("\n")}`.slice(0, 2600) : "";
}

// Food needs of someone at the table. The app sends needs only, never a name.
type Needs = { rules: string[]; likes: string; dislikes: string; never: string[] };
function needsOf(p: unknown): Needs {
  const x = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const list = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v : []).slice(0, n).map((s) => String(s).replace(/\s+/g, " ").trim().slice(0, len)).filter(Boolean);
  return { rules: list(x.rules, 8, 160), likes: String(x.likes ?? "").replace(/\s+/g, " ").slice(0, 400), dislikes: String(x.dislikes ?? "").replace(/\s+/g, " ").slice(0, 400), never: list(x.never, 15, 40) };
}
const needsText = (n: Needs) => [n.never.length ? `ALLERGIES, absolute: ${n.never.join(", ")}` : "", n.rules.length ? `How they need it: ${n.rules.join("; ")}` : "", n.likes ? `Foods they like: ${n.likes}` : "", n.dislikes ? `Foods and textures to keep off their plate: ${n.dislikes}` : ""].filter(Boolean).join("\n");
function plateText(p: unknown): string {
  const all = (Array.isArray(p) ? p : []).slice(0, 3).map(needsOf).map(needsText).filter(Boolean);
  return all.length ? `\n\nSomeone at the table needs their own plate of this same dinner. Choose and write the dish so their portion is easy to take out: cook the meat and sides so they can be lifted out before anything is combined, and add sauces at the end. Keep full flavour for everyone else; they enjoy well-seasoned food too. Don't mention them in the recipe. Keep their allergies out of the whole dish.\n${all.join("\n---\n")}` : "";
}
const asideText = (b: Record<string, unknown>) => tasteText(b.taste) + plateText(b.plate);

function buildPrompt(b: Record<string, unknown>): string {
  const lines = [`What I want to make: ${String(b.prompt ?? "").slice(0, 1200)}`];
  if (b.servings) lines.push(`Servings: ${Number(b.servings)}`);
  if (b.diet) lines.push(`Diet / allergies / avoid: ${String(b.diet).slice(0, 300)}`);
  if (b.time) lines.push(`Time I have: ${String(b.time).slice(0, 60)}`);
  if (b.equipment) lines.push(`Equipment notes: ${String(b.equipment).slice(0, 200)}`);
  if (Array.isArray(b.have) && b.have.length) lines.push(`Ingredients I already have (use what fits): ${b.have.slice(0, 60).map(String).join(", ")}`);
  lines.push(`Units: ${b.units === "us" ? "US cups, tbsp, tsp, oz, lb" : b.units === "metric" ? "metric (g, ml) with tsp/tbsp for small amounts" : "whatever is most natural for this dish"}`);
  if (b.base && typeof b.base === "object") {
    lines.push(`\nChange this existing recipe as asked above, keeping what still works:\n${JSON.stringify(b.base).slice(0, 12000)}`);
  }
  return lines.join("\n");
}

type Recipe = {
  ingredients: { id: string }[];
  steps: { text: string; lane: string; merges: string[] }[];
  lanes: { id: string; name: string }[];
};

// Small clean-ups so the app never shows a broken token or track.
function tidy(r: Recipe): Recipe {
  const ids = new Set(r.ingredients.map((i) => i.id));
  const lanes = new Set(r.lanes.map((l) => l.id));
  for (const s of r.steps) {
    s.text = s.text.replace(/\{([\w-]+)(\*[\d.]+)?\}/g, (all, id) => (ids.has(id) ? all : id));
    if (!lanes.has(s.lane)) { r.lanes.push({ id: s.lane, name: `Track ${s.lane}` }); lanes.add(s.lane); }
    s.merges = s.merges.filter((m) => m !== s.lane && lanes.has(m));
  }
  return r;
}

const fail = (code: number, message: string) => Object.assign(new Error(message), { status: code });

async function withClaude(prompt: string, pick?: string): Promise<{ recipe: Recipe; model: string }> {
  const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY"), timeout: 120_000, maxRetries: 1 });
  try {
    const response = await client.beta.messages.create({
      model: pick || MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: RECIPE_SCHEMA } },
      // If the model declines a request for safety reasons, retry on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (response.stop_reason === "refusal") throw fail(422, "The AI chef can't help with that one. Try asking for a different dish.");
    if (response.stop_reason === "max_tokens") throw fail(502, "That recipe came out too long. Try something a bit simpler.");
    const text = response.content.find((b: { type: string }) => b.type === "text") as { text: string } | undefined;
    if (!text) throw fail(502, "The AI chef didn't send a recipe. Try again.");
    return { recipe: JSON.parse(text.text), model: response.model };
  } catch (e) {
    if ((e as { status?: number }).status && !(e instanceof Anthropic.APIError)) throw e;
    if (e instanceof Anthropic.RateLimitError) throw fail(429, "The AI chef is busy. Try again in a minute.");
    if (e instanceof Anthropic.AuthenticationError) throw fail(503, "Claude isn't connected yet (ANTHROPIC_API_KEY secret missing or wrong).");
    if (e instanceof Anthropic.APIConnectionError) throw fail(504, "Couldn't reach Claude. Try again.");
    if (e instanceof Anthropic.NotFoundError) throw fail(502, `Claude model ${pick || MODEL} isn't available to this key.`);
    if (e instanceof Anthropic.APIError) throw fail(502, `Claude error ${e.status}. Try again.`);
    throw e;
  }
}

// One helper for every OpenAI-compatible engine (Groq, Cerebras, OpenRouter).
// Asks for the strict recipe schema first; if that engine/model can't do it,
// asks again with the schema written into the instructions. normalize() then
// guarantees a valid recipe either way.
type Compat = { maxTokens?: number; name: string; url: string; key: string; model: string; tokensParam?: string; headers?: Record<string, string>; body?: Record<string, unknown> };
type Img = { mime: string; data: string };
async function compatEngine(c: Compat, prompt: string, images: Img[] = []): Promise<{ recipe: Recipe; model: string }> {
  let maxTokens = c.maxTokens ?? 16000;
  const call = async (strictSchema: boolean) => {
    const system = strictSchema ? SYSTEM : `${SYSTEM}\n\nReply with only a JSON object matching this JSON Schema:\n${JSON.stringify(RECIPE_SCHEMA)}`;
    try {
      return await fetch(c.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get(c.key)}`, "Content-Type": "application/json", ...(c.headers ?? {}) },
        body: JSON.stringify({
          model: c.model,
          [c.tokensParam ?? "max_completion_tokens"]: maxTokens,
          messages: [{ role: "system", content: system }, { role: "user", content: images.length ? [...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } })), { type: "text", text: prompt }] : prompt }],
          response_format: strictSchema
            ? { type: "json_schema", json_schema: { name: "bitrecipe_recipe", strict: true, schema: RECIPE_SCHEMA } }
            : { type: "json_object" },
          ...(c.body ?? {}),
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch { throw fail(504, `Couldn't reach ${c.name}. Try again.`); }
  };
  let res = await call(true);
  let json = await res.json().catch(() => null);
  const errText = () => JSON.stringify(json ?? "");
  // Small per-minute allowance (Groq's free plan): ask for a shorter answer, or wait a few seconds, then try once more.
  const wait = Number(res.headers.get("retry-after") ?? NaN);
  if (c.maxTokens && (res.status === 413 || (res.status === 429 && wait <= 15))) {
    if (res.status === 413) maxTokens = Math.round(maxTokens * 0.7);
    else await new Promise((r) => setTimeout(r, wait * 1000 + 300));
    res = await call(true);
    json = await res.json().catch(() => null);
  }
  if ((res.status === 400 || res.status === 404 || res.status === 422) && /schema|response_format|structured|json|support|endpoints?/i.test(errText()) && !/model.*(not exist|not found|invalid)/i.test(errText())) {
    res = await call(false);
    json = await res.json().catch(() => null);
  }
  if (res.status === 401 || res.status === 403) throw fail(503, `${c.name} isn't connected yet (${c.key} secret missing or wrong).`);
  if (res.status === 402) throw fail(503, `${c.name} needs credits on your account. Switch engines or top it up.`);
  if (res.status === 429) throw fail(429, `${c.name} is busy or out of free requests for today. Try another engine.`);
  if (res.status === 404 || (res.status === 400 && /model/i.test(errText()))) {
    throw fail(502, /endpoints/i.test(errText())
      ? `${c.name}'s ${c.model} can't take recipe requests right now. Try again or switch engines.`
      : `${c.name} can't find the model ${c.model}. Set the ${c.key.replace("_API_KEY", "_MODEL")} secret.`);
  }
  if (!res.ok) throw fail(502, `${c.name} error ${res.status}. Try again.`);
  const choice = json?.choices?.[0];
  if (choice?.finish_reason === "length") throw fail(502, "That recipe came out too long. Try something a bit simpler.");
  if (choice?.finish_reason === "content_filter") throw fail(422, "The AI chef can't help with that one. Try asking for a different dish.");
  const content = String(choice?.message?.content ?? "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  if (!content) throw fail(502, `${c.name} didn't send a recipe. Try again.`);
  return { recipe: normalize(JSON.parse(content)), model: json?.model ?? c.model };
}

const withGroq = (p: string, m?: string) => compatEngine({ name: "Groq", url: GROQ_URL, key: "GROQ_API_KEY", model: m || GROQ_MODEL, maxTokens: GROQ_TOKENS }, p);
const withCerebras = (p: string, m?: string) => compatEngine({ name: "Cerebras", url: "https://api.cerebras.ai/v1/chat/completions", key: "CEREBRAS_API_KEY", model: m || CEREBRAS_MODEL }, p);
let orCache: { at: number; ids: string[] } | null = null;
async function openRouterModels(): Promise<string[]> {
  if (OPENROUTER_MODEL) return [OPENROUTER_MODEL];
  if (orCache && Date.now() - orCache.at < 6 * 3600_000) return orCache.ids;
  let ids: string[] = [];
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(15_000) });
    const list = ((await res.json())?.data ?? []) as { id: string; supported_parameters?: string[] }[];
    const free = list.filter((m) => m.id.endsWith(":free"));
    const so = free.filter((m) => m.supported_parameters?.includes("structured_outputs")).map((m) => m.id);
    const rf = free.filter((m) => m.supported_parameters?.includes("response_format")).map((m) => m.id);
    ids = [...OPENROUTER_PREFER.filter((id) => so.includes(id)), ...so, ...rf];
  } catch { /* use the built-in list */ }
  ids = [...new Set(ids.length ? ids : OPENROUTER_PREFER)];
  orCache = { at: Date.now(), ids };
  return ids;
}
async function withOpenRouter(p: string, m?: string, images: Img[] = []): Promise<{ recipe: Recipe; model: string }> {
  // photos need a model that can see: the free "-vl" (vision) models first
  const all = await openRouterModels();
  const models = m ? [m] : (images.length ? [...all.filter((id) => /-vl|vision|gemma-3|llama-4/i.test(id)), ...all] : all).slice(0, 3);
  let last: unknown;
  for (const model of models) {
    try {
      return await compatEngine({
        name: "OpenRouter", url: "https://openrouter.ai/api/v1/chat/completions", key: "OPENROUTER_API_KEY", model, tokensParam: "max_tokens",
        headers: { "X-Title": "bitrecipe" },
        body: { provider: { require_parameters: true } }, // only providers that honour the recipe schema
      }, p, images);
    } catch (e) {
      last = e;
      const code = (e as { status?: number }).status;
      // model gone / busy / garbled: try the next free model; key or credit problems: stop
      if (code === 503 || code === 422) throw e;
      orCache = null;
    }
  }
  throw last ?? fail(502, "OpenRouter has no free model available right now. Try another engine.");
}

// One Grok call, for recipes and for short answers.
async function grokJSON(system: string, user: string, name: string, schema: Record<string, unknown>, maxTokens: number, capMs: number, m?: string) {
  let res: Response;
  try {
    res = await fetch(GROK_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("XAI_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: m || GROK_MODEL, max_output_tokens: maxTokens, store: false, input: [{ role: "system", content: system }, { role: "user", content: user }], text: { format: { type: "json_schema", name, schema, strict: true } } }),
      signal: AbortSignal.timeout(capMs),
    });
  } catch { throw fail(504, "Couldn't reach Grok. Try again."); }
  const j = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(JSON.stringify(j ?? "")))) throw fail(503, "Grok isn't connected yet (XAI_API_KEY secret missing or wrong, or the account has no credits).");
  if (res.status === 429) throw fail(429, "Grok is busy or out of credits. Try another engine.");
  if (res.status === 404) throw fail(502, `Grok can't find the model ${m || GROK_MODEL}. Set the XAI_MODEL secret.`);
  if (!res.ok) throw fail(502, `Grok error ${res.status}. Try again.`);
  const text = ((j?.output ?? []) as any[]).filter((o) => o?.type === "message").flatMap((o) => o.content ?? []).map((c) => c?.text ?? "").join("").trim();
  if (!text) throw fail(502, "Grok didn't send an answer. Try again.");
  return { data: JSON.parse(text), model: String(j?.model ?? m ?? GROK_MODEL) };
}
async function withGrok(p: string, m?: string): Promise<{ recipe: Recipe; model: string }> {
  const out = await grokJSON(SYSTEM, p, "bitrecipe_recipe", RECIPE_SCHEMA, 16000, 110_000, m);
  return { recipe: normalize(out.data), model: out.model };
}

// Fill anything a less strict engine left out, so the app always gets a valid recipe.
function normalize(x: Record<string, unknown>): Recipe {
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const r = x as Record<string, any>;
  r.title = String(r.title || "AI recipe");
  r.servings = Number.isInteger(r.servings) && r.servings > 0 ? r.servings : 4;
  r.servingsLabel = String(r.servingsLabel || "servings");
  r.time = { active: Number(r.time?.active) || 0, total: Number(r.time?.total) || 0 };
  r.equipment = arr(r.equipment).map(String);
  r.lanes = arr(r.lanes).filter((l: any) => ["A", "B", "C"].includes(l?.id)).map((l: any) => ({ id: l.id, name: String(l.name || `Track ${l.id}`) }));
  if (!r.lanes.length) r.lanes = [{ id: "A", name: "Main" }];
  r.ingredients = arr(r.ingredients).filter((i: any) => i?.item).map((i: any, k: number) => ({
    id: String(i.id || `i${k}`), qty: typeof i.qty === "number" ? i.qty : null, qty2: typeof i.qty2 === "number" ? i.qty2 : null,
    unit: UNITS.includes(i.unit) ? i.unit : "", item: String(i.item), prep: String(i.prep || ""), loose: i.loose ? String(i.loose) : null,
  }));
  r.steps = arr(r.steps).filter((s: any) => s?.text).map((s: any) => ({
    lane: ["A", "B", "C"].includes(s.lane) ? s.lane : "A", text: String(s.text), merges: arr(s.merges).filter((m: any) => ["A", "B", "C"].includes(m)),
    timer: s.timer && Number(s.timer.min) > 0 ? { min: Math.round(Number(s.timer.min)), label: String(s.timer.label || "Timer") } : null, wait: !!s.wait,
  }));
  r.tips = arr(r.tips).map(String).slice(0, 3);
  if (/^not a recipe$/i.test(r.title.trim())) throw fail(422, "That doesn't look like a recipe. Try a clearer photo, or paste the whole recipe text.");
  if (!r.ingredients.length || !r.steps.length) throw fail(502, "The AI chef sent an incomplete recipe. Try again.");
  return r as Recipe;
}

// Models this Gemini key can call (generateContent), newest first.
let gmCache: { at: number; all: string[]; pick: string; ranked: string[] } | null = null;
async function geminiModels(): Promise<{ all: string[]; pick: string; ranked: string[] }> {
  if (gmCache && Date.now() - gmCache.at < 6 * 3600_000) return gmCache;
  let all: string[] = [];
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY")! }, signal: AbortSignal.timeout(15_000),
    });
    const list = ((await res.json())?.models ?? []) as { name: string; supportedGenerationMethods?: string[] }[];
    all = list.filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => m.name.replace(/^models\//, ""));
  } catch { /* fall back below */ }
  const ver = (id: string) => (id.match(/(\d+(?:\.\d+)?)/)?.[1] ?? "0").split(".").map(Number);
  const newer = (a: string, b: string) => { const x = ver(a), y = ver(b); return (y[0] - x[0]) || ((y[1] ?? 0) - (x[1] ?? 0)); };
  const usable = all.filter((id) => /^gemini-/.test(id) && !/(preview|exp|image|tts|audio|live|embedding|vision|thinking|robotics|computer)/i.test(id));
  const flash = usable.filter((id) => /flash/.test(id) && !/lite/.test(id)).sort(newer);
  const ranked = GEMINI_MODEL ? [GEMINI_MODEL] : [...new Set([...flash, ...usable.filter((id) => /flash/.test(id)).sort(newer), ...usable.sort(newer)])];
  if (!ranked.length) ranked.push(GEMINI_FALLBACK);
  gmCache = { at: Date.now(), all, pick: ranked[0], ranked };
  return gmCache;
}

async function withGemini(prompt: string, m?: string, images: Img[] = []): Promise<{ recipe: Recipe; model: string }> {
  if (m) return geminiWith(m, prompt, images);
  const ranked = (await geminiModels()).ranked.slice(0, 3);
  let last: unknown;
  for (const model of ranked) {
    try { return await geminiWith(model, prompt, images); } catch (e) {
      last = e;
      if (!/isn't available/.test((e as Error).message)) throw e; // only a missing model moves on
    }
  }
  throw last;
}

// Newer Gemini models "think" before answering, which can take minutes on a full
// recipe. Keep it short: thinkingLevel for Gemini 3+, thinkingBudget for 2.x Flash.
function geminiThinking(model: string): Record<string, unknown> | null {
  const v = Number(model.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  if (v >= 3) return { thinkingLevel: "low" };
  if (v >= 2.5 && /flash/.test(model)) return { thinkingBudget: 0 };
  return null;
}

async function geminiWith(model: string, prompt: string, images: Img[] = []): Promise<{ recipe: Recipe; model: string }> {
  let thinking = geminiThinking(model);
  const call = async (strictSchema: boolean) => {
    const system = strictSchema ? SYSTEM : `${SYSTEM}\n\nReply with only a JSON object matching this JSON Schema:\n${JSON.stringify(RECIPE_SCHEMA)}`;
    try {
      return await fetch(GEMINI_URL(model), {
        method: "POST",
        headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY")!, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text: prompt }] }],
          generationConfig: {
            maxOutputTokens: 16000,
            ...(thinking ? { thinkingConfig: thinking } : {}),
            responseMimeType: "application/json",
            ...(strictSchema ? { responseJsonSchema: RECIPE_SCHEMA } : {}),
          },
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (e) {
      throw fail(504, (e as Error)?.name === "TimeoutError" ? `Gemini (${model}) took too long and was stopped. Try another engine.` : "Couldn't reach Gemini. Try again.");
    }
  };
  let res = await call(true);
  let json = await res.json().catch(() => null);
  // A model that doesn't know the thinking setting: ask again without it.
  if (res.status === 400 && thinking && /thinking/i.test(JSON.stringify(json ?? ""))) {
    thinking = null;
    res = await call(true);
    json = await res.json().catch(() => null);
  }
  // If this model won't take the schema field, ask again with the schema in the instructions.
  if (res.status === 400 && /schema|unknown name|invalid json payload/i.test(JSON.stringify(json ?? ""))) {
    res = await call(false);
    json = await res.json().catch(() => null);
  }
  if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(JSON.stringify(json ?? "")))) {
    throw fail(503, "Gemini isn't connected yet (GEMINI_API_KEY secret missing or wrong).");
  }
  if (res.status === 404) throw fail(502, `Gemini model ${model} isn't available to this key. Run "Check engines" to see which are.`);
  if (res.status === 429) throw fail(429, "Gemini is busy. Try again in a minute, or switch engines.");
  if (!res.ok) throw fail(502, `Gemini error ${res.status}. Try again.`);
  if (json?.promptFeedback?.blockReason) throw fail(422, "The AI chef can't help with that one. Try asking for a different dish.");
  const cand = json?.candidates?.[0];
  if (cand?.finishReason === "MAX_TOKENS") throw fail(502, "That recipe came out too long. Try something a bit simpler.");
  if (["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(cand?.finishReason)) {
    throw fail(422, "The AI chef can't help with that one. Try asking for a different dish.");
  }
  const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
  if (!text) throw fail(502, "Gemini didn't send a recipe. Try again.");
  const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, "");
  return { recipe: normalize(JSON.parse(cleaned)), model: json?.modelVersion ?? model };
}

const ENGINES = {
  claude: { key: "ANTHROPIC_API_KEY", run: withClaude },
  gemini: { key: "GEMINI_API_KEY", run: withGemini },
  grok: { key: "XAI_API_KEY", run: withGrok },
  groq: { key: "GROQ_API_KEY", run: withGroq },
  cerebras: { key: "CEREBRAS_API_KEY", run: withCerebras },
  openrouter: { key: "OPENROUTER_API_KEY", run: withOpenRouter },
} as const;
const ORDER = ["gemini", "groq", "openrouter", "grok", "cerebras", "claude"] as const;
// Where a failed request goes next (only engines that have a key are used).
const BACKUP: Partial<Record<string, Engine[]>> = { gemini: ["groq", "openrouter"], groq: ["gemini", "openrouter"] };
type Engine = typeof ORDER[number];
const configured = () => Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, !!Deno.env.get(v.key)]));

// Text-generation models each engine offers this account, best guesses first.
const CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
const SKIP = /(whisper|tts|speech|audio|guard|embed|image|vision|moderation|transcri|realtime|rerank|ocr)/i;
async function listCompat(url: string, key: string): Promise<string[]> {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${Deno.env.get(key)}` }, signal: AbortSignal.timeout(15_000) });
    const data = ((await res.json())?.data ?? []) as { id: string; active?: boolean }[];
    return data.filter((m) => m.active !== false && !SKIP.test(m.id)).map((m) => m.id);
  } catch { return []; }
}
async function modelsFor(engine: Engine): Promise<string[]> {
  if (engine === "claude") return CLAUDE_MODELS;
  if (engine === "gemini") return (await geminiModels()).ranked;
  if (engine === "openrouter") return await openRouterModels();
  if (engine === "grok") return [...new Set([GROK_MODEL, "grok-4.7", "grok-4.6", "grok-4.5"])];
  const [current, url, key] = engine === "groq"
    ? [GROQ_MODEL, "https://api.groq.com/openai/v1/models", "GROQ_API_KEY"]
    : [CEREBRAS_MODEL, "https://api.cerebras.ai/v1/models", "CEREBRAS_API_KEY"];
  const all = await listCompat(url, key);
  // the default first, then bigger / gpt-oss / llama / qwen style chat models
  const rank = (id: string) => (id === current ? -10 : 0) - (/120b|70b|235b|405b|large|super/i.test(id) ? 3 : 0) - (/gpt-oss|llama|qwen|kimi|deepseek|mistral|gemma/i.test(id) ? 1 : 0);
  return [...new Set([current, ...all.sort((a, b) => rank(a) - rank(b))])];
}
const MODEL_ID = /^[\w.\-/:@]{1,120}$/;

// Try one model with the tiny test recipe.
async function testModel(engine: Engine, model: string | undefined, test: string, capMs = 60_000) {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { recipe, model: used } = await Promise.race([
      ENGINES[engine].run(test, model),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(fail(504, `No answer within ${Math.round(capMs / 1000)} seconds`)), capMs); }),
    ]).finally(() => clearTimeout(timer));
    return { ok: true, ms: Date.now() - t0, model: used, title: (recipe as { title?: string }).title };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, model, error: (err as Error).message };
  }
}

// Run one engine with a time cap; never throws.
async function testLike(engine: Engine, model: string | undefined, prompt: string, capMs: number, images: Img[] = []) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { recipe, model: used } = await Promise.race([
      (ENGINES[engine].run as (p: string, m?: string, i?: Img[]) => Promise<{ recipe: Recipe; model: string }>)(prompt, model, images),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(fail(504, `${engine} took too long.`)), Math.max(5_000, capMs)); }),
    ]).finally(() => clearTimeout(timer));
    return { ok: true as const, recipe, model: used };
  } catch (err) {
    return { ok: false as const, err, error: (err as Error).message, status: (err as { status?: number }).status };
  }
}

// Short log line per request (engine, model, result, time). Never the prompt.
const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ fn: "bitrecipe-ai", ...o }));

// "Check engines": a tiny real recipe through each configured engine, in parallel.
async function checkEngines(chosen: Partial<Record<Engine, string>> = {}): Promise<Record<string, unknown>> {
  const avail = configured();
  const test = buildPrompt({ prompt: "plain buttered toast", servings: 1, units: "metric" });
  const out: Record<string, unknown> = {};
  await Promise.all(ORDER.map(async (e) => {
    if (!avail[e]) { out[e] = { set: false }; return; }
    const [r, models] = await Promise.all([testModel(e, chosen[e], test), modelsFor(e).catch(() => [])]);
    out[e] = { set: true, ...r, models: models.slice(0, 40) };
    log({ check: e, ok: r.ok, ms: r.ms, model: r.model, error: r.error });
  }));
  if (avail.gemini) {
    const g = await geminiModels().catch(() => null);
    out.geminiModels = { using: g?.pick, available: (g?.all ?? []).filter((id) => /^gemini-/.test(id)).slice(0, 40) };
  }
  if (avail.openrouter) out.openrouterModels = { trying: (await openRouterModels().catch(() => [])).slice(0, 3) };
  return out;
}

async function isUser(auth: string): Promise<boolean> {
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: auth },
  }).catch(() => null);
  return !!res?.ok;
}


// ---------- small helpers: swaps, nutrition, meal plans ----------
// Short JSON answers from the fastest engine that's set up (Groq first, then
// Gemini, OpenRouter, Cerebras). They don't use the daily recipe allowance.
const strictObj = (props: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(props), properties: props });
const SWAP_SCHEMA = strictObj({
  swaps: { type: "array", items: strictObj({ qty: NUM_OR_NULL, unit: { type: "string", enum: UNITS }, item: { type: "string" }, prep: { type: "string" }, note: { type: "string" } }) },
});
const NUTRITION_SCHEMA = strictObj({
  calories: { type: "number" }, protein: { type: "number" }, carbs: { type: "number" }, fat: { type: "number" },
  fiber: { type: "number" }, sugar: { type: "number" }, sodium: { type: "number" }, note: { type: "string" },
});
const IDEAS_SCHEMA = strictObj({
  ideas: { type: "array", items: strictObj({ title: { type: "string" }, desc: { type: "string" }, minutes: { type: "integer" }, tags: { type: "array", items: { type: "string" } } }) },
});
const PLAN_SCHEMA = strictObj({
  days: { type: "array", items: strictObj({ day: { type: "integer" }, recipeId: { type: "string" }, why: { type: "string" } }) },
});

// Budget dinners: a few dishes that share ingredients.
const DINNERS_SCHEMA = strictObj({
  dinners: { type: "array", items: strictObj({
    title: { type: "string" }, desc: { type: "string", description: "one sentence, max 20 words" }, minutes: { type: "integer" },
    method: { type: "string", description: "main equipment, from the cook's list if they gave one" },
    covers: { type: "string", description: "the craving this dinner answers, copied exactly, or empty" },
    vegetarian: { type: "boolean" },
    ingredients: { type: "array", items: strictObj({
      item: { type: "string", description: "plain shop name, singular for counted things: ground beef, onion, corn tortilla" },
      qty: NUM_OR_NULL, unit: { type: "string", enum: UNITS },
      guess: { ...NUM_OR_NULL, description: "rough Canadian dollar price of the one normal pack you'd buy, or null" },
    }) },
  }) },
});
// Prices read from a flyer, shelf label, receipt or a shop's app.
const PRICES_SCHEMA = strictObj({
  store: { type: "string", description: "shop name if it's shown, else empty" },
  prices: { type: "array", items: strictObj({
    item: { type: "string", description: "matching item from the shopping list, copied exactly, or a plain name if none matches" },
    product: { type: "string", description: "product name as printed" },
    price: { type: "number", description: "dollars for one pack, or per kg when by_weight" },
    size: NUM_OR_NULL, unit: { type: "string", enum: UNITS },
    by_weight: { type: "boolean", description: "true only when the price is per kg" },
  }) },
});

// ---------- shop prices ----------
// Flipp's public flyer search: this week's flyers from most Canadian shops, plus
// Walmart's online prices. It's open but unofficial, so it may change: go easy
// (few at a time, remembered for hours) and cope when it says no. Only the first
// 3 characters of the postal code are ever sent; the rest is filler.
const FLYER_URL = "https://backflipp.wishabi.com/flipp/items/search";
type Offer = { shop: string; product: string; price: number; size: number | null; unit: string; kg: boolean; until: string; online: boolean; note: string };
type Shop = { id: string; name: string };
const plainText = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, " ").trim();
const flyerCache = new Map<string, { at: number; rows: Record<string, any>[] }>();
async function flyerSearch(q: string, area: string): Promise<Record<string, any>[]> {
  const key = `${area}|${plainText(q)}`, hit = flyerCache.get(key);
  if (hit && Date.now() - hit.at < 4 * 3600_000) return hit.rows;
  const res = await fetch(`${FLYER_URL}?locale=en-ca&postal_code=${area}9Z9&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw fail(502, `The flyer search answered ${res.status}.`);
  const j = await res.json();
  const rows = [...(j?.items ?? []).map((x: any) => ({ ...x, shopName: x.merchant_name })), ...(j?.ecom_items ?? []).map((x: any) => ({ ...x, shopName: x.merchant, online: true }))]
    .map((x: any) => ({ shopName: x.shopName, name: x.name, price: x.current_price, pre: x.pre_price_text, post: x.post_price_text, from: x.valid_from, until: x.valid_to, online: !!x.online }));
  if (flyerCache.size > 400) flyerCache.clear();
  flyerCache.set(key, { at: Date.now(), rows });
  return rows;
}
const foodOnly = (item: string) => plainText(item).replace(/(?<=\S )(cloves?|leaves|sprigs?|stalks?|florets?|pieces|fillets?|bulbs?|heads?)\b/g, "").replace(/\s+/g, " ").trim(); // "garlic cloves" -> "garlic"
const headWord = (item: string) => (foodOnly(item).split(" ").pop() ?? "").replace(/(oes|ies|s)$/, (m) => (m === "oes" ? "o" : ""));
// "LEAN GROUND BEEF, 2x450 G" -> 900 g. For "A, 2 LB or B, 3 LB" use the part that names the item.
function packSize(name: string, item: string): { size: number | null; unit: string } {
  const re = /(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)(?:\s*[-\/]\s*(\d+(?:\.\d+)?))?\s*(kg|g|lbs?|oz|ml|l)\b/i;
  const parts = name.split(/\s+or\s+/i), head = headWord(item);
  const part = parts.length > 1 ? parts.find((x) => plainText(x).includes(head) && re.test(x)) ?? name : name;
  const m = part.match(re);
  // "200-240 g" is a range, so count on the small one. "8/125g" is a case of 8, sold singly.
  if (m) return { size: Number(m[1] ?? 1) * Number(Number(m[3]) > 3 * Number(m[2]) ? m[3] : m[2]), unit: m[4].toLowerCase().replace("lbs", "lb") };
  const n = part.match(/pack of (\d+)|\b(\d+)[ -]?(?:pack|pk|ct|count|eggs)\b/i);
  return n ? { size: Number(n[1] ?? n[2]), unit: "" } : { size: null, unit: "" };
}
function toOffer(x: Record<string, any>, shops: Shop[], item: string): Offer | null {
  const m = plainText(x.shopName), shop = shops.find((s) => m && (` ${m} `).includes(` ${plainText(s.name)} `));
  let price = Number(x.price);
  if (!shop || !(price > 0) || price > 500 || !x.name) return null;
  if (x.until && Date.parse(x.until) < Date.now()) return null;
  const starts = x.from ? Date.parse(x.from) : 0;
  if (starts > Date.now() + 3 * 86400_000) return null; // too far off to plan around
  const many = String(x.pre ?? "").match(/(\d+)\s*(?:for|\/)/i);
  if (many && Number(many[1]) > 1) price /= Number(many[1]);
  const post = String(x.post ?? "").trim();
  let kg = false;
  if (/^\/?\s*(per\s*)?lb\b/i.test(post)) { price *= 2.20462; kg = true; }
  else if (/^\/?\s*(per\s*)?kg\b/i.test(post)) kg = true;
  else if (/^\/?\s*(per\s*)?100\s*g\b/i.test(post)) { price *= 10; kg = true; }
  const name = String(x.name).replace(/\s+/g, " ").trim();
  return { shop: shop.id, product: name.slice(0, 100), price: Math.round(price * 100) / 100, ...(kg ? { size: null, unit: "" } : packSize(name, item)), kg, until: x.until ?? "", online: !!x.online, note: [starts > Date.now() + 12 * 3600_000 ? `starts ${String(x.from).slice(0, 10)}` : "", /limit|member|pay/i.test(post) ? post.slice(0, 40).toLowerCase() : ""].filter(Boolean).join(", ") };
}
// Look up several foods, four at a time.
async function offersFor(items: string[], area: string, shops: Shop[]): Promise<Offer[][]> {
  const out: Offer[][] = items.map(() => []);
  let next = 0, failed = 0;
  const one = async (i: number) => {
    const item = items[i], head = headWord(item);
    const read = async (q: string) => (await flyerSearch(q, area)).filter((x) => plainText(x.name).includes(head)).map((x) => toOffer(x, shops, item)).filter((x): x is Offer => !!x);
    try {
      let got = await read(foodOnly(item));
      if (foodOnly(item).includes(" ") && shops.some((s) => !got.some((g) => g.shop === s.id))) got = [...got, ...(await read(head)).filter((g) => !got.some((x) => x.product === g.product && x.shop === g.shop))];
      const seen: Record<string, number> = {}, names = new Set<string>();
      out[i] = got.filter((g) => { const k = `${g.shop}${g.online}`, n = `${g.shop}${plainText(g.product)}`; if (names.has(n) || (seen[k] ?? 0) >= 8) return false; names.add(n); seen[k] = (seen[k] ?? 0) + 1; return true; });
    } catch (e) { failed++; log({ flyer: false, error: (e as Error).message.slice(0, 120) }); }
  };
  await Promise.all([0, 1, 2, 3].map(async () => { while (next < items.length) await one(next++); }));
  if (failed && failed === items.length) throw fail(502, "Couldn't reach the flyer prices just now. Try again in a few minutes, or type prices in.");
  return out;
}
const MATCH_SCHEMA = strictObj({ matches: { type: "array", items: strictObj({ food: { type: "integer" }, offers: { type: "array", items: { type: "integer" } } }) } });
function shopArgs(body: Record<string, unknown>) {
  const area = String(body.area ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  if (!/^[A-Z]\d[A-Z]$/.test(area)) throw fail(400, "Add the first 3 characters of your postal code, like T5J.");
  const shops = (Array.isArray(body.shops) ? body.shops : []).slice(0, 12).map((x) => ({ id: String((x as Shop)?.id ?? "").slice(0, 40), name: String((x as Shop)?.name ?? "").slice(0, 40) })).filter((x) => x.id && plainText(x.name));
  const items = [...new Set((Array.isArray(body.items) ? body.items : []).map((x) => String(x).trim().slice(0, 60)).filter((x) => headWord(x)))].slice(0, 20);
  if (!shops.length || !items.length) throw fail(400, "Nothing to look up.");
  return { area, shops, items };
}

const PLATE_SCHEMA = strictObj({
  note: { type: "string" },
  parts: { type: "array", items: strictObj({ food: { type: "string" }, how: { type: "string" }, kind: { type: "string", enum: ["main", "side", "dip"] } }) },
  steps: { type: "array", items: strictObj({ n: { type: "integer" }, do: { type: "string" } }) },
  extras: { type: "array", items: { type: "string" } },
});
const PLATE_SYSTEM = `You help a home cook serve the family's dinner to one person who needs their food a certain way, so everyone eats together. Make their plate out of this recipe. It is not a separate meal and not a lesser one.
- "parts": what goes in each section of a divided plate, 2 to 4 of them: one "main", then sides, and a "dip" if there is a sauce to offer in its own pot. "food" is a short name ("Grilled chicken strips"). "how" says how it's cooked and served, at most 15 words.
- Season the meat with the recipe's own flavours as a dry rub or marinade that cooks dry, unless they want it plain. Flavour is good; wetness and mixing may not be.
- "steps": the moments the cook must do something different, 1 to 4. n is the recipe step to do it BEFORE, using the step numbers given; use the last step number plus 1 for something done at the very end. The key one is taking their portion out before foods are combined or sauced. Say how much, for one person, and how to finish it. One or two plain sentences each.
- Everything set aside must still be cooked through: say how to tell. Never put raw and cooked food together.
- "extras": only things the recipe doesn't already have, at most 2, simple and from the foods they like, written as shopping items ("1 cucumber"). Usually leave it empty.
- Vegetables and sides should follow their texture needs, such as raw or roasted crisp instead of steamed or stir-fried. If a part of the dish can't work for them, leave it off without fuss.
- "note": one friendly sentence to the cook about how the plate works. Never comment on the person, their eating or nutrition, never suggest hiding foods, and never push new foods.
- ALLERGIES are absolute: not on the plate, not in the dip, and not from a shared pan.`;

// ---------- the second check ----------
// Another AI reads a new recipe and sends back small fixes. Code applies each one
// only if the recipe still adds up afterwards, so a bad fix can't break it.
const CHECK_SCHEMA = strictObj({
  ingredients: { type: "array", items: strictObj({ id: { type: "string" }, qty: NUM_OR_NULL, qty2: NUM_OR_NULL, unit: { type: "string", enum: UNITS }, item: { type: "string" }, prep: { type: "string" }, loose: STR_OR_NULL, why: { type: "string" } }) },
  steps: { type: "array", items: strictObj({ n: { type: "integer" }, action: { type: "string", enum: ["replace", "after"] }, lane: LANE, text: { type: "string" }, timer_min: { anyOf: [{ type: "integer" }, { type: "null" }] }, timer_label: { type: "string" }, wait: { type: "boolean" }, why: { type: "string" } }) },
});
const CHECK_SYSTEM = `You are an experienced test-kitchen cook checking another cook's recipe before a family makes it. Fix only what would make it bland, wrong or unsafe. If it's already good, send empty lists: don't change things for the sake of it.
Check, in this order:
1. Safety: meat, poultry, fish, eggs and rice cooked and held safely, with a clear doneness sign or temperature.
2. Amounts: salt, spices, liquid, leavening and fat are right for the servings.
3. Times and heat are realistic, and browning is given enough time.
4. Flavour: enough seasoning, in layers, something bright to balance, and a taste-and-adjust moment. Keep it true to the dish.
5. Steps are in a sensible order with nothing missing.
How to answer:
- "ingredients": ones to change (same id, with the full corrected amount) or add (a new short id, at most 3, ordinary supermarket items).
- "steps": action "replace" rewrites step n; "after" adds a new step after step n. At most 5 in total. Steps name ingredients as {id} tokens, which the app shows with the amount and name. When replacing a step, keep every {id} token that was in it. A new ingredient must appear as {its id} in exactly one replaced or added step.
- "why": one short plain sentence the cook will read, such as "Doubled the cumin so 6 servings aren't bland."
- timer_min is whole minutes, or null to leave the timer as it is.
- Never add anything that breaks the diet or allergy notes.`;
const TOKEN = /\{([\w-]+)(?:\*([\d.]+))?\}/g;
function applyCheck(orig: Record<string, any>, fix: Record<string, any>, noNew: boolean): { recipe: Recipe; changes: string[] } {
  const r = structuredClone(orig), changes: string[] = [];
  const nameOf = new Map<string, string>(r.ingredients.map((i: any) => [i.id, i.item]));
  const say = (w: unknown) => { const t = String(w ?? "").replace(/\s+/g, " ").trim().slice(0, 160); if (t && !changes.includes(t)) changes.push(t); };
  const sums = (text: string) => { const m: Record<string, number> = {}; for (const [, id, f] of text.matchAll(TOKEN)) m[id] = (m[id] ?? 0) + Number(f ?? 1); return m; };
  const fresh = new Map<string, { ing: any; why: unknown }>();
  for (const i of (Array.isArray(fix.ingredients) ? fix.ingredients : []).slice(0, 12)) {
    const id = String(i?.id ?? "").replace(/[^\w-]/g, ""), old = r.ingredients.find((x: any) => x.id === id);
    const qty = typeof i?.qty === "number" && i.qty > 0 ? i.qty : null, unit = UNITS.includes(i?.unit) ? i.unit : "";
    if (!id || (qty === null && !i.loose)) continue;
    if (old) { // the amount can change, never what the ingredient is
      const qty2 = typeof i.qty2 === "number" && qty !== null && i.qty2 > qty ? i.qty2 : null;
      if (old.qty === qty && old.unit === unit && old.qty2 === qty2) continue;
      Object.assign(old, { qty, qty2, unit, loose: qty === null ? String(i.loose).slice(0, 40) : null }); say(i.why);
    } else if (!noNew && i.item && fresh.size < 3) fresh.set(id, { ing: { id, qty, qty2: null, unit, item: String(i.item).slice(0, 60), prep: String(i.prep || "").slice(0, 60), loose: qty === null ? String(i.loose).slice(0, 40) : null }, why: i.why });
  }
  const added = new Set<string>(), lanes = new Set(r.lanes.map((l: any) => l.id)), count = r.steps.length, after: [number, any][] = [];
  for (const e of (Array.isArray(fix.steps) ? fix.steps : []).slice(0, 6)) {
    const k = Number(e?.n) - 1, old = r.steps[k];
    if (!old || k >= count || !String(e.text ?? "").trim()) continue;
    const before = e.action === "replace" ? sums(old.text) : {}, mine: string[] = [];
    // an ingredient this step doesn't own is written as a plain word, so amounts aren't counted twice
    const text = String(e.text).slice(0, 700).replace(TOKEN, (all, id) => {
      if (id in before) return all;
      if (fresh.has(id) && !added.has(id) && !mine.includes(id)) { mine.push(id); return `{${id}}`; }
      return fresh.get(id)?.ing.item ?? nameOf.get(id) ?? id;
    });
    const now = sums(text);
    if (Object.entries(before).some(([id, f]) => Math.abs((now[id] ?? 0) - f) > 0.02)) continue; // it lost or doubled something
    const timer = Number(e.timer_min) > 0 && Number(e.timer_min) < 2880 ? { min: Math.round(Number(e.timer_min)), label: String(e.timer_label || old.timer?.label || "Timer").slice(0, 40) } : null;
    if (e.action === "replace") {
      if (text === old.text && (!timer || timer.min === old.timer?.min)) continue;
      Object.assign(old, { text, timer: timer ?? old.timer, wait: !!e.wait });
    } else after.push([k, { lane: lanes.has(e.lane) ? e.lane : old.lane, text, merges: [], timer, wait: !!e.wait }]);
    for (const id of mine) { added.add(id); r.ingredients.push(fresh.get(id)!.ing); say(fresh.get(id)!.why); }
    say(e.why);
  }
  for (const [k, s] of after.reverse().sort((a, b) => b[0] - a[0])) r.steps.splice(k + 1, 0, s);
  return { recipe: tidy(normalize(r)), changes: changes.slice(0, 6) };
}

type Ask = { order?: readonly Engine[]; tokens?: number; capMs?: number; images?: Img[] };
async function askCompat(engine: "groq" | "cerebras" | "openrouter", system: string, user: string, schema: Record<string, unknown>, opt: Ask = {}) {
  const [url, key, first] = engine === "groq" ? [GROQ_URL, "GROQ_API_KEY", GROQ_MODEL]
    : engine === "cerebras" ? ["https://api.cerebras.ai/v1/chat/completions", "CEREBRAS_API_KEY", CEREBRAS_MODEL]
    : ["https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY", (await openRouterModels())[0]];
  // only a free model that can see may read photos
  const model = opt.images?.length ? (await openRouterModels()).find((id) => /-vl|vision|gemma-3|llama-4/i.test(id)) : first;
  if (!model) throw fail(502, "OpenRouter has no free model that reads photos");
  const content = opt.images?.length ? [...opt.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } })), { type: "text", text: user }] : user;
  const call = (strict: boolean) => fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get(key)}`, "Content-Type": "application/json", ...(engine === "openrouter" ? { "X-Title": "bitrecipe" } : {}) },
    body: JSON.stringify({
      model, [engine === "openrouter" ? "max_tokens" : "max_completion_tokens"]: engine === "groq" ? Math.min(opt.tokens ?? 4000, 4000) : opt.tokens ?? 4000,
      messages: [{ role: "system", content: strict ? system : `${system}\n\nReply with only JSON matching this schema:\n${JSON.stringify(schema)}` }, { role: "user", content }],
      response_format: strict ? { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } : { type: "json_object" },
    }),
    signal: AbortSignal.timeout(opt.capMs ?? 40_000),
  });
  let res = await call(true);
  if (res.status === 400 || res.status === 422) res = await call(false);
  if (!res.ok) throw fail(502, `${engine} error ${res.status}`);
  const j = await res.json();
  const text = String(j?.choices?.[0]?.message?.content ?? "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  return { data: JSON.parse(text), engine, model: j?.model ?? model };
}

async function askGemini(system: string, user: string, schema: Record<string, unknown>, opt: Ask = {}) {
  let last: unknown;
  for (const model of (await geminiModels()).ranked.slice(0, 2)) {
    const thinking = geminiThinking(model);
    const res = await fetch(GEMINI_URL(model), {
      method: "POST",
      headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY")!, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [...(opt.images ?? []).map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text: user }] }],
        generationConfig: { maxOutputTokens: opt.tokens ?? 4000, responseMimeType: "application/json", responseJsonSchema: schema, ...(thinking ? { thinkingConfig: thinking } : {}) },
      }),
      signal: AbortSignal.timeout(opt.capMs ?? 40_000),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) { last = fail(502, `gemini error ${res.status}`); if (res.status === 404 || res.status === 400) continue; throw last; }
    const text = (j?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    return { data: JSON.parse(text), engine: "gemini", model: j?.modelVersion ?? model };
  }
  throw last ?? fail(502, "gemini had no model");
}

async function askJSON(system: string, user: string, schema: Record<string, unknown>, opt: Ask = {}) {
  const avail = configured();
  const errors: string[] = [];
  const t0 = Date.now();
  for (const e of opt.order ?? (["groq", "gemini", "openrouter", "grok", "cerebras"] as const)) {
    if (!avail[e] || e === "claude" || (opt.images?.length && e !== "gemini" && e !== "openrouter")) continue;
    const left = 125_000 - (Date.now() - t0); // stay inside the server's 150 s limit
    if (left < 10_000) break;
    const o = { ...opt, capMs: Math.min(opt.capMs ?? 40_000, left) };
    try {
      if (e === "gemini") return await askGemini(system, user, schema, o);
      if (e === "grok") return { ...(await grokJSON(system, user, "answer", schema, o.tokens ?? 4000, o.capMs)), engine: "grok" };
      return await askCompat(e, system, user, schema, o);
    } catch (err) { errors.push(`${e}: ${(err as Error).message}`); log({ helper: e, ok: false, error: (err as Error).message.slice(0, 160) }); }
  }
  throw fail(502, errors.length ? `The AI helpers are busy right now. Try again in a minute. (${errors.join("; ")})` : "No AI engine is set up on the server.");
}

const recipeText = (r: Record<string, unknown>) => JSON.stringify(r).slice(0, 9000);

async function helperTask(body: Record<string, unknown>) {
  const task = body.task;
  if (task === "swap") {
    const r = (body.recipe ?? {}) as Record<string, unknown>;
    const out = await askJSON(
      "You are a practical home-cooking assistant. Suggest 2 or 3 ingredient substitutes a home cook is likely to have. Give amounts that replace the original amount in this recipe, a short prep note if needed, and a one-sentence note on how it changes the dish. Respect any diet notes.",
      `Recipe: ${recipeText({ title: r.title, ingredients: r.ingredients })}\nReplace this ingredient: ${String(body.ingredient ?? "").slice(0, 200)}\nDiet / avoid: ${String(body.diet ?? "").slice(0, 200) || "none"}`,
      SWAP_SCHEMA);
    const swaps = ((out.data as { swaps?: unknown[] }).swaps ?? []).slice(0, 3).map((x) => {
      const w = x as Record<string, unknown>;
      return { qty: typeof w.qty === "number" ? w.qty : null, unit: UNITS.includes(String(w.unit)) ? String(w.unit) : "", item: String(w.item || ""), prep: String(w.prep || ""), note: String(w.note || "") };
    }).filter((w) => w.item);
    return { swaps, engine: out.engine, model: out.model };
  }
  if (task === "plate") {
    const r = normalize(structuredClone((body.recipe ?? {}) as Record<string, unknown>)) as unknown as Record<string, any>;
    const names = new Map(r.ingredients.map((i: any) => [i.id, i.item]));
    const text = [`${r.title} (serves ${r.servings})`, "Ingredients:", ...r.ingredients.map((i: any) => `- ${i.qty ?? ""} ${i.unit} ${i.item}${i.prep ? `, ${i.prep}` : ""}`.replace(/\s+/g, " ")), "Steps:", ...r.steps.map((s: any, k: number) => `${k + 1}. ${s.text.replace(TOKEN, (_: string, id: string) => names.get(id) ?? id)}`)].join("\n").slice(0, 9000);
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => String(x).slice(0, 160)).filter(Boolean);
    const well = list(body.well, 8), badly = list(body.badly, 6), avoid = list(body.avoid, 4);
    const out = await askJSON(PLATE_SYSTEM,
      `Their needs:\n${needsText(needsOf(body.person)) || "Foods kept apart."}${well.length ? `\nPlates that went well: ${well.join("; ")}` : ""}${badly.length ? `\nPlates that didn't: ${badly.join("; ")}` : ""}${avoid.length ? `\nDo it differently from: ${avoid.join("; ")}` : ""}\n\nThe family's recipe:\n${text}`,
      PLATE_SCHEMA, { order: ["gemini", "groq", "openrouter"], tokens: 3000, capMs: 35_000 });
    const d = out.data as Record<string, any>, tidyText = (v: unknown, n: number) => String(v ?? "").replace(/[{}]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
    const parts = (Array.isArray(d.parts) ? d.parts : []).map((x: any) => ({ food: tidyText(x?.food, 50), how: tidyText(x?.how, 140), kind: ["main", "side", "dip"].includes(x?.kind) ? x.kind : "side" })).filter((x: any) => x.food).slice(0, 4);
    if (!parts.length) throw fail(502, "The plate came back empty. Try again.");
    parts.sort((a: any, b: any) => ["main", "side", "dip"].indexOf(a.kind) - ["main", "side", "dip"].indexOf(b.kind));
    const steps = (Array.isArray(d.steps) ? d.steps : []).map((x: any) => ({ n: Math.round(Number(x?.n)), do: tidyText(x?.do, 260) })).filter((x: any) => x.do && x.n >= 1).map((x: any) => ({ ...x, n: Math.min(x.n, r.steps.length + 1) })).sort((a: any, b: any) => a.n - b.n).slice(0, 4);
    return { note: tidyText(d.note, 200), parts, steps, extras: list(d.extras, 2).map((x) => tidyText(x, 60)), engine: out.engine, model: out.model };
  }
  if (task === "check") {
    const r = normalize(structuredClone((body.recipe ?? {}) as Record<string, unknown>)) as unknown as Record<string, any>;
    const text = JSON.stringify({ title: r.title, servings: r.servings, time: r.time, tracks: r.lanes, ingredients: r.ingredients, steps: r.steps.map((s: any, k: number) => ({ n: k + 1, lane: s.lane, text: s.text, timer_min: s.timer?.min ?? null, wait: s.wait })) });
    if (text.length > 11_000) throw fail(413, "That recipe is too long for a second check.");
    // a different AI from the one that wrote it goes first
    const order = [...(["groq", "gemini", "openrouter"] as const).filter((e) => e !== body.writer), ...(["groq", "gemini", "openrouter"] as const).filter((e) => e === body.writer)].slice(0, 2);
    const out = await askJSON(CHECK_SYSTEM + (body.noNew === true ? "\n- The shopping is already done: don't add any ingredients." : ""),
      `The cook asked for: ${String(body.prompt ?? "").slice(0, 600)}\nDiet / allergies / avoid: ${String(body.diet ?? "").slice(0, 300) || "none given"}${body.equipment ? `\nEquipment: ${String(body.equipment).slice(0, 120)}` : ""}${asideText(body)}\n\nRecipe:\n${text}`,
      CHECK_SCHEMA, { order, tokens: 3500, capMs: 32_000 });
    const done = applyCheck(r, out.data as Record<string, any>, body.noNew === true);
    return { ...done, engine: out.engine, model: out.model };
  }
  if (task === "nutrition") {
    const r = (body.recipe ?? {}) as Record<string, unknown>;
    const out = await askJSON(
      "You are a nutrition estimator. Estimate nutrition PER SERVING for the recipe, using typical values for each ingredient and the given number of servings. Ingredients without amounts: assume a typical amount. Give calories in kcal; protein, carbs, fat, fiber and sugar in grams; sodium in mg. Round sensibly. In note, say in one short sentence what the estimate assumes.",
      recipeText({ title: r.title, servings: r.servings, ingredients: r.ingredients }),
      NUTRITION_SCHEMA);
    const d = out.data as Record<string, unknown>;
    const n = (k: string) => Math.max(0, Math.round(Number(d[k]) || 0));
    return { nutrition: { calories: n("calories"), protein: n("protein"), carbs: n("carbs"), fat: n("fat"), fiber: n("fiber"), sugar: n("sugar"), sodium: n("sodium"), note: String(d.note || "") }, engine: out.engine, model: out.model };
  }
  if (task === "ideas") {
    // Step 1 of the AI chef: a few dish ideas (title + one-line pitch) to pick from.
    const avoid = (Array.isArray(body.avoid) ? body.avoid : []).slice(0, 20).map((x) => String(x).slice(0, 80));
    const out = await askJSON(
      "You are a creative home-cooking chef. Suggest distinct dishes the cook could make for their request. Give 3 to 5 options: 3 when the request is very specific (one dish), up to 5 when it is open. Make them genuinely different (cuisine, method or main ingredient), and pick dishes with big, clear flavour (a proper sauce, marinade, spice blend, char, herbs or something tangy), never bland versions. Say what makes each one taste good. Each has a short appetising title, a one-sentence description of what it is and why it's good (max 25 words), a realistic total time in minutes, and 1-3 short tags (e.g. vegetarian, one-pan, kid-friendly). Follow the diet, time, equipment and ingredient notes strictly.",
      buildPrompt(body) + asideText(body) + (avoid.length ? `\nAlready suggested (give different ones): ${avoid.join("; ")}` : ""),
      IDEAS_SCHEMA, { order: ["gemini", "groq", "openrouter", "grok", "cerebras"] });
    const ideas = ((out.data as { ideas?: unknown[] }).ideas ?? []).map((x) => x as Record<string, unknown>)
      .filter((x) => x.title).slice(0, 5)
      .map((x) => ({ title: String(x.title).slice(0, 80), desc: String(x.desc || "").slice(0, 220), minutes: Math.max(0, Math.round(Number(x.minutes) || 0)), tags: (Array.isArray(x.tags) ? x.tags : []).slice(0, 3).map((t) => String(t).slice(0, 20)) }));
    if (!ideas.length) throw fail(502, "The AI chef couldn't think of anything. Try rewording it.");
    return { ideas, engine: out.engine, model: out.model };
  }
  if (task === "plan") {
    const list = (Array.isArray(body.recipes) ? body.recipes : []).slice(0, 150) as Record<string, unknown>[];
    const ids = new Set(list.map((x) => String(x.id)));
    const days = (Array.isArray(body.days) ? body.days : []).slice(0, 14).map((x) => String(x).slice(0, 40));
    if (!list.length) throw fail(400, "Save a few recipes first, then the AI can plan with them.");
    const out = await askJSON(
      "You plan home meals. Pick ONE saved recipe for each day listed, using only the recipe ids given. Follow the cook's wishes. Vary proteins and cuisines across the week, avoid repeats unless there are too few recipes, and put quicker meals on busy days. Days are numbered from 0 in the order given. In why, give a 3-8 word reason.",
      `Days to plan: ${days.map((d, i) => `${i}=${d}`).join(", ")}\nWishes: ${String(body.prompt ?? "").slice(0, 400) || "a good, varied week of dinners"}\nSaved recipes (id | title | minutes | tags | main ingredients):\n${list.map((x) => `${x.id} | ${String(x.title).slice(0, 80)} | ${x.minutes ?? "?"} | ${(Array.isArray(x.tags) ? x.tags : []).join(",")} | ${String(x.main ?? "").slice(0, 120)}`).join("\n")}`,
      PLAN_SCHEMA);
    const plan = ((out.data as { days?: unknown[] }).days ?? []).map((x) => x as Record<string, unknown>)
      .filter((x) => ids.has(String(x.recipeId)) && Number.isInteger(x.day) && (x.day as number) >= 0 && (x.day as number) < days.length)
      .map((x) => ({ day: x.day as number, recipeId: String(x.recipeId), why: String(x.why || "").slice(0, 80) }));
    return { plan, engine: out.engine, model: out.model };
  }
  if (task === "dinners") {
    const words = (v: unknown, n: number, len = 80) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => String(x).replace(/\s+/g, " ").trim().slice(0, len)).filter(Boolean);
    const count = Math.min(7, Math.max(1, Math.round(Number(body.count) || 5)));
    const family = Math.min(20, Math.max(1, Math.round(Number(body.family) || 4)));
    const line = (label: string, v: string[]) => (v.length ? `${label}: ${v.join("; ")}` : "");
    const first = ORDER.find((e) => e === body.engine);
    const order = [...new Set([...(first ? [first] : []), ...ORDER])];
    const out = await askJSON(
      `You plan cheap, good home dinners for a Canadian family. Suggest exactly ${count} different dinner${count > 1 ? "s" : ""}, each serving ${family}.
- ALLERGIES are absolute: no ingredient may contain them, not even as an option, sauce, stock or garnish. "Never use" items are also banned.
- Each craving must be answered by at least one dinner; copy the craving into "covers" for that dinner.
- Keep the whole shop under the budget: this matters most after allergies. Whole packs have to be bought, so count pack prices. Reuse ingredients across dinners so packs get finished, and use what's at home first.
- Cheap must still taste great: every dinner needs a clear flavour (a sauce, marinade, spice mix or something tangy) from low-cost seasonings, and those seasonings go in the ingredient list.
- Only use the equipment listed, if any, and mix it across the week.
- List every ingredient with the amount for ${family} people. Use the same plain name for the same ingredient in every dinner, and the names from the price list or kitchen when they fit.
- "guess" is a rough price for the one pack a shopper would buy; null if you don't know.`,
      [`Budget for the shop: $${Math.max(0, Number(body.budget) || 0) || "not set"}`,
        line("ALLERGIES", words(body.allergies, 20)), line("Never use", words(body.never, 40)), line("Cravings to cover", words(body.want, 7)),
        line("Use these proteins", words(body.use, 12)), line("Already have these proteins, plan around them first", words(body.haveProtein, 12)),
        body.veg ? `At least ${Math.min(count, Number(body.veg) || 0)} vegetarian` : "", body.minutes ? `Each ready within ${Number(body.minutes)} minutes` : "", body.kids ? "Kid-friendly" : "",
        line("Equipment available", words(body.cook, 14)), line("In the kitchen already", words(body.have, 60)),
        line("Dinners already in this plan (share their ingredients, don't repeat them)", words(body.keep, 7, 300)),
        line("Don't suggest any of these again", words(body.avoid, 80)), line("Dishes they liked", words(body.liked, 20)),
        line("Real prices at their shops this week. Build dinners around the good deals here", words(body.prices, 110, 110))].filter(Boolean).join("\n") + asideText(body),
      DINNERS_SCHEMA, { order, tokens: 9000, capMs: 60_000 });
    const dinners = ((out.data as { dinners?: unknown[] }).dinners ?? []).map((x) => x as Record<string, any>).filter((x) => x?.title && Array.isArray(x.ingredients)).slice(0, count).map((x) => ({
      title: String(x.title).slice(0, 80), desc: String(x.desc || "").slice(0, 200), minutes: Math.max(0, Math.round(Number(x.minutes) || 0)), method: String(x.method || "").slice(0, 40), covers: String(x.covers || "").slice(0, 80), vegetarian: !!x.vegetarian,
      ingredients: x.ingredients.filter((i: any) => i?.item).slice(0, 25).map((i: any) => ({ item: String(i.item).slice(0, 60), qty: typeof i.qty === "number" && i.qty > 0 ? i.qty : null, unit: UNITS.includes(i.unit) ? i.unit : "", guess: typeof i.guess === "number" && i.guess > 0 && i.guess < 200 ? Math.round(i.guess * 100) / 100 : null })),
    })).filter((x) => x.ingredients.length);
    if (!dinners.length) throw fail(502, "The AI couldn't plan those dinners. Loosen a rule or try again.");
    return { dinners, engine: out.engine, model: out.model };
  }
  if (task === "deals") { // what's on offer, for planning around: no AI needed
    const { area, shops, items } = shopArgs(body);
    const found = await offersFor(items, area, shops), nameOf = (id: string) => shops.find((x) => x.id === id)!.name;
    const deals = found.flatMap((o) => shops.flatMap((x) => o.filter((g) => g.shop === x.id && !g.online).slice(0, 2)))
      .map((g) => `${nameOf(g.shop)}: ${g.product.slice(0, 60)} $${g.price}${g.kg ? "/kg" : ""}${g.note.startsWith("starts") ? ` (${g.note.slice(0, 17)})` : ""}`);
    return { deals: [...new Set(deals)].slice(0, 70), engine: "flyers", model: "" };
  }
  if (task === "shop") { // real prices for a basket. The AI only picks which products match; prices are copied by code.
    const { area, shops, items } = shopArgs(body);
    const found = await offersFor(items, area, shops), flat: Offer[] = [];
    const text = items.map((item, i) => `FOOD ${i}: ${item}\n${found[i].map((g) => { flat.push(g); return `  ${flat.length - 1}. ${g.product}${g.kg ? " (per kg)" : ""}`; }).join("\n") || "  (none)"}`).join("\n");
    if (!flat.length) return { prices: [], engine: "flyers", model: "" };
    const out = await askJSON(
      "You match recipe ingredients to grocery products. For each FOOD, list the numbers of the products a cook could really buy and use as that ingredient, plain versions first. Leave out products that are a different food, a ready meal, a snack, a flavour (cheddar chips are not cheddar), a drink, baby or pet food, seeds or household goods, and plant-based versions unless asked for. Different forms count only if they'd work the same: canned for canned, fresh or frozen for plain vegetables. If nothing truly fits, give an empty list. Up to 6 numbers per food, using only numbers listed under that food.",
      text, MATCH_SCHEMA, { order: ["gemini", "groq", "openrouter", "grok", "cerebras"], tokens: 3000, capMs: 45_000 });
    const prices = ((out.data as { matches?: any[] }).matches ?? []).filter((m) => items[m?.food]).map((m) => ({ item: items[m.food], offers: (Array.isArray(m.offers) ? m.offers : []).map((n: number) => flat[n]).filter((g: Offer | undefined) => g && found[m.food].includes(g)).slice(0, 8) })).filter((x) => x.offers.length);
    return { prices, engine: out.engine, model: out.model };
  }
  if (task === "prices") {
    const images = readImages(body.images);
    if (!images.length) throw fail(400, "Add a photo of the prices first.");
    const want = (Array.isArray(body.items) ? body.items : []).slice(0, 80).map((x) => String(x).slice(0, 60));
    const out = await askJSON(
      "You read grocery prices from photos and screenshots: flyers, shelf labels, receipts, shop apps. Copy only prices you can clearly read; never guess or fill in a missing one. Skip anything unclear. For a multi-buy like 2/$5 give the price of one. Convert a price per 100 g or per lb to per kg and set by_weight. For a pack, give the pack price with its size and unit. Prices of non-food items can be skipped.",
      `Shopping list (match to these where it's truly the same food):\n${want.join("\n") || "(empty: use plain names)"}`,
      PRICES_SCHEMA, { order: ["gemini", "openrouter"], tokens: 6000, capMs: 60_000, images });
    const d = out.data as { store?: string; prices?: unknown[] };
    const prices = (d.prices ?? []).map((x) => x as Record<string, any>).filter((x) => x?.item && Number(x.price) > 0 && Number(x.price) < 1000).slice(0, 80)
      .map((x) => ({ item: String(x.item).slice(0, 60), product: String(x.product || "").slice(0, 100), price: Math.round(Number(x.price) * 100) / 100, size: Number(x.size) > 0 ? Number(x.size) : null, unit: UNITS.includes(x.unit) ? x.unit : "", kg: !!x.by_weight }));
    return { store: String(d.store || "").slice(0, 40), prices, engine: out.engine, model: out.model };
  }
  throw fail(400, "Unknown task.");
}

const PHOTO_PROMPT = `These photos show a recipe (a cookbook page, a handwritten card or a screenshot). Copy that recipe into bitrecipe's format.
- Keep the recipe's own title, amounts, ingredients, servings and method. Don't invent or "improve" anything; only split the method into clear steps and assign tracks.
- If several photos are given, they are pages of the same recipe, in order.
- If an amount can't be read, use qty null (don't guess).
- If the photos don't show a recipe, return the title "Not a recipe" with empty ingredients and steps.`;

const TEXT_PROMPT = `Below is a recipe the cook copied from somewhere (an AI chat like Gemini or ChatGPT, a website, a message). Copy it into bitrecipe's format.
- Keep its own title, amounts, ingredients, servings, times, method and tips. Don't invent, change or "improve" anything; only split the method into clear steps and assign tracks.
- Ignore chatty text that isn't part of the recipe ("Here's a recipe…", "Let me know…").
- If an amount isn't given, use qty null (don't guess).
- If the text isn't a recipe, return the title "Not a recipe" with empty ingredients and steps.

The text:
`;

function readImages(x: unknown): Img[] {
  if (!Array.isArray(x)) return [];
  let total = 0;
  const out: Img[] = [];
  for (const i of x.slice(0, 4)) {
    const mime = String((i as Img)?.mime ?? ""), data = String((i as Img)?.data ?? "");
    if (!/^image\/(jpeg|png|webp)$/.test(mime) || !/^[A-Za-z0-9+/=]+$/.test(data)) continue;
    total += data.length;
    if (total > 8_000_000) throw fail(413, "Those photos are too big. Try fewer pages.");
    out.push({ mime, data });
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET" && new URL(req.url).searchParams.get("check") === "flyers") { // can this server still read the flyers? (remembered for hours)
    const rows = await flyerSearch("milk", "T5J").catch(() => null);
    return reply(200, { flyers: !!rows?.length, offers: rows?.length ?? 0 });
  }
  if (req.method === "GET") return reply(200, { engines: configured(), order: ORDER, groqModel: GROQ_MODEL, limit: DAILY_LIMIT });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const auth = req.headers.get("Authorization") ?? "";
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: "Send JSON." }); }
  if (body.check === true) {
    if (!(await isUser(auth))) return reply(401, { error: "Sign in to your 128bit account to check the AI engines." });
    const engine = ORDER.find((e) => e === body.engine);
    const model = typeof body.model === "string" && MODEL_ID.test(body.model) ? body.model : undefined;
    const test = buildPrompt({ prompt: "plain buttered toast", servings: 1, units: "metric" });
    if (engine && !configured()[engine]) return reply(400, { error: "That engine has no key on the server." });
    // test one model
    if (engine && model) {
      const r = await testModel(engine, model, test);
      log({ check: engine, model, ok: r.ok, ms: r.ms, error: r.error });
      return reply(200, { engine, result: r });
    }
    // find a working model: try the engine's models one by one (about 100 s at most)
    if (engine && body.scan === true) {
      const models = (await modelsFor(engine)).filter((m) => m !== body.skip).slice(0, 6);
      const tried: unknown[] = [];
      const start = Date.now();
      for (const m of models) {
        const left = 100_000 - (Date.now() - start);
        if (left < 8_000) break;
        const r = await testModel(engine, m, test, Math.min(40_000, left));
        tried.push(r);
        log({ scan: engine, model: m, ok: r.ok, ms: r.ms, error: r.error });
        if (r.ok) return reply(200, { engine, found: r.model ?? m, tried });
      }
      return reply(200, { engine, found: null, tried });
    }
    const chosen = (body.models && typeof body.models === "object" ? body.models : {}) as Record<string, unknown>;
    const picks = Object.fromEntries(ORDER.filter((e) => typeof chosen[e] === "string" && MODEL_ID.test(chosen[e] as string)).map((e) => [e, chosen[e] as string]));
    return reply(200, { check: await checkEngines(picks), limit: DAILY_LIMIT });
  }
  // swaps, nutrition, meal plans and recipe ideas: quick answers, no daily allowance used
  if (["swap", "check", "plate", "nutrition", "plan", "ideas", "dinners", "prices", "deals", "shop"].includes(String(body.task))) {
    if (!(await isUser(auth))) return reply(401, { error: "Sign in to your 128bit account to use the AI helpers." });
    const t1 = Date.now();
    try {
      const out = await helperTask(body);
      log({ task: body.task, engine: out.engine, model: out.model, ok: true, ms: Date.now() - t1 });
      return reply(200, out);
    } catch (e) {
      log({ task: body.task, ok: false, ms: Date.now() - t1, error: (e as Error).message.slice(0, 200) });
      if (e instanceof SyntaxError) return reply(502, { error: "The answer came back garbled. Try again." });
      return reply((e as { status?: number }).status ?? 500, { error: (e as Error).message });
    }
  }

  const photo = body.task === "photo";
  const fromText = body.task === "text"; // tidy copied recipe text (e.g. from Gemini) into the app's format
  let images: Img[] = [];
  if (photo) {
    try { images = readImages(body.images); } catch (e) { return reply(413, { error: (e as Error).message }); }
    if (!images.length) return reply(400, { error: "Add a photo of the recipe first." });
  } else if (fromText) {
    if (String(body.text ?? "").trim().length < 20) return reply(400, { error: "Paste the recipe text first." });
  } else if (!String(body.prompt ?? "").trim()) return reply(400, { error: "Say what you'd like to make." });

  const avail = configured();
  // photos need an engine that can see: Gemini, then OpenRouter's vision models
  const want = photo ? "gemini" : ORDER.find((e) => e === body.engine) ?? "gemini";
  const canUse = (e: Engine) => avail[e] && (!photo || e === "gemini" || e === "openrouter");
  // use the engine asked for; if it isn't set up, use whichever one is
  const engine = canUse(want) ? want : ORDER.find((e) => canUse(e)) ?? null;
  if (!engine) return reply(503, { error: photo ? "Reading photos needs GEMINI_API_KEY (or OPENROUTER_API_KEY) on the server." : "The AI chef isn't connected yet (add an AI key such as GEMINI_API_KEY or GROQ_API_KEY in Supabase)." });

  let remaining: number;
  try { remaining = await takeQuota(auth); } catch (e) {
    return reply((e as { status?: number }).status ?? 500, { error: (e as Error).message });
  }
  const t0 = Date.now();
  const prompt = photo ? PHOTO_PROMPT + (body.prompt ? `\nNotes from the cook: ${String(body.prompt).slice(0, 300)}` : "")
    : fromText ? TEXT_PROMPT + String(body.text).slice(0, 14000)
    : buildPrompt(body) + (body.base ? "" : `\n\n${FLAVOUR}${asideText(body)}`);
  const pick = typeof body.model === "string" && MODEL_ID.test(body.model) && engine === want && !photo ? body.model : undefined;
  const backups = body.noBackup === true ? [] : (BACKUP[engine] ?? []).filter((e) => canUse(e));
  const errors: string[] = [];
  try {
    for (const [n, e] of [engine, ...backups].entries()) {
      // share the time so every engine gets a turn inside Supabase's 150 s limit
      const left = 125_000 - (Date.now() - t0), more = backups.length - n;
      if (left < 10_000) break;
      const r = await testLike(e, n ? undefined : pick, prompt, more ? Math.min(45_000, left - 15_000 * more) : Math.min(110_000, left), images);
      if (r.ok && photo && !r.recipe!.steps.length) throw fail(422, "That photo doesn't look like a recipe. Try a clearer shot of the page.");
      if (r.ok) {
        log({ engine: e, model: r.model, ok: true, ms: Date.now() - t0, task: photo ? "photo" : fromText ? "text" : "make", ...(n ? { backupFor: engine } : {}) });
        return reply(200, { recipe: tidy(r.recipe!), remaining, engine: e, model: r.model, ...(n ? { backupFor: engine, firstError: errors[0] } : {}) });
      }
      log({ engine: e, model: n ? undefined : pick, ok: false, ms: Date.now() - t0, error: r.error?.slice(0, 200) });
      errors.push(r.error);
      // a refusal shouldn't hop engines; anything else moves on
      if (r.status === 422 || r.status === 401 || !backups.length) throw r.err;
    }
    throw fail(502, `${errors[0]} The backups failed too: ${errors.slice(1).join(" ")}`);
  } catch (e) {
    await giveBack(auth); // failed attempts don't count against the daily limit
    const code = (e as { status?: number }).status;
    if (code) return reply(code, { error: (e as Error).message });
    if (e instanceof SyntaxError) return reply(502, { error: "The recipe came back garbled. Try again." });
    return reply(500, { error: "Something went wrong making that recipe." });
  }
});
