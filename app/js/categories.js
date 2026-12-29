// Recipe categories (the cookbook's shelves): breakfast, lunch, dinner, sides,
// snacks, desserts, drinks, sauces & dips, other.
// A recipe's category is the one you picked (r.course), or else a guess from
// its tags, title and ingredients. Guesses aren't saved, so better rules
// re-sort old recipes; picking one by hand always wins.
// Pure module (no DOM), so scripts/check-categories.mjs can test it.

export const CATEGORIES = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'sides', label: 'Sides' },
  { key: 'snacks', label: 'Snacks' },
  { key: 'desserts', label: 'Desserts' },
  { key: 'drinks', label: 'Drinks' },
  { key: 'sauces', label: 'Sauces & dips' },
  { key: 'other', label: 'Other' },
];
export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);
export const categoryLabel = (key) => CATEGORIES.find((c) => c.key === key)?.label || 'Other';

// Your own tags count first (the old suggested tags were Dinner, Dessert, Breakfast, Snack…).
const TAGS = [
  [/^(breakfast|brunch)$/i, 'breakfast'],
  [/^lunch(es)?$/i, 'lunch'],
  [/^(dinners?|supper|mains?|main course)$/i, 'dinner'],
  [/^(sides?|side dish(es)?)$/i, 'sides'],
  [/^snacks?$/i, 'snacks'],
  [/^(desserts?|sweets?|baking|treats?)$/i, 'desserts'],
  [/^(drinks?|cocktails?|beverages?|smoothies?)$/i, 'drinks'],
  [/^(sauces?|dips?|dressings?|condiments?)$/i, 'sauces'],
];

// Title rules, checked in order; the first match wins. Order matters:
// "Tea cookies" are dessert before "tea" makes them a drink, "Popcorn snack"
// is a snack before anything else, "Breakfast pancakes" never hits "cake".
const W = (s) => new RegExp(`\\b(?:${s})\\b`, 'i');
const TITLE = [
  ['sauces', W('sauce|dip|dressing|gravy|salsa|pesto|marinade|aioli|mayo(?:nnaise)?|vinaigrette|hummus|houmous|guacamole|tzatziki|chutney|relish|jam|jelly|syrup|frosting|icing|glaze|compound butter|spice (?:mix|rub)|seasoning|rub'), 'end'],
  ['desserts', W('cookies?|cookie cups?|brownies?|blondies?|(?:cup|cheese|short|coffee|bundt|pound|sheet|layer|lava|sponge|carrot|birthday|chocolate|crumb|mug|poke|dump|ice cream)?cakes?|pies?|tarts?|tartlets?|puddings?|mousse|fudge|truffles?|ice cream|gelato|sorbet|sundaes?|cobbler|crumble|crisp|trifle|tiramisu|macarons?|macaroons?|meringues?|pavlova|donuts?|doughnuts?|eclairs?|churros?|cannoli|baklava|flan|custard|panna cotta|candy|candies|caramels?|toffee|brittle|bark|muddy buddies|puppy chow|krispie treats?|treats?|s.mores|dessert|cinnamon sugar|cookie dough|parfait|bars|cobbler|galette|strudel|profiteroles?|biscotti|shortbread|snickerdoodles?')],
  ['snacks', W('popcorn|chips|crisps|pretzels?|trail mix|granola bars?|energy (?:bites|balls)|protein (?:bites|balls)|bliss balls|nachos|jerky|roasted chickpeas|crackers|snacks?|party mix|chex mix|deviled eggs|pigs in (?:a )?blankets?|spring rolls?|egg rolls?|wings|mozzarella sticks|onion rings')],
  ['breakfast', W('breakfast|brunch|pancakes?|waffles?|french toast|omelett?es?|frittata|scrambled eggs?|fried eggs?|poached eggs?|eggs benedict|oatmeal|porridge|overnight oats|granola|muesli|cr[eê]pes?|bagels?|muffins?|scones?|cinnamon rolls?|hash ?browns?|shakshuka|smoothie bowl|a[cç]a[ií] bowl|banana bread|biscuits and gravy|breakfast burrito|avocado toast|dutch baby|quiche')],
  ['drinks', W('smoothies?|lattes?|cocktails?|mocktails?|lemonade|milkshakes?|shakes?|punch|sangria|margaritas?|mojitos?|cider|hot chocolate|hot cocoa|coffee|iced tea|tea|chai|matcha|horchata|eggnog|kombucha|butterbeer|soda|spritz|juice|frapp[eé]|slushies?|slushy|drink|latte')],
  ['sides', W('salad|slaw|coleslaw|mash(?:ed)?(?: potatoes)?|roast(?:ed)? (?:potatoes|veg(?:etables|gies)?|carrots|broccoli|cauliflower|sprouts|squash)|fries|wedges|garlic bread|cornbread|corn casserole|green bean casserole|sweet potato casserole|stuffing|dressing|dinner rolls?|rolls|mac(?:aroni)? (?:and|&|n) cheese|baked beans|corn on the cob|creamed corn|asparagus|green beans|brussels sprouts|potato salad|pilaf|rice|side|gratin|scalloped potatoes|biscuits|focaccia|bread')],
  ['lunch', W('sandwich(?:es)?|wraps?|panini|toastie|grilled cheese|quesadillas?|subs?|hoagies?|blt|club|pitas?|poke bowl|buddha bowl|grain bowl|bento|soup|lunch|sliders')],
  ['dinner', W('pasta|spaghetti|lasagne|lasagna|linguine|fettuccine|penne|rigatoni|gnocchi|curry|stir[- ]?fry|chil[il]i|stew|roast|steak|chicken|beef|pork|lamb|turkey|salmon|cod|fish|crab|shrimp|prawns?|tacos?|enchiladas?|burritos?|fajitas?|pizza|risotto|casserole|pot pie|meatballs?|meatloaf|dinner|noodles|ramen|pho|kebabs?|burgers?|bake|sheet pan|one pot|tofu|dumplings?|schnitzel|stroganoff|paella|biryani|jambalaya|gumbo|ribs|brisket|pulled pork|carbonara|bolognese|alfredo|parmesan|parmigiana|teriyaki|katsu')],
];
// Sauces must END the title ("garlic butter sauce" is a sauce, "chicken in
// mushroom sauce" is dinner), so that rule is anchored to the end.
const TITLE_RULES = TITLE.map(([key, re, where]) => [key, where === 'end' ? new RegExp(re.source + '\\W*$', 'i') : re]);

const SWEET = /\b(sugar|brown sugar|powdered sugar|icing sugar|chocolate|cocoa|vanilla|sprinkles|marshmallows?|caramel|candy|frosting|condensed milk|honey|maple syrup|butterscotch)\b/i;
const SAVOURY = /\b(onions?|garlic|chicken|beef|pork|bacon|sausage|ham|turkey|lamb|fish|salmon|tuna|shrimp|prawns?|stock|broth|soy sauce|chil[il]i|cumin|paprika|pepper(?!mint)|tofu|lentils|beans)\b/i;
const MEAL = /\b(chicken|beef|pork|lamb|turkey|salmon|tuna|cod|fish|crab|shrimp|prawns?|tofu|sausage|mince|steak|meat|pasta|noodles|rice)\b/i;
// A meat or fish in the title beats the sauce and dessert rules:
// "chicken in mushroom sauce", "chicken pot pie" and "crab cakes" are meals.
const MEAL_BEATS = new Set(['sauces', 'desserts']);

/** The guessed category, ignoring r.course. */
export function guessCategory(r) {
  for (const t of r.tags || []) for (const [re, key] of TAGS) if (re.test(t.trim())) return key;
  const title = String(r.title || '');
  // "Salad" with a real protein in the title is a meal, not a side.
  if (/\bsalad\b/i.test(title) && MEAL.test(title) && !/\b(potato|pasta|rice) salad\b/i.test(title)) return 'lunch';
  const meal = MEAL.test(title) && !/\b(rice (?:pudding|krispie)|rice cakes?)\b/i.test(title);
  for (const [key, re] of TITLE_RULES) {
    if (meal && MEAL_BEATS.has(key)) continue;
    if (re.test(title)) return key;
  }
  const items = (r.ingredients || []).map((i) => i.item || '').join(' · ');
  const sweet = SWEET.test(items), savoury = SAVOURY.test(items);
  if (sweet && !savoury) return 'desserts';
  if (MEAL.test(items)) return 'dinner';
  return 'other';
}

/** The category a recipe sits on: your pick, else the guess. */
export function categoryOf(r) {
  return CATEGORY_KEYS.includes(r.course) ? r.course : guessCategory(r);
}

/** Recipes count per category, only categories that have any, in shelf order. */
export function shelves(recipes) {
  const n = {};
  for (const r of recipes) { const k = categoryOf(r); n[k] = (n[k] || 0) + 1; }
  return CATEGORIES.filter((c) => n[c.key]).map((c) => ({ ...c, count: n[c.key] }));
}
