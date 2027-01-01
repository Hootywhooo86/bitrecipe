// Bottom tab bar + the "More" screen: one-thumb navigation to every feature.
//
// ADD A FEATURE TO "MORE": add one line to MORE below.
//   { icon: '🥫', label: 'PANTRY', desc: 'What you have in stock.', go: '#/pantry' },
// - `go` is the hash route (or `id` for a button app.js already handles, like 'writeNew').
// - `soon: true` shows the entry greyed out with a SOON tag until the screen exists;
//   delete `soon` once your route is wired up in render() in app.js.
// - `group` puts it under a heading ('cook', 'you' or 'soon' by default).

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MORE = [
  { group: 'cook', icon: '✨', label: 'AI CHEF', desc: 'Tell it what you fancy, get a full recipe.', go: '#/ai' },
  { group: 'cook', icon: '💲', label: 'BUDGET DINNERS', desc: 'Plan the week, compare shops, fill a cart.', go: '#/dinners' },
  { group: 'cook', icon: '🍽', label: 'SENSORY-FRIENDLY', desc: 'Foods kept apart, nothing slimy, sauce on the side.', go: '#/plates' },
  { group: 'cook', icon: '🔌', label: 'CONNECT AN AI', desc: 'Talk recipes over in Muse or Grok, send them here.', go: '#/connect' },
  { group: 'cook', icon: '🧊', label: 'WHAT CAN I MAKE?', desc: 'Tick what’s in your fridge, find matching recipes.', go: '#/fridge' },
  { group: 'cook', icon: '✍', label: 'WRITE MY OWN', desc: 'Type up a family recipe step by step.', id: 'writeNew' },
  { group: 'cook', icon: '⏱', label: 'TIMERS', desc: 'Alarms, lock-screen countdowns and the home widget.', go: '#/settings' },
  { group: 'you', icon: '🏆', label: 'BADGES & QUESTS', desc: 'Your level, daily quests and trophies.', go: '#/badges' },
  { group: 'you', icon: '🎨', label: 'COLOURS & THEMES', desc: 'Pick a palette or make your own.', go: '#/theme' },
  { group: 'you', icon: '👪', label: 'FAMILY COOKBOOK & ACCOUNT', desc: 'Sign in, sync and share recipes with family.', go: '#/settings' },
  { group: 'you', icon: '⚙', label: 'SETTINGS', desc: 'Sounds, animations, Pinterest, backups.', go: '#/settings' },
  // ---- placeholders: other teams' screens. Remove `soon` when the route exists. ----
  { group: 'kitchen', icon: '🥫', label: 'PANTRY', desc: 'Track what you have, use it up first.', go: '#/pantry' },
  { group: 'share', icon: '📚', label: 'COLLECTIONS', desc: 'Your own cookbooks, shareable and printable.', go: '#/collections' },
  { group: 'share', icon: '🤝', label: 'COOK TOGETHER', desc: 'Split a recipe’s tracks between family cooks.', go: '#/together' },
  { group: 'kitchen', icon: '🍱', label: 'LEFTOVERS & MEAL PREP', desc: 'Batch cook and plan what’s left.', go: '#/prep' },
];

const GROUPS = { cook: '▶ COOK', kitchen: '▶ KITCHEN', share: '▶ SHARE & FAMILY', you: '▶ YOU', soon: '▶ COMING SOON' };

// 11x11 pixel icons. X = tab colour, S = its shade, L = shine.
const ICONS = {
  home: [
    '.....X.....',
    '....XLX....',
    '...XLXXX...',
    '..XLXXXXX..',
    '.XXXXXXXXX.',
    '..XXXXXXS..',
    '..XX..XXS..',
    '..XX..XXS..',
    '..XX..XXS..',
    '..XXSSXXS..',
    '...........',
  ],
  plan: [
    '..X.....X..',
    '.XXXXXXXXX.',
    '.XLXXXXXXS.',
    '.SSSSSSSSS.',
    '.X.X.X.X.S.',
    '.X.......S.',
    '.X.X.X.X.S.',
    '.X.......S.',
    '.X.X.X.X.S.',
    '.XSSSSSSSS.',
    '...........',
  ],
  add: [
    '...........',
    '....XXX....',
    '....XLX....',
    '....XXX....',
    '.XXXXXXXXX.',
    '.XLXXXXXXS.',
    '.XXXXXXXXS.',
    '....XXS....',
    '....XXS....',
    '....SSS....',
    '...........',
  ],
  list: [
    '...........',
    'XX.........',
    '.X.........',
    '.XXXXXXXXXX',
    '.XLXXXXXXXS',
    '..XXXXXXXS.',
    '..XXXXXXXS.',
    '...SSSSSS..',
    '...........',
    '...XS..XS..',
    '...SS..SS..',
  ],
  more: [
    '...........',
    '...........',
    '...........',
    '...........',
    '.XX..XX..XX',
    '.XS..XS..XS',
    '...........',
    '...........',
    '...........',
    '...........',
    '...........',
  ],
};
const FILL = { X: 'currentColor', S: 'color-mix(in srgb, currentColor 55%, black)', L: 'color-mix(in srgb, currentColor 40%, white)' };
function icon(name, size = 22) {
  let out = '';
  ICONS[name].forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '.') out += `<rect x="${x}" y="${y}" width="1.02" height="1.02" style="fill:${FILL[c]}"/>`;
  }));
  return `<svg class="tabico" viewBox="0 0 11 11" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${out}</svg>`;
}

const TABS = [
  { key: 'home', label: 'HOME', go: '#/' },
  { key: 'plan', label: 'PLAN', go: '#/plan' },
  { key: 'add', label: 'ADD', go: '#/add' },
  { key: 'list', label: 'LIST', go: '#/list' },
  { key: 'more', label: 'MORE', go: '#/more' },
];
// Screens with their own fixed bottom bar (SAVE / COOK MODE dock) get no tab bar.
const NO_BAR = ['r', 'f', 'review', 'edit'];

const routeOf = (hash = location.hash) => hash.replace(/^#\/?/, '').split('/')[0] || '';
function tabFor(route) {
  if (route === '') return 'home';
  if (route === 'dinners') return 'plan';
  if (['plan', 'add', 'list', 'more'].includes(route)) return route;
  return 'more'; // everything else is reached from More
}

/** Tab bar HTML for the current route ('' on screens that have their own dock). */
export function tabBar(hash = location.hash, count = 0) {
  const route = routeOf(hash);
  if (NO_BAR.includes(route)) return '';
  const on = tabFor(route);
  return `<nav class="tabbar" aria-label="Main">${TABS.map((t) => `<button class="tab tab-${t.key}${t.key === on ? ' on' : ''}" data-tab="${t.go}" aria-label="${t.label}"${t.key === on ? ' aria-current="page"' : ''}>
    <span class="tabbtn">${icon(t.key, t.key === 'add' ? 26 : 22)}${t.key === 'list' && count ? `<i>${count > 99 ? '99' : count}</i>` : ''}</span><b>${t.label}</b></button>`).join('')}</nav>`;
}

/** The More screen: every feature, one line each. */
export function moreView() {
  const groups = [...new Set([...Object.keys(GROUPS), ...MORE.map((m) => m.group || 'soon')])].filter((g) => MORE.some((m) => (m.group || 'soon') === g));
  const row = (m) => {
    const attrs = m.soon ? 'disabled aria-disabled="true"' : m.id ? `id="${esc(m.id)}"` : `data-go="${esc(m.go)}"`;
    return `<button class="morerow${m.soon ? ' soon' : ''}" ${attrs}><span class="moreico" aria-hidden="true">${m.icon}</span>
      <span class="grow"><b>${esc(m.label)}</b><span class="small muted">${esc(m.desc)}</span></span>${m.soon ? '<span class="tag">SOON</span>' : '<span class="morego" aria-hidden="true">▶</span>'}</button>`;
  };
  return `
  <header class="top"><div class="title">MORE</div></header>
  <main class="more">
    ${groups.map((g) => `<div class="h">${GROUPS[g] || '▶ ' + esc(g.toUpperCase())}</div><div class="panel morelist">${MORE.filter((m) => (m.group || 'soon') === g).map(row).join('')}</div>`).join('')}
  </main>`;
}

// Tab taps: don't pile up history. Leaving Home pushes one entry (so Back
// returns Home); every other tab switch replaces the current entry.
let fromHome = false; // true while the entry just behind this one is Home
let replacing = false;
let prev = routeOf();
document.addEventListener('click', (e) => {
  const t = e.target.closest?.('[data-tab]');
  if (!t) return;
  e.stopPropagation();
  const to = t.dataset.tab;
  const here = routeOf();
  if (routeOf(to) === here) { window.scrollTo({ top: 0 }); return; }
  if (to === '#/' && fromHome && history.length > 1) { fromHome = false; history.back(); return; }
  if (here === '') { location.hash = to; return; }
  replacing = true;
  location.replace(to);
}, true);
window.addEventListener('hashchange', () => {
  const now = routeOf();
  if (now === '') fromHome = false;
  else if (prev === '') fromHome = true; // pushed away from Home (tab or header button)
  else if (!replacing) fromHome = false; // went deeper (or back), Home is no longer right behind
  replacing = false;
  prev = now;
});
