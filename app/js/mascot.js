// Bit, the bitrecipe chef mascot, and the little pixel kitchen he lives in.
// 128-bit style (docs/128BIT-STYLE.md): text-map pixel art, dark outline,
// shade, highlight and shine, colours from theme tokens via color-mix() so the
// art follows the user's palette. Frames are stacked <g>s; CSS (mascot.css)
// flips them with steps() timing.

import { today, streakNow, questState } from './quests.js';

const mix = (a, pct, b) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;
const INK = 'var(--ink,#f4f1ff)', BG = 'var(--bg,#0b0b16)', PANEL = 'var(--panel,#141428)', EDGE = 'var(--edge,#2a2a4a)';
const ACC = 'var(--accent,#ff5d5d)', ACCD = 'var(--accent-deep,#a63c3c)', ACC2 = 'var(--accent2,#facc15)', MUTED = 'var(--muted,#9a97b8)';
const CLOTH = '#f7f4ee';

const PAL = {
  O: mix(BG, 30, '#160d14'), // outline: near-black, tinted by the background
  h: CLOTH, L: '#ffffff', c: mix(CLOTH, 72, MUTED), C: mix(CLOTH, 48, MUTED),
  S: '#f4c7a1', s: '#d79b72', t: '#ffe2c8', P: mix('var(--lane3,#f472b6)', 50, '#f4c7a1'),
  K: '#24161c', M: '#7a2234', T: '#ff8fa3',
  B: '#7a4b2a', b: '#4e2e1a',
  R: ACC, D: ACCD, E: mix(ACCD, 60, 'black'), r: mix(ACC, 55, 'white'),
  Y: ACC2, y: mix(ACC2, 50, 'white'), Z: mix(ACC2, 60, 'black'),
  A: 'var(--lane1,#38bdf8)', a: mix('var(--lane1,#38bdf8)', 55, 'white'), G: 'var(--good,#22c55e)',
  N: mix(EDGE, 55, '#1b1626'), n: mix(EDGE, 30, '#0d0a12'), J: '#2b2230', I: '#5d4d66',
  // kitchen
  w: mix(PANEL, 82, INK), q: mix(PANEL, 70, INK), Q: mix(PANEL, 74, INK), d: mix(PANEL, 88, INK),
  u: '#c0844c', v: '#e0ad73', U: '#8f5a30', V: '#5f3a22',
  m: '#a3acbd', i: '#e3e8f1', g: '#6f7789', H: '#474d5e',
  f: mix(EDGE, 60, '#8f5a30'), F: mix(EDGE, 40, '#5f3a22'),
  1: mix(INK, 70, PANEL), 0: mix(INK, 35, PANEL),
  2: 'var(--sky1)', 3: 'var(--sky2)', 4: 'var(--sun)', 5: 'var(--sun2)', 6: '#fff6c8',
  7: '#ffffff', 8: '#cfe0ff',
  9: '#14532d', e: '#22863f', j: '#5fd16a', k: '#8a5a32',
  o: '#f28a1e', p: '#b9560c', l: '#ffc477', x: '#2f8a3a',
  z: '#ff4f86', X: '#a8174a', W: '#ffb3cb',
};

// ---------- pixel helpers ----------
const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill('.'));
// Paint rows onto a grid at (x, y). '.' leaves a pixel alone, '_' clears it.
function paint(g, rows, x = 0, y = 0) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    const Y = y + j, X = x + i;
    if (ch === '.' || !g[Y] || X < 0 || X >= g[Y].length) return;
    g[Y][X] = ch === '_' ? '.' : ch;
  }));
  return g;
}
const copy = (g) => g.map((r) => [...r]);
const shiftUp = (g, n = 1) => [...g.slice(n), ...Array.from({ length: n }, () => Array(g[0].length).fill('.'))];
// Horizontal runs of one colour become one rect: far fewer DOM nodes.
function rects(g, ox = 0, oy = 0) {
  let out = '';
  g.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const c = row[x];
      let e = x + 1;
      while (e < row.length && row[e] === c) e++;
      if (c !== '.' && PAL[c]) out += `<rect x="${x + ox}" y="${y + oy}" width="${e - x + 0.02}" height="1.02" fill="${PAL[c]}"/>`;
      x = e;
    }
  });
  return out;
}
const mirror = (rows) => rows.map((r) => [...r].reverse().join(''));

// ---------- Bit, 32x32 ----------
const P = (s) => s.padEnd(32, '.');
const BASE = [
  '.............OOOOOO.............',
  '.........OOOOLLLhhhOOOO.........',
  '.......OOLLhcLhhhhhcchcOO.......',
  '......OLLhhhcLhhhhhhchhcO.......',
  '.....OLhhhhhhhhhhhhhhhhhccO.....',
  '.....OLhhhhhhhhhhhhhhhhhhcO.....',
  '.....OhhhhhhhhhhhhhhhhhhccO.....',
  '......OchhhhhhhhhhhhhhhccO......',
  '.......OCcchhhhhhhhhcccCO.......',
  '.......OLhhhhhhhhhhhhhcCO.......',
  '.......OhchhchhchhchhcCCO.......',
  '.......OOOOOOOOOOOOOOOOOO.......',
  '.......OBBtSSSSSSSSSSsBbO.......',
  '.......OBtSSSSSSSSSSSSsbO.......',
  '.......OSSSLKSSSSSSLKSSsO.......',
  '.......OSSSKKSSSSSSKKSSsO.......',
  '.......OSPPSSOSSSSOSSPPsO.......',
  '.......OSSSSSSOOOOSSSSSsO.......',
  '.......OsSSSSSSSSSSSSSssO.......',
  '........OssSSSSSSSSSSssO........',
  '.........OOOssssssssOOO.........',
  '.......OhhRRRRRRRRRRRRchO.......',
  '....OOOLhhhhhhhRDhhhhhhccOOO....',
  '...OhhOhhhYhhhhRDhhhhYhccOccO...',
  '...OhhOhhhhhhhhhDhhhhhhccOccO...',
  '...OhcOhhhYhhhhhhhhhhYhccOcCO...',
  '...OSsOhhhhhhhhhhhhhhhhccOsSO...',
  '....OOOchhhhhhhhhhhhhhhcCOOO....',
  '......OOOOOOOOOOOOOOOOOOOO......',
  '........ONNNNnO..ONNNNnO........',
  '.......OJIJJJJO..OJIJJJJO.......',
  '.......OOOOOOOO..OOOOOOOO.......',
].map(P);

const FACE = {
  blink: [[['SS'], 11, 14], [['KK'], 11, 15], [['SS'], 19, 14], [['KK'], 19, 15]],
  open: [[['OMMMMO', 'SOTTOS', '.SOOS.'], 13, 16]],
  sleepy: [[['SS', 'OO'], 11, 14], [['SS', 'OO'], 19, 14], [['SSSSSS', 'SSOOSS'], 13, 16]],
  oh: [[['SSSSSS', 'SSOOSS', 'SSOOSS'], 13, 16]],
};
// face 'happy' needs the eye pixels cleared before the arcs are drawn
function face(g, kind) {
  const parts = FACE[kind];
  if (kind === 'happy') { paint(g, ['SS', 'SS'], 11, 14); paint(g, ['SS', 'SS'], 19, 14); paint(g, ['.KK.', 'K..K'], 10, 14); paint(g, ['.KK.', 'K..K'], 18, 14); return g; }
  parts.forEach(([rows, x, y]) => paint(g, rows, x, y));
  return g;
}

// Both arms raised in a cheer.
const ARM_UP = [
  '.OOO.',
  'OtSSO',
  'OSSsO',
  '.OsO.',
  'OhhcO',
  'OhhcO',
  'OhhcO',
  'OhhcO',
  '.OhcO',
  '..OOO',
];
function armsUp(g) {
  paint(g, ['____', '____', '____', '____', '.___'], 3, 23); // clear lowered arms
  paint(g, ['____', '____', '____', '____', '___.'], 25, 23);
  paint(g, ['O', 'O', 'O', 'O', 'O'], 6, 23); paint(g, ['O', 'O', 'O', 'O', 'O'], 25, 23);
  paint(g, ARM_UP, 2, 13);
  paint(g, mirror(ARM_UP).map((r) => r.replace(/c(h+)/, '$1c')), 25, 13);
  return g;
}
// Right arm reaching out to stir a pot (hand at x29-30, y23-24).
function armStir(g, dy = 0) {
  paint(g, ['____', '____', '____', '____', '_'], 25, 23);
  paint(g, ['O', 'O', 'O', 'O', 'O'], 25, 23);
  paint(g, ['cOOOOOOO', 'chhcOtSO', 'chccOSsO', 'cOOOOOOO'], 24, 22 + dy);
  if (dy) paint(g, ['c'], 24, 25);
  return g;
}
// Confetti pixels (two layouts) and sleepy Zs.
const CONF = [
  [['R..', '...', '..A'], 0, 2], [['.Y', '..', 'G.'], 28, 1], [['A'], 2, 9], [['Y'], 29, 8], [['G..', '..R'], 1, 15], [['.R', 'Y.'], 29, 14],
];
const CONF2 = [
  [['..Y', '...', 'R..'], 0, 3], [['A.', '..', '.R'], 28, 2], [['G'], 1, 10], [['A'], 30, 9], [['.Y.', 'A..'], 1, 16], [['R.', '.G'], 29, 15],
];
const confetti = (g, set) => { set.forEach(([rows, x, y]) => paint(g, rows, x, y)); return g; };

const MOODS = {
  idle: () => { const a = copy(BASE); return [a, face(copy(BASE), 'blink')]; },
  happy: () => { const a = face(copy(BASE), 'happy'); face(a, 'open'); return [a, shiftUp(a)]; },
  cheer: () => { const a = armsUp(face(face(copy(BASE), 'happy'), 'open')); return [a, shiftUp(a)]; },
  celebrate: () => { const a = armsUp(face(face(copy(BASE), 'happy'), 'open')); return [confetti(copy(a), CONF), confetti(shiftUp(a), CONF2)]; },
  cook: () => { const a = armStir(face(copy(BASE), 'happy')); const b = armStir(face(copy(BASE), 'happy'), 1); return [a, b]; },
  sleepy: () => { const a = face(copy(BASE), 'sleepy'); const b = face(copy(BASE), 'sleepy'); face(b, 'oh'); return [a, b]; },
  oops: () => { const a = face(copy(BASE), 'oh'); return [a, face(copy(a), 'blink')]; },
};
const frameCache = {};
const framesOf = (mood) => (frameCache[mood] ||= (MOODS[mood] || MOODS.idle)());
const groups = (frames, ox = 0, oy = 0) => frames.map((f, i) => `<g class="k${i}">${rects(f, ox, oy)}</g>`).join('');

// Bit on his own, e.g. for empty states. Moods: idle, happy, cheer, celebrate, cook, sleepy, oops.
export function mascot(mood = 'idle', size = 64) {
  return `<svg class="mc-bit mc-${mood}" viewBox="0 0 32 32" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true"><g class="mc-anim">${groups(framesOf(mood))}</g></svg>`;
}
export const mascotIdle = (s) => mascot('idle', s);
export const mascotHappy = (s) => mascot('happy', s);
export const mascotCheer = (s) => mascot('cheer', s);
export const mascotCook = (s) => mascot('cook', s);
export const mascotSleepy = (s) => mascot('sleepy', s);
export const mascotCelebrate = (s) => mascot('celebrate', s);

// ---------- the kitchen scene, 60x38 ----------
const SW = 60, SH = 38;
const POT = [
  '..OOOOOOOOOOOO..',
  '.OyYYYYYYYYYYZO.',
  'OOOOOOOOOOOOOOOO',
  'OOiimmmmmmmmmgOO',
  '.OimmmmmmmmmggO.',
  '.OimmmmmmmmmggO.',
  '.OmmmmmmmmmgggO.',
  '..OgggggggggHO..',
  '...OOOOOOOOOO...',
];
const SPOON = [
  ['O..', 'kO.', 'OkO', '.OkO', '..Ok'],
  ['.O..', '.kO.', '.OkO', '..OkO', '...Ok'],
];
const STEAM = [
  ['..7...1..', '.7...7...', '..1...7..', '...0.1...', '..1...0..', '...0.....'],
  ['...7.7...', '..1...7..', '.7...1...', '..1...0..', '...0.1...', '.....0...'],
];
const TREE = [
  '....Y....',
  '...yYZ...',
  '....9....',
  '...9e9...',
  '..9jeR9..',
  '..9eYe9..',
  '.9jeeeA9.',
  '.9eRjee9.',
  '9jeeeYee9',
  '9eAeeeRe9',
  '999999999',
  '...OVO...',
];
const PUMPKIN = [
  '.....xO....',
  '..OOOxOOO..',
  '.OloooooopO',
  'OloYoooYopO',
  'OlYYoooYYpO',
  'OoooooooppO',
  'OoYYYYYYopO',
  '.OpoYoYopO.',
  '..OOOOOOO..',
];
const PUMPKIN_S = ['..x..', '.OxO.', 'OlooO', 'OoopO', '.OOO.'];
const HEART = ['.zz.zz.', 'zWzzzzX', 'zzzzzzX', '.zzzzX.', '..zzX..', '...X...'];
const HEART_S = ['z.z', 'zzX', '.X.'];
const ZZZ = [['777', '..7', '.7.', '777'], ['77', '.7', '77']];

function skyFor(h) {
  if (h >= 5 && h < 11) return { k: 'morning', s1: '#7cc6ff', s2: '#ffd9a6', sun: '#ffe066', sun2: '#fff4c2' };
  if (h >= 11 && h < 17) return { k: 'afternoon', s1: '#3f9df2', s2: '#9fd6ff', sun: '#ffd23f', sun2: '#fff4c2' };
  if (h >= 17 && h < 21) return { k: 'evening', s1: '#4a2c74', s2: '#ff9a5c', sun: '#ff7a3d', sun2: '#ffc27a' };
  return { k: 'night', s1: '#0a0f2c', s2: '#1f2d5e', sun: '#e9eefc', sun2: '#b9c4e6' };
}
export function season(d = new Date()) {
  const m = d.getMonth(), day = d.getDate();
  if (m === 11) return 'winter';
  if (m === 9) return 'autumn';
  if (m === 1 && day >= 7 && day <= 21) return 'love';
  return '';
}

function sceneSvg(mood, sky, sea) {
  const g = grid(SW, SH);
  // wall tiles
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) g[y][x] = (y % 6 === 5 || x % 6 === 5) ? 'Q' : (y % 6 === 0 && x % 6 === 0) ? 'q' : 'w';
  // window with sky
  const wx = 36, wy = 1, ww = 20, wh = 11, mid = wy + 5;
  for (let y = wy; y < wy + wh; y++) for (let x = wx; x < wx + ww; x++) {
    const edge = y === wy || y === wy + wh - 1 || x === wx || x === wx + ww - 1;
    const frame = y === wy + 1 || y === wy + wh - 2 || x === wx + 1 || x === wx + ww - 2 || x === wx + 10 || x === wx + 9 || y === mid;
    g[y][x] = edge ? 'O' : frame ? (x === wx + 1 || y === wy + 1 ? 'v' : 'f') : (y < mid ? '2' : '3');
  }
  // sun, moon, stars and clouds only show through the glass
  const sky_ = (rows, x, y) => { const t = paint(grid(SW, SH), rows, x, y); t.forEach((r, j) => r.forEach((c, i) => { if (c !== '.' && (g[j][i] === '2' || g[j][i] === '3')) g[j][i] = c; })); };
  if (sky.k === 'night') {
    sky_(['.44.', '4455', '4455', '.55.'], wx + 13, wy + 2); // moon
    sky_(['6'], wx + 4, wy + 3); sky_(['6'], wx + 7, wy + 4); sky_(['.6.', '666', '.6.'], wx + 4, wy + 6); sky_(['6'], wx + 15, wy + 7);
  } else {
    const sy = sky.k === 'evening' ? wy + 6 : sky.k === 'morning' ? wy + 3 : wy + 2;
    sky_(['.44.', '4554', '4444', '.44.'], wx + 13, sy);
    if (sky.k !== 'evening') { sky_(['.77.', '7777'], wx + 3, wy + 3); sky_(['.7.', '777'], wx + 5, wy + 7); }
    else sky_(['55555555'], wx + 2, wy + 8);
  }
  // sill (snowy in winter)
  paint(g, ['O'.repeat(ww + 2), 'O' + 'u'.repeat(ww) + 'O', 'O' + 'U'.repeat(ww) + 'O', '.' + 'O'.repeat(ww) + '.'], wx - 1, wy + wh - 1);
  if (sea === 'winter') paint(g, ['..777.....7777...777..', '.7777778.7777778777778'], wx - 1, wy + wh - 3);
  // counter
  const cy = 29;
  for (let y = cy; y < SH; y++) for (let x = 27; x < SW; x++) {
    g[y][x] = y === cy ? 'O' : y === cy + 1 ? 'v' : y === cy + 2 ? 'u' : y === cy + 3 ? 'V' : (x === 27 ? 'O' : (x - 27) % 11 === 0 ? 'V' : y === cy + 5 && (x - 27) % 11 === 5 ? 'k' : 'U');
  }
  for (let x = 0; x < 27; x++) { g[SH - 2][x] = 'O'; g[SH - 1][x] = x % 4 < 2 ? 'q' : 'Q'; } // floor
  paint(g, POT, 31, cy - 8);
  // seasonal decor on the counter
  let decor = '';
  if (sea === 'winter') paint(g, TREE, 49, cy - 12);
  if (sea === 'autumn') { paint(g, PUMPKIN, 46, cy - 9); paint(g, PUMPKIN_S, 55, cy - 5); }
  if (sea === 'love') paint(g, HEART_S, 52, cy - 4);

  const frames = framesOf(mood);
  const bx = -1, by = SH - 34; // Bit stands on the floor at the left
  let anim = `<g class="mc-anim mc-${mood}">${groups(frames, bx, by)}</g>`;
  if (mood === 'cook') anim += `<g class="mc-anim mc-stir">${SPOON.map((s, i) => `<g class="k${i}">${rects(paint(grid(6, 6), s), 30, cy - 9 + i)}</g>`).join('')}</g>`;
  // steam always rises from the pot
  decor += `<g class="mc-anim mc-steam">${STEAM.map((s, i) => `<g class="k${i}">${rects(paint(grid(9, 6), s), 34, cy - 14)}</g>`).join('')}</g>`;
  if (sea === 'winter') {
    const lit = paint(grid(9, 12), TREE);
    paint(lit, ['R'], 5, 4); paint(lit, ['A'], 6, 6); paint(lit, ['Y'], 4, 7); paint(lit, ['R'], 2, 8); paint(lit, ['Y'], 7, 9); paint(lit, ['y.Z'], 3, 1);
    decor += `<g class="mc-anim mc-lights"><g class="k0"></g><g class="k1">${rects(lit, 49, cy - 12)}</g></g>`;
    // snow falling past the window (two copies so the loop is seamless)
    const flakes = [[2, 1], [7, 4], [12, 2], [16, 6], [4, 8], [10, 10], [15, 11], [1, 12], [8, 0], [13, 8]];
    const fl = (oy) => flakes.map(([x, y]) => `<rect x="${wx + 2 + x}" y="${wy + 2 + y + oy}" width="1" height="1" fill="${(x + y) % 3 ? PAL[7] : PAL[8]}"/>`).join('');
    decor += `<clipPath id="mcWin"><rect x="${wx + 2}" y="${wy + 2}" width="${ww - 4}" height="${wh - 4}"/></clipPath><g clip-path="url(#mcWin)"><g class="mc-snowfall">${fl(0)}${fl(-12)}</g></g>`;
  }
  if (sea === 'love') {
    decor += `<g class="mc-anim mc-hearts">${[0, 1].map((i) => `<g class="k${i}">${rects(paint(grid(7, 6), HEART), 27 + i * 2, 3 - i)}${rects(paint(grid(3, 3), HEART_S), 22 - i, 11 - i)}</g>`).join('')}</g>`;
  }
  if (mood === 'sleepy') decor += `<g class="mc-anim mc-zzz">${ZZZ.map((z, i) => `<g class="k${i}">${rects(paint(grid(3, 4), z), 26 + i * 3, 4 - i * 3)}</g>`).join('')}</g>`;
  return `<svg class="mc-scene-svg" viewBox="0 0 ${SW} ${SH}" width="${SW * 2.5}" height="${SH * 2.5}" shape-rendering="crispEdges" aria-hidden="true" style="--sky1:${sky.s1};--sky2:${sky.s2};--sun:${sky.sun};--sun2:${sky.sun2}">${rects(g)}${anim}${decor}</svg>`;
}

// ---------- what Bit says ----------
const TIPS = [
  'Salt pasta water like the sea. Well, almost.',
  'Let meat rest 5 min after cooking. Juicier!',
  'Toast spices in a dry pan to wake them up.',
  'A squeeze of lemon fixes a flat dish.',
  'Read the whole recipe before you start.',
  'Hot pan, then oil, then food. No sticking!',
  'Keep herbs in a glass of water, like flowers.',
  'Taste as you go. You’re the boss.',
  'Pat things dry for a crispier sear.',
  'Freeze leftover sauce in an ice cube tray.',
];
const SEASON_TIPS = {
  winter: ['Snow outside? Soup weather!', 'Cozy tip: warm your plates in a low oven.'],
  autumn: ['Roast pumpkin seeds with salt. Snack time!', 'Squash season! Roast it with maple and chilli.'],
  love: ['Cook for someone you love this week!', 'Chocolate + a pinch of salt = magic.'],
};
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const daySeed = (d) => d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate();
const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mascotMood(db, d = new Date()) {
  const h = d.getHours();
  const sky = skyFor(h);
  const planned = (db.plan?.days?.[today(d)] || []).map((id) => (db.recipes || []).find((r) => r.id === id)).filter(Boolean);
  const streak = streakNow(db);
  let left = 3, allDone = false;
  try { const { list } = questState(db); left = list.filter((q) => !q.done).length; allDone = left === 0; } catch { /* quests not ready */ }
  const m = d.getMonth(), day = d.getDate(), sea = season(d);

  let head = { morning: 'GOOD MORNING!', afternoon: 'HEY THERE, CHEF!', evening: 'GOOD EVENING!', night: 'STILL UP, CHEF?' }[sky.k];
  if (m === 11 && (day === 24 || day === 25)) head = 'MERRY CHRISTMAS!';
  else if (m === 11 && day === 31) head = 'HAPPY NEW YEAR’S EVE!';
  else if (m === 0 && day === 1) head = 'HAPPY NEW YEAR!';
  else if (m === 9 && day === 31) head = 'HAPPY HALLOWEEN!';
  else if (m === 1 && day === 14) head = 'HAPPY VALENTINE’S!';

  let line, mood;
  if (planned.length) {
    const r = planned[0];
    const link = `<a href="#/r/${escH(r.id)}">${escH(r.title)}</a>`;
    line = sky.k === 'night' ? `Tomorrow’s another tasty day. Tonight was ${link}.`
      : sky.k === 'morning' ? `Tonight’s menu: ${link}. Can’t wait!`
      : `Tonight we’re making ${link}. Let’s cook!`;
    mood = sky.k === 'night' ? 'sleepy' : sky.k === 'morning' ? 'happy' : 'cook';
  } else if (allDone) {
    line = streak > 1 ? `All quests done and a ${streak}-day streak. Legend!` : 'All quests done today. You’re on fire!';
    mood = 'celebrate';
  } else if (streak >= 2) {
    line = `🔥 ${streak}-day streak! Cook today to keep it sizzling.`;
    mood = streak >= 7 ? 'celebrate' : 'cheer';
  } else if (sky.k === 'night') {
    line = pick(['Midnight snack? I won’t tell… zzz', 'Plan tomorrow’s dinner in 📅, then sleep!'], daySeed(d));
    mood = 'sleepy';
  } else if (left && (daySeed(d) + h) % 2) {
    line = `${left} quest${left > 1 ? 's' : ''} left today. Let’s go!`;
    mood = sky.k === 'morning' ? 'happy' : 'idle';
  } else {
    const pool = sea && SEASON_TIPS[sea] ? [...SEASON_TIPS[sea], ...TIPS.slice(0, 3)] : TIPS;
    line = `Tip: ${pick(pool, daySeed(d) + h)}`;
    mood = sky.k === 'morning' ? 'happy' : 'idle';
  }
  if (sky.k === 'night' && mood !== 'celebrate') mood = 'sleepy';
  return { head, line, mood, sky, sea };
}

// The home hero card: Bit in his kitchen with a speech bubble.
export function mascotCard(db) {
  const d = new Date();
  const { head, line, mood, sky, sea } = mascotMood(db, d);
  return `<div class="panel mc-card mc-${sky.k}${sea ? ' mc-' + sea : ''}">
    ${sea === 'winter' ? '<i class="mc-snow" aria-hidden="true"></i><i class="mc-snow mc-snow2" aria-hidden="true"></i>' : ''}
    <button class="mc-scene" type="button" aria-label="Bit the chef. Tap for a tip">${sceneSvg(mood, sky, sea)}</button>
    <div class="mc-bubble" role="status"><b class="px">${escH(head)}</b><span class="mc-line">${line}</span></div>
  </div>`;
}

// Friendly empty state: a pose plus a message (HTML allowed).
export function mascotEmpty(mood, html, extraClass = '') {
  return `<div class="empty mc-empty ${extraClass}">${mascot(mood, 80)}<div class="mc-empty-text">${html}</div></div>`;
}

// Tap Bit: he hops and shares a random tip. One listener for the whole app.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.mc-scene');
    if (!btn) return;
    const card = btn.closest('.mc-card');
    const lineEl = card?.querySelector('.mc-line');
    if (lineEl) {
      const sea = season();
      const pool = [...TIPS, ...(SEASON_TIPS[sea] || [])];
      let t;
      do t = pick(pool, Math.floor(Math.random() * 1000)); while (pool.length > 1 && lineEl.textContent === 'Tip: ' + t);
      lineEl.textContent = 'Tip: ' + t;
    }
    btn.classList.remove('mc-hop');
    void btn.offsetWidth; // restart the hop
    btn.classList.add('mc-hop');
  });
}
