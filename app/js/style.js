// The app's art style: 'classic' (the kitchen) or 'dungeon' (Dungeon mode:
// stone walls, torchlight, a crawler instead of the chef, system messages).
// A tiny shared flag so art modules can ask without needing the database.

let style = 'classic';

export const isDungeon = () => style === 'dungeon';
export const styleName = () => style;

export function setStyle(s) {
  style = s === 'dungeon' ? 'dungeon' : 'classic';
  if (typeof document !== 'undefined') document.documentElement.dataset.style = style;
}

// Pick the words for the current style: D('COOKBOOK', 'LOOT LOG').
export const D = (classic, dungeon) => (style === 'dungeon' ? dungeon : classic);
