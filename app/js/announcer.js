// Dungeon mode's announcer: short voice lines for the big moments. Only
// plays in Dungeon mode with sounds on, one line at a time, and never
// more than once every few seconds so a burst of unlocks doesn't pile up.
import { isDungeon } from './style.js';

const LINES = { welcome: 'welcome', floor: 'floor', quest: 'quest', badge: 'badge', cooked: 'cooked' };
let on = true, last = 0, current = null;
export const setVoiceEnabled = (v) => { on = !!v; };
export function announce(name) {
  if (!on || !isDungeon() || !LINES[name] || typeof Audio === 'undefined') return;
  const now = Date.now();
  if (now - last < 2500) return;
  last = now;
  try {
    current?.pause();
    current = new Audio(`audio/${LINES[name]}.mp3`);
    current.volume = 0.9;
    current.play().catch(() => {}); // blocked autoplay just means silence, not an error
  } catch { /* no audio on this device */ }
}
