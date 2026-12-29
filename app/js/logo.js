// Recipix logo (64×64, 128-bit detail): a chef's hat with three pixels popping
// off it, i.e. recipes made of pixels. The pixels twinkle in the header.
// Drawn like late-console sprites: lit, rounded forms; ramps that shift hue
// (cool lavender shadows, warm highlights) instead of mixing in black;
// selective outlines in each part's own darkest colour; softer corner pixels
// that anti-alias the curves.
// Pure module (no DOM) so the icon script in /scripts can import it too.

export const LOGO_PIXELS = [
  '......................................................ZJJJJJJJJZ',
  '......................................................JyyyyyyyZJ',
  '......................................................JyLyYYYYZJ',
  '......................................................JyyYYYYYZJ',
  '......................................................JyYYYYYYZJ',
  '......................................................JyYYYYYYZJ',
  '.................................................QqqqqJyYYYYYYZJ',
  '.................................................qaaaaaQYYYYYYZJ',
  '.................................................qaLaAAQZZZZZZZJ',
  '.........................NKKKKKKKKKKN............qaaAAAQqJJJJJJZ',
  '.......................NKKLLLWWWWWWVKKN..........qaAAAAQq.......',
  '......................NKLLLLLLWWWWWVVVKN.........qaAAAAQq.......',
  '.....................NKLLLLLLLWWWWWWVVVKN........qQQQQQQq.......',
  '....................NKLLLLLLLWWWWWWWVVVMKN..PppppQqqqqqqQ.......',
  '...................NKLLLLLLLLWWWWWWVVVVMMKN.pbbbPp..............',
  '...................KLLLLLLLLWWWWWWWVVVVMMMKNpbBBPp..............',
  '..................NKLLLLLLLWWWWWWWVVVVVMMMNKpbBBPp..............',
  '..................KWLLLLLLWWWWWWWWVVVVMMMMNKpPPPPp..............',
  '..................KMMMMMMWWWWWWWWVVVVMNNNNNKPppppP..............',
  '..............NKKKKNNNNMMMMWWWWWVVVMMNNNNNNKKKKN................',
  '............NKKLLWWWWWVNNMMMWWWVVVMMNNNLLWWWWWVKKN..............',
  '...........NKLLLLLWWWWWVVNMMMWVVVMMMNLLLLLWWWWWVVKN.............',
  '..........NKLLLLLLWWWWWVVVNMMMVVMMMNLLLLLLWWWWWVVVKN............',
  '.........NKLLLLLLWWWWWWVVVMNMMMMMMNLLLLLLWWWWWWVVVMKN...........',
  '........NKLLLLLLLWWWWWVVVVMMNMMMNNLLLLLLLWWWWWVVVVMMKN..........',
  '........KLLLLLLLWWWWWWVVVMMMNNMNNLLLLLLLWWWWWWVVVMMMNK..........',
  '........KWLLLLWWWWWWWVVVVMMMNNNNNWLLLLWWWWWWWVVVVMMMNK..........',
  '.......NKWWWWWWWWWWWVVVVMMMNNNNNNWWWWWWWWWWWVVVVMMMNNKN.........',
  '.......KWWWWWWWWWWWVVVVVMMMNNNNNWWWWWWWWWWWVVVVVMMMNNNK.........',
  '.......KWWWWWWWWWWVVVVVMMMMNNNNNWWWWWWWWWWVVVVVMMMMNNNK.........',
  '.......KWWWWWWWWWVVVVVMMMMNNNNNNWWWWWWWWWVVVVVMMMMNNNNK.........',
  '.......KVWWWWWWVVVVVVMMMMNNNNNNNVWWWWWWVVVVVVMMMMNNNNNK.........',
  '.......KVVVVVVVVVVVVMMMMNNNNNNNNVVVVVVVVVVVVMMMMNNNNNNK.........',
  '.......NKVVVVVVVVVMMMMMNNNNNNNNNNVVVVVVVVVMMMMMNNNNNNKN.........',
  '........KVVVVVVVMMMMMMNNNNNNNNNNNVVVVVVVMMMMMMNNNNNNNK..........',
  '........KMMVVMMMMMMMMNNNNNNNNNNNNMMVVMMMMMMMMNNNNNNNNK..........',
  '........NKMMMMMMMMMNNNNNNNNNNMMMMNMMMMMMMMMNNNNNNNNNKN..........',
  '.........NKMMMMMNNNNNNNNNNNNMMMMMNNMMMMMNNNNNNNNNNNKN...........',
  '..........NKNNNNNNNNNNNNNNNMMMVVMNNNNNNNNNNNNNNNNNKN............',
  '...........NKNNNNNNNNNNNNNMMMVVVVNNNNNNNNNNNNNNNNKN.............',
  '............NKNNNNNNNNNNNMMMVVVVVMNNNNNNNNNNNNNNNK..............',
  '.............KMNNNNNNNNMMMMVVVVVVMMNNNNNNNNNNNNNNK..............',
  '.............KMMMMMMMMMMMMMMMMMMMMMMMNNNNNNNNNNNNK..............',
  '.............KNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNKN..............',
  '.............NKFDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDFN...............',
  '...............FHHHGHHHHHGHHHHGHGGGRGGGGGRGRRRRF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FGGGRGGGGGRHGGGRGRRRDRRRRRDRDDDDF................',
  '...............FDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDF................',
  '...............FEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEFE................',
  '...............EFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFE.................',
  '................................................................',
  '................................................................',
  '................................................................',
];

// Each pixel letter: [themed CSS colour, default colour for PNG icons].
// Shades are mixed from the theme colours toward a fixed hue (purple shadows,
// warm light), so the logo follows any palette and keeps its shading.
const mix = (a, pct, b) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;
const ink = 'var(--ink,#f6f2ff)', red = 'var(--accent,#ff5d5d)';
const gold = 'var(--accent2,#facc15)', blue = 'var(--lane1,#38bdf8)', pink = 'var(--lane3,#f472b6)';
const SHADOW = '#2a1a5e', DEEP = '#14082e', WARM = '#fff0c2';
export const LOGO_TOKENS = {
  // chef's hat: shine, base, three cool shades, outline
  L: ['#ffffff', '#ffffff'],
  W: [ink, '#f6f2ff'],
  V: [mix(ink, 82, SHADOW), '#d9d1f2'],
  M: [mix(ink, 62, SHADOW), '#ab9fd6'],
  N: [mix(ink, 42, SHADOW), '#7a6bb0'],
  K: [mix(ink, 18, DEEP), '#3b2d6e'],
  // band: warm highlight, light, base, two purple-shifted shades, outline
  H: [mix(red, 35, WARM), '#ffd9a8'],
  G: [mix(red, 70, WARM), '#ff8f6b'],
  R: [red, '#ff5d5d'],
  D: [mix(red, 72, SHADOW), '#c9345a'],
  E: [mix(red, 50, SHADOW), '#8a1f55'],
  F: [mix(red, 28, DEEP), '#4a0f3d'],
  // the three pixels: light, base, shade, outline
  y: [mix(gold, 45, WARM), '#fff1a8'], Y: [gold, '#facc15'], Z: [mix(gold, 70, '#b83a00'), '#d97a06'], J: [mix(gold, 35, DEEP), '#7a3208'],
  a: [mix(blue, 40, 'white'), '#c4f1ff'], A: [blue, '#38bdf8'], Q: [mix(blue, 65, SHADOW), '#2563c9'], q: [mix(blue, 30, DEEP), '#1e2a78'],
  b: [mix(pink, 40, 'white'), '#ffd1ea'], B: [pink, '#f472b6'], P: [mix(pink, 70, SHADOW), '#b8327f'], p: [mix(pink, 35, DEEP), '#5c1450'],
};
const TWINKLE = { y: 'Y', Y: 'Y', Z: 'Y', J: 'Y', a: 'A', A: 'A', Q: 'A', q: 'A', b: 'B', B: 'B', P: 'B', p: 'B' };

// themed=true colours pixels with CSS variables so the logo follows the
// user's theme; themed=false bakes in the default colours (for PNG icons).
// One <path> per colour (runs of pixels merged) keeps the 64×64 SVG small.
export function logoSvg({ size = 64, themed = true, bg = null, pad = 0 } = {}) {
  const w = LOGO_PIXELS[0].length;
  pad *= w / 16; // pad is given in old 16-px logo units
  const n = w + pad * 2;
  const runs = {};
  LOGO_PIXELS.forEach((row, y) => {
    if (row.length !== w) throw new Error(`logo row ${y} is ${row.length} wide`);
    for (let x = 0; x < w; ) {
      const ch = row[x];
      let end = x + 1;
      while (end < w && row[end] === ch) end++;
      if (ch !== '.') (runs[ch] ||= []).push(`M${x + pad} ${y + pad}h${end - x}v1h${x - end}z`);
      x = end;
    }
  });
  let paths = '';
  for (const [ch, d] of Object.entries(runs)) {
    const [css, fallback] = LOGO_TOKENS[ch];
    const fill = themed ? `style="fill:${css}"` : `fill="${fallback}"`;
    const cls = TWINKLE[ch] ? ` class="st st${TWINKLE[ch]}"` : '';
    paths += `<path${cls} d="${d.join('')}" ${fill}/>`;
  }
  const back = bg ? `<rect width="${n}" height="${n}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="Recipix">${back}${paths}</svg>`;
}
