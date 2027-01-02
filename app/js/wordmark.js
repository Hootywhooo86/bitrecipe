// Dungeon mode word art: "RECIPIX" in chunky carved-gold pixel letters,
// 9 px tall. Each stroke is lit from above (bright top edge, dark underside),
// outlined, and dropped onto a 1 px shadow, like a title screen. Colours come
// from the theme (the gold is the highlight colour), so palettes still apply.

const FONT = {
  R: ['XXXXXX.', 'XX...XX', 'XX...XX', 'XX..XX.', 'XXXXX..', 'XX.XX..', 'XX..XX.', 'XX...XX', 'XX...XX'],
  E: ['XXXXXXX', 'XX.....', 'XX.....', 'XXXXX..', 'XX.....', 'XX.....', 'XX.....', 'XX.....', 'XXXXXXX'],
  C: ['.XXXXX.', 'XX...XX', 'XX.....', 'XX.....', 'XX.....', 'XX.....', 'XX.....', 'XX...XX', '.XXXXX.'],
  I: ['XXXXXX', '..XX..', '..XX..', '..XX..', '..XX..', '..XX..', '..XX..', '..XX..', 'XXXXXX'],
  P: ['XXXXXX.', 'XX...XX', 'XX...XX', 'XX...XX', 'XXXXXX.', 'XX.....', 'XX.....', 'XX.....', 'XX.....'],
  X: ['XX...XX', 'XX...XX', '.XX.XX.', '..XXX..', '..XXX..', '..XXX..', '.XX.XX.', 'XX...XX', 'XX...XX'],
};

const mix = (a, pct, b) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;
const GOLD = 'var(--accent2,#f0c04a)';
const COL = {
  L: '#fffbe6',
  y: mix(GOLD, 45, '#fff6d0'),
  Y: GOLD,
  Z: mix(GOLD, 62, '#7a2a00'),
  z: mix(GOLD, 38, '#3a1000'),
  O: mix('var(--bg,#0d0b0f)', 40, '#050304'),
  S: 'rgba(0,0,0,.55)',
};

function layout(text) {
  const H = 9, PAD = 2;
  const letters = [...text.toUpperCase()].map((ch) => FONT[ch]).filter(Boolean);
  const w = letters.reduce((n, l) => n + l[0].length, 0) + (letters.length - 1) + PAD * 2;
  const h = H + PAD * 2;
  const on = Array.from({ length: h }, () => Array(w).fill(false));
  let x0 = PAD;
  for (const l of letters) {
    l.forEach((row, y) => [...row].forEach((c, x) => { if (c === 'X') on[y + PAD][x0 + x] = true; }));
    x0 += l[0].length + 1;
  }
  return { on, w, h };
}

export function wordmarkSvg(text = 'Recipix', height = 26) {
  const { on, w, h } = layout(text);
  const at = (x, y) => y >= 0 && y < h && x >= 0 && x < w && on[y][x];
  const g = Array.from({ length: h }, () => Array(w).fill('.'));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (at(x, y)) {
      const band = y - 2; // 0..8 inside the letters
      let c = band <= 1 ? 'y' : band <= 5 ? 'Y' : 'Z';
      if (!at(x, y - 1)) c = 'y'; // lit top edge of every stroke
      if (!at(x, y + 1)) c = band >= 6 ? 'z' : 'Z'; // dark underside
      if (!at(x, y - 1) && !at(x - 1, y)) c = 'L'; // a glint on each top-left corner
      g[y][x] = c;
    } else if ([-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => at(x + dx, y + dy)))) g[y][x] = 'O';
  }
  // 1 px drop shadow down-right of the outline
  const sh = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] !== '.' && (x + 1 >= w || y + 1 >= h || g[y + 1]?.[x + 1] === '.')) sh.push([x + 1, y + 1]);
  let out = sh.map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${COL.S}"/>`).join('');
  g.forEach((row, y) => {
    for (let x = 0; x < w;) {
      let e = x + 1;
      while (e < w && row[e] === row[x]) e++;
      if (row[x] !== '.') out += `<rect x="${x}" y="${y}" width="${e - x + 0.02}" height="1.02" fill="${COL[row[x]]}"/>`;
      x = e;
    }
  });
  const W = w + 1, Hh = h + 1;
  return `<svg class="wordmark" viewBox="0 0 ${W} ${Hh}" height="${height}" width="${Math.round((height * W) / Hh)}" shape-rendering="crispEdges" role="img" aria-label="${text}">${out}</svg>`;
}
