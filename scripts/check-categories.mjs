// Checks the category guesses. Run: node scripts/check-categories.mjs
import assert from 'node:assert/strict';
import { guessCategory, categoryOf, shelves } from '../app/js/categories.js';

const r = (title, items = [], tags = []) => ({ title, tags, ingredients: items.map((item) => ({ item })) });
const cases = [
  // the real cookbook this was built against
  ['Honey glazed Corn Casserole', 'sides'],
  ['Butterbeer Popcorn Snack', 'snacks'],
  ['Tea Cookies', 'desserts'],
  ['High-Protein Breakfast Pancakes (No Powder)', 'breakfast'],
  ['Harry Potter Butterbeer Cookies', 'desserts'],
  ['Butterbeer Muddy Buddies', 'desserts'],
  ['Twix Cookie Cups', 'desserts'],
  // traps
  ['Garlic parmesan chicken bites', 'dinner'],
  ['Chicken pot pie', 'dinner'],
  ['Crab cakes', 'dinner'],
  ['Rice pudding', 'desserts'],
  ['Chicken in creamy mushroom sauce', 'dinner'],
  ['Garlic butter sauce', 'sauces'],
  ['Chocolate chip cookies', 'desserts'],
  ['Banana bread', 'breakfast'],
  ['Iced coffee', 'drinks'],
  ['Coffee cake', 'desserts'],
  ['Strawberry smoothie', 'drinks'],
  ['Acai smoothie bowl', 'breakfast'],
  ['Chicken Caesar salad', 'lunch'],
  ['Potato salad', 'sides'],
  ['Grilled cheese sandwich', 'lunch'],
  ['Spaghetti bolognese', 'dinner'],
  ['Guacamole', 'sauces'],
  ['Creamy tomato soup', 'lunch'],
  ['Mac and cheese', 'sides'],
  ['Butterbeer', 'drinks'],
];
let bad = 0;
for (const [title, want] of cases) {
  const got = guessCategory(r(title));
  if (got !== want) { bad++; console.log(`✗ ${title}: got ${got}, want ${want}`); }
}
// ingredients decide when the title says nothing
assert.equal(guessCategory(r('Nana’s special', ['flour', 'sugar', 'butter', 'chocolate chips'])), 'desserts');
assert.equal(guessCategory(r('Weeknight thing', ['chicken thighs', 'garlic', 'soy sauce'])), 'dinner');
assert.equal(guessCategory(r('Mystery', ['water'])), 'other');
// your tags beat the title; your pick beats everything
assert.equal(guessCategory(r('Pancakes', [], ['Dessert'])), 'desserts');
assert.equal(categoryOf({ ...r('Pancakes'), course: 'dinner' }), 'dinner');
assert.equal(categoryOf({ ...r('Pancakes'), course: 'nonsense' }), 'breakfast');
assert.deepEqual(shelves([r('Tea cookies'), r('Twix cookie cups'), r('Pancakes')]).map((s) => [s.key, s.count]), [['breakfast', 1], ['desserts', 2]]);

if (bad) { console.log(`${bad} wrong`); process.exit(1); }
console.log(`all ${cases.length + 7} category checks pass`);
