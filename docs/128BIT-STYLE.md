# The 128bit look

Recipix (formerly bitrecipe) is the reference for every 128bit app. "128-bit" means detailed pixel
art in the style of late 16/32-bit console games: fine pixels with shading and
outlines, not chunky 8-bit blocks. Copy these rules (and the files listed) into
other 128bit projects.

## Type
- **Pixel font: Jersey 10** (SIL Open Font License, `app/fonts/Jersey10.woff2` + `Jersey10-OFL.txt`).
  Load it once with `size-adjust: 135%` so ordinary CSS sizes read well:
  ```css
  @font-face { font-family: 'Pixel'; src: url('../fonts/Jersey10.woff2') format('woff2'); font-display: swap; size-adjust: 135%; }
  :root { --px: 'Pixel', ui-monospace, monospace; }
  ```
- Use it for headings, buttons, labels, numbers and tags, at 12–21px. It has one weight:
  never fake-bold it (`font-synthesis: none`).
- Body text, ingredient lists and long reading stay in the system sans-serif.
- Don't use Press Start 2P or other 8-bit block fonts.

## Pixel art
- **Logos are 64×64 pixels**: fine enough that forms read as lit and rounded, not blocky.
  Sprites stay 14–20 px wide. Both are drawn as text maps (one letter per pixel) and
  rendered as SVG with `shape-rendering="crispEdges"`, so they stay sharp at any size.
- Shade like late-console sprites (the Recipix logo is the example, `app/js/logo.js`):
  - **Ramps of 4–6 steps per material**, lit from the upper left, with a 1–2 px white shine.
  - **Hue-shift the ramp**: shadows move toward purple/blue, highlights toward warm
    yellow. Never darken by mixing in plain black.
  - **Selective outlines**: each part is outlined in its own darkest colour, not one black line.
    Inner lines between overlapping parts use the far part's deep shade.
  - **Hand anti-aliasing**: outline pixels that touch a shape only at a corner take a
    softer step of the ramp, so curves read smooth without blurring.
  - No dithering unless one more ramp step can't do the job.
- Colours come from the theme tokens. Shades are mixed from them, so art follows whatever
  colours the user picks:
  `color-mix(in srgb, var(--accent-deep) 60%, black)` for deep shade,
  `color-mix(in srgb, var(--accent2) 55%, white)` for light tints.
  Keep a plain hex fallback for each letter for exported PNGs (icons, share cards).
- See `app/js/logo.js` (logo + tokens) and `app/js/sprites.js` (chef, flame, trophy).

## Food icons
- 24×24, drawn from lit shapes by `scripts/food-art.py` into `app/js/food-art.js` (re-run after
  changing a shape). Same rules as the logo. Food keeps its real colours whatever the theme
  (an egg is yellow); the tiles and wells around it follow the theme.

## UI chrome
- Windows (`app/css/hd.css`): shaded in flat bands (light strip on top, darker base), a 2px inner
  highlight top-left, a 4px dark base, corners stepped twice (4px then 2px) with the outline
  following the step, and a 3px hard shadow that steps too.
- Buttons get a lighter top band over their base colour, like lit plastic.
- Borders 2px, solid or dashed. Hard drop shadows of 3px (`3px 3px 0 #0006`), never blurred.
- Buttons: flat colour with a 3px darker "ledge" underneath (`box-shadow: 0 3px 0 var(--accent-deep)`).
- Motion uses `steps()` timing (pixel-snappy), and respects reduced motion.
- Colours are always user-changeable: everything reads CSS variables
  (`--bg --panel --ink --muted --edge --accent --accent-deep --accent2 --lane1..3 --good`).

## Dungeon mode

An optional style, switched on in Settings › Look & feel. It is an original
dungeon-crawler look: no logos, characters or art from any existing book or game.

- **Scope.** Everything visual is in `app/css/dungeon.css`, scoped to
  `html[data-style="dungeon"]`; `app/js/style.js` holds the switch (`isDungeon()`, `D(classic, dungeon)`
  for copy). Turning it on saves the current theme in `db.prefs.themeBefore` and picks the
  `dungeon` preset; turning it off restores the saved theme. The palette can still be changed while it's on.
- **The crawler.** `CRAWLER` in `mascot.js` is drawn on Bit's 32×32 grid with the face rows in the
  same place, so every mood and arm pose works on him: pot helmet with a plume, stubble and a scar,
  leather jerkin with strap and buckle, iron pauldron, sword hilt over the shoulder.
- **The room.** `sceneDungeon()`: brick wall (8×4 bricks, offset rows, moss low down), barred arched
  window that still shows the real sky, two flickering torches, cauldron over a fire with green
  bubbles, chest, skull and bones. No seasonal decor in the dungeon.
- **Word art.** `wordmark.js` draws RECIPIX in 9 px carved-gold letters: lit top edge, dark
  underside, a glint on each top-left corner, outline and 1 px drop shadow, tinted from `--accent2`.
- **The System.** Toasts and the mascot bubble become System message boxes. Its lines are dry and a
  bit rude but always useful; keep new ones that way.
- **Announcer audio.** `app/audio/*.mp3` (ElevenLabs) play through `announcer.js` only in Dungeon mode
  with sounds on, at most one line every 2.5 s: welcome, new floor, quest, achievement, recipe cleared.
