// The AI chef's second look and its memory of what you like.
//
// SECOND CHECK: after one AI writes a new recipe, a different one reads it for
//   seasoning, amounts, times and food safety. It sends back small fixes, which
//   our server applies only where they fit; if it doesn't answer, the first
//   version is used as it is.
// TASTE: built fresh each time from your own star ratings, favourites and cook
//   notes, plus anything you type about yourself. It can be switched off.
import { callFunction } from './account.js';
import { platesForNew } from './plates.js';

const SEASONING = /garlic|ginger|chil[il]|jalap|cumin|paprika|curry|masala|turmeric|coriander|cilantro|basil|oregano|thyme|rosemary|dill|mint|parsley|sage|lemon|lime|vinegar|soy|miso|fish sauce|worcestershire|parmesan|feta|mustard|honey|maple|smoked|cinnamon|vanilla|nutmeg|cardamom|sesame|peanut|coconut|tomato paste|hot sauce|sriracha|gochujang|harissa|pesto|olive|caper|anchov|bacon|chocolate|onion/i;
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function tasteOf(db) {
  const mine = (db.recipes || []).filter((r) => !r._shared && !r.sample);
  const flavours = (r) => [...new Set((r.ingredients || []).map((i) => i.item).filter((x) => SEASONING.test(x)))].slice(0, 5).map((x) => clip(x, 24));
  const line = (r) => { const f = flavours(r); return clip(r.title, 60) + (f.length ? ` (${f.join(', ')})` : ''); };
  const score = (r) => (r.rating || 0) * 10 + (r.fav ? 8 : 0) + Math.min(r.cooked || 0, 6);
  return {
    about: clip(db.ai?.about, 300),
    loved: mine.filter((r) => r.rating >= 4 || (r.fav && !r.rating)).sort((a, b) => score(b) - score(a)).slice(0, 10).map(line),
    disliked: mine.filter((r) => r.rating && r.rating <= 2).slice(0, 8).map((r) => clip(r.title, 60)), // names only: one bad dish doesn’t mean you hate garlic
    notes: mine.flatMap((r) => (r.notes || []).map((n) => ({ at: n.at, text: `${clip(r.title, 40)}: ${clip(n.text, 120)}` }))).sort((a, b) => b.at - a.at).slice(0, 10).map((n) => n.text),
  };
}
// What goes along with a request: nothing when it's switched off or there's nothing to say.
export function tasteFor(db) {
  if (db.ai?.taste === false) return undefined;
  const t = tasteOf(db);
  return t.about || t.loved.length || t.disliked.length || t.notes.length ? t : undefined;
}

// Ask a second AI to check a recipe. Always answers { recipe, changes, engine } or { failed }.
export async function secondLook(db, rec, writer, ask = {}, allergyIn = () => null) {
  try {
    const out = await callFunction('bitrecipe-ai', { task: 'check', recipe: rec, writer, ...ask, taste: tasteFor(db), plate: platesForNew(db) }, { timeoutMs: 75000 });
    if (!out.recipe?.steps?.length || !out.recipe.ingredients?.length) return { failed: true };
    // never let a "better" version bring in something you're allergic to
    const had = new Set(rec.ingredients.map((i) => i.id));
    if (out.recipe.ingredients.some((i) => !had.has(i.id) && allergyIn(`${i.item} ${i.prep || ''}`))) return { failed: true };
    return { recipe: out.recipe, changes: out.changes || [], engine: out.engine };
  } catch { return { failed: true }; }
}
