// Recipix logo (64×64, 128-bit detail): Chef Tomato, a smiling tomato in a
// chef's hat with three loose pixels around it. The pixels twinkle in the header.
// Drawn like late-console sprites: lit, rounded forms; ramps that shift hue
// (cool lavender shadows, warm highlights) instead of mixing in black;
// selective outlines in each part's own darkest colour; softer corner pixels
// that anti-alias the curves.
// Pure module (no DOM) so the icon script in /scripts can import it too.

export const LOGO_PIXELS = [
  '..........................MKKKKWWKKKKM..........................',
  '........................MKKLLLLLLWWWWKKM........................',
  '.......................MKLLLLLLLLWWWWVVKM.......................',
  '......................MKLLLLLLLLLWWWWWVVKM......................',
  '.................MKKMMKLLLLLLLLLWWWWWVVVMKMMKKM.................',
  '..............MKKKWWKKLLLLLLLLLWWWWWWVVVMMKKWWKKKM..............',
  '............MKKLLLLLWWLLLLLLLLWWWWWWVVVVMMLLLLWWWKKM............',
  '...........MKLLLLLLLWWLLLLLLLWWWWWWWVVVVMMMLLLWWWWVKM...........',
  '..........MKLLLLLLLLWWLLLLLWWWWWWWWVVVVMMMMLLLWWWWVVKM..SqqqS...',
  '..........KLLLLLLLLWWWWWWWWWWWWWWVVVVVMMMMMLLWWWWVVVMK..qaaQq...',
  '.........MKLLLLLLLWWWWWWWWWWWWWWVVVVVMMMMMMLWWWWWVVVMKM.qaAQq...',
  '.........KLLLLLLLWWWWWWWWWWWWWVVVVVVMMMMMMMWWWWWVVVMMMK.qQQQq...',
  '.........KWLLLLWWWWWWVWWWWWWVVVVVVVMMMMMMMMWWWWVVVVMMMK.SqqqS...',
  '.........KWWWWWWWWWWVVVVVVVVVVVVVVMMMMMMMMWWWWVVVVMMMMK.........',
  '.........KWWWWWWWWWVVVVVVVVVVVVVMMMMMMMMMMWWWVVVVMMMMMK.........',
  '.........KWWWWWWWVVVVVMVVVVVVMMMMMMMMMMMMWWVVVVVMMMMMMK.........',
  '.........KVWWWWVVVVVVMMMMMMMMMMMMMMMMMMMWVVVVVVMMMMMMMK.........',
  '.........MKVVVVVVVWWWWVVVVWWWWVMMMVVVVMMMMMMMMMMMMMMMKM.........',
  '..........KVVVVVVVWWWWVVVVWWWWVMMMVVVVMMMMMMMMMMMMMMMK..........',
  '...xppppx.MKMMMMMMWWWWVVVVWWWWVMMMVVVVMMMMMMMMMMMMMMKM..........',
  '...pbbbPp..MKMMMMMMWWWVVVVWWWWVMMMVVVVMMMMMMMMMMMMMKM...........',
  '...pbBBPp...MKKMMMMWWWVVVVWWWWVMMMVVVVMMMMMMMMMMMKKM...zJJJJJz..',
  '...pbBBPp.....MKKKMWWWVVVVWWWWVMMMVVVVMMMMMMMMKKKM.....JyyyyZJ..',
  '...pPPPPp........MKWWWVVVVWWWWVMMMVVVVMMMMMMMKM........JyLYYZJ..',
  '...xppppx.........KWWWVVVVWWWWVMMMVVVVMMMMMMMK.........JyYYYZJ..',
  '.................EKMMMVVVVMMMMVMMMMMMMMMMMMMMKE........JyYYYZJ..',
  '...............EFFLCCCCCCCCCCCCOOOOOOOOooooooEFFE......JZZZZZJ..',
  '.............tXXLLLCCCCCCCCCCCCOOOOOOOOooooooEREXXt....zJJJJJz..',
  '............EXuuuLLCCCCCCCCCCCCOOOOOOOOooooooEEuuuXE............',
  '...........EFLLuuutCCCCCCCCCCCCOOOOOOOOooooootuuuEDFE...........',
  '..........EFLLLLUUtCCCCCCCCCCCCOOOOOOOOooooootUUEDDDFE..........',
  '.........EFLLLLLEUUttttttttttttttttttttttttttUUEDDDDDFE.........',
  '........EFLLLGGGGEUUUUUUUEUUUUUUUUUUUEEUUUUUUUEDDDDDDDFE........',
  '........FGGGGGGGGGEUUUUEEGEUUUUUUUUUERREEUUUUEDDDDDDDDDF........',
  '.......EFGGGGGGGGGGETEEGGRRETTTTTTTERRRRREETEDDDDDDDDDDFE.......',
  '......EFGGGGGGGGGGGGEGGGRRRRETTTTTERRRRRRRREDDDDDDDDDDDDFE......',
  '......FGGGGGGGGGGGGGGGRRRRRRREtttERRRRRRRRRDDDDDDDDDDDDDEF......',
  '......FGGGGGGGGGGGGGRRRRRRRRRREtERRRRRRRRRDDDDDDDDDDDDDDEF......',
  '.....EFGGGGGGGGGGGRRRkkkRRRRRRRERRRRRRRRkkkDDDDDDDDDDDDEEFE.....',
  '.....FGGGGGGGGGRRRRRkLLkkRRRRRRRRRRRRRRkLLkkDDDDDDDDDDEEEEF.....',
  '.....FGGGGGRRRRRRRRRkLLkkRRRRRRRRRRRRRDkLLkkDDDDDDDDDEEEEEF.....',
  '.....FRRRRRRRRRRRRRRkkkkkRRRRRRRRRRRRDDkkkkkDDDDDDDDEEEEEEF.....',
  '.....FRRRRRRRRRRRRRRkkkkkRRRRRRRRRRDDDDkkkkkDDDDDDDEEEEEEEF.....',
  '.....FRRRRRRRRRRRRRRkkkLkRRRRRRRRRDDDDDkkkLkDDDDDDEEEEEEEEF.....',
  '.....FRRRRRRRRRRRRRRRkkkRRRRRRRRDDDDDDDDkkkDDDDDDEEEEEEEEEF.....',
  '.....FRRRRRRRRRRRRRRRRRRRRRRRRDDDDDDDDDDDDDDDDDDEEEEEEEEEEF.....',
  '.....FRRRRRRRRRRRRRRRRRRRRRRkDDDDDDDkDDDDDDDDDDEEEEEEEEEEEF.....',
  '.....EFRRRRRRReeeeeRRRRRRRDDkkDDDDDkkDDDDDDDDEeeeeeEEEEEEFE.....',
  '......FRRRRRReeeeeeeRRRRDDDDDkkkkkkkDDDDDDDDEeeeeeeeEEEEEF......',
  '......FRRRRRRReeeeeRRDDDDDDDDDkeeekDDDDDDDEEEEeeeeeEEEEEEF......',
  '......EFRRRRRRRRRDDDDDDDDDDDDDDkkkDDDDDDDEEEEEEEEEEEEEEEFE......',
  '.......EFRRRRDDDDDDDDDDDDDDDDDDDDDDDDDDEEEEEEEEEEEEEEEEFE.......',
  '........FDDDDDDDDDDDDDDDDDDDDDDDDDDDDEEEEEEEEEEEEEEEEEEF........',
  '........EFDDDDDDDDDDDDDDDDDDDDDDDDDEEEEEEEEEEEEEEEEEEEFE........',
  '.........EFDDDDDDDDDDDDDDDDDDDDDDEEEEEEEEEEEEEEEEEEEEFE.........',
  '..........EFDDDDDDDDDDDDDDDDDDDEEEEEEEEEEEEEEEEEEEEEFE..........',
  '...........EFDDDDDDDDDDDDDDDEEEEEEEEEEEEEEEEEEEEEEEFE...........',
  '............EFFDDDDDDDDDDEEEEEEEEEEEEEEEEEEEEEEEEFFE............',
  '..............EFDDDDDEEEEEEEEEEEEEEEEEEEEEEEEEEEFE..............',
  '...............EFFEEEEEEEEEEEEEEEEEEEEEEEEEEEEFFE...............',
  '.................EFFFEEEEEEEEEEEEEEEEEEEEEEFFFE.................',
  '....................EFFFEEEEEEEEEEEEEEEEFFFE....................',
  '.......................EFFFFFEEEEEEFFFFFE.......................',
  '............................EFFFFFFE............................',
];

// Each pixel letter: [themed CSS colour, default colour for PNG icons].
// Shades are mixed from the theme colours toward a fixed hue (purple shadows,
// warm light), so the logo follows any palette and keeps its shading.
const mix = (a, pct, b) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;
const red = 'var(--accent,#ff5d5d)';
const gold = 'var(--accent2,#facc15)', blue = 'var(--lane1,#38bdf8)', pink = 'var(--lane3,#f472b6)';
const SHADOW = '#2a1a5e', DEEP = '#14082e', WARM = '#fff0c2', PLUM = '#4c0555';
export const LOGO_TOKENS = {
  // hat (cloth stays white in every theme): shine, base, two shades, outline
  L: ['#ffffff', '#ffffff'],
  W: ['#f6eedd', '#f6eedd'],
  V: ['#dcc6a4', '#dcc6a4'],
  M: ['#a98c78', '#a98c78'],
  K: ['#4b3346', '#4b3346'],
  // tomato (follows the accent): light, base, two purple-shifted shades, outline
  G: [mix(red, 50, WARM), '#ffb8a3'],
  R: [red, '#ff5d5d'],
  D: [mix(red, 74, PLUM), '#d42f55'],
  E: [mix(red, 40, PLUM), '#8a1f55'],
  F: [mix(red, 24, DEEP), '#3f0d38'],
  // leaves: always green
  u: ['#d4f78f', '#d4f78f'], U: ['#72d13c', '#72d13c'], T: ['#2f9a48', '#2f9a48'], t: ['#1f6350', '#1f6350'], X: ['#0f3338', '#0f3338'],
  // hat band
  c: [mix(blue, 30, 'white'), '#d3f6ff'], C: [blue, '#38bdf8'], O: [mix(blue, 65, SHADOW), '#2572d4'], o: [mix(blue, 42, SHADOW), '#25409c'], N: [mix(blue, 25, DEEP), '#141d5c'],
  // face: eyes and mouth, cheeks and tongue
  k: ['#1e1240', '#1e1240'], e: [mix(pink, 80, 'white'), '#ff9cc9'],
  // the three pixels: light, base, shade, corner, outline
  y: [mix(gold, 45, WARM), '#fff4a3'], Y: [gold, '#ffc62a'], Z: [mix(gold, 70, '#b83a00'), '#f08a00'], z: [mix(gold, 50, '#7a1f10'), '#b4471a'], J: [mix(gold, 30, DEEP), '#5a1f1f'],
  a: [mix(blue, 30, 'white'), '#d3f6ff'], A: [blue, '#38bdf8'], Q: [mix(blue, 65, SHADOW), '#2572d4'], S: [mix(blue, 42, SHADOW), '#25409c'], q: [mix(blue, 25, DEEP), '#141d5c'],
  b: [mix(pink, 35, 'white'), '#ffe3f2'], B: [pink, '#ff9cc9'], P: [mix(pink, 75, SHADOW), '#e05f9f'], x: [mix(pink, 52, SHADOW), '#a3367f'], p: [mix(pink, 30, DEEP), '#4e1442'],
};
const TWINKLE = Object.fromEntries([['Y', 'yYZzJ'], ['A', 'aAQSq'], ['B', 'bBPxp']].flatMap(([k, set]) => [...set].map(ch => [ch, k])));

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
