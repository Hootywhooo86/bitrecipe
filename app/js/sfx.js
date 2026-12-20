// Chiptune sound effects and haptics, synthesized with WebAudio (no files).
// Square / triangle / noise voices with short envelopes, kept quiet.
// Nothing plays until the user has touched the app, and nothing plays (or
// buzzes) while disabled. Every sound that plays is also logged to
// window.__sfxLog so tests can check what fired.

const VOL = 0.07; // master volume, low by default
let enabled = true;
let gestured = false;
let ctx = null;
let master = null;
let noiseBuf = null;
let pendingTap = null;
let last = { name: '', pri: -1, at: 0 };

// note name -> Hz (A4 = 440)
const N = (n) => {
  const m = /^([A-G])(#?)(\d)$/.exec(n);
  const i = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] ? 1 : 0) + (m[3] - 4) * 12;
  return 440 * 2 ** (i / 12);
};

// Each sound: list of [type, freq | [from, to], start s, length s, gain] plus
// a haptic pattern and a priority (a lower-priority sound right after a
// higher one is dropped so piled-up events never double-play).
const SOUNDS = {
  tap: { pri: 0, buzz: 0, v: [['square', [1200, 900], 0, 0.035, 0.35]] },
  tick: { pri: 1, buzz: 8, v: [['square', N('E6'), 0, 0.04, 0.5], ['square', N('B6'), 0.04, 0.06, 0.45]] },
  untick: { pri: 1, buzz: 0, v: [['square', N('B5'), 0, 0.04, 0.4], ['square', N('E5'), 0.04, 0.06, 0.35]] },
  whoosh: { pri: 1, buzz: 0, v: [['noise', [3000, 500], 0, 0.14, 0.18]] },
  coin: { pri: 2, buzz: 12, v: [['square', N('B5'), 0, 0.07, 0.5], ['square', N('E6'), 0.07, 0.22, 0.5]] },
  timerStart: { pri: 2, buzz: [10, 40, 10], v: [['triangle', N('C5'), 0, 0.08, 0.8], ['triangle', N('G5'), 0.09, 0.08, 0.8], ['square', N('C6'), 0.18, 0.12, 0.35]] },
  error: { pri: 2, buzz: [30, 40, 30], v: [['square', [220, 140], 0, 0.12, 0.45], ['square', [180, 110], 0.14, 0.16, 0.45]] },
  quest: { pri: 3, buzz: [15, 30, 15], v: [['square', N('G5'), 0, 0.08, 0.45], ['square', N('C6'), 0.08, 0.08, 0.45], ['square', N('E6'), 0.16, 0.08, 0.45], ['square', N('G6'), 0.24, 0.22, 0.45], ['triangle', N('C4'), 0, 0.46, 0.7]] },
  badge: { pri: 4, buzz: [20, 40, 20, 40, 60], v: [
    ['square', N('C5'), 0, 0.1, 0.4], ['square', N('C5'), 0.12, 0.06, 0.4], ['square', N('C5'), 0.2, 0.06, 0.4], ['square', N('F5'), 0.28, 0.4, 0.45],
    ['square', N('A5'), 0.28, 0.4, 0.3], ['triangle', N('F3'), 0.28, 0.4, 0.8], ['noise', [6000, 6000], 0.28, 0.05, 0.12]] },
  levelUp: { pri: 5, buzz: [30, 50, 30, 50, 90], v: [
    ['square', N('C5'), 0, 0.07, 0.4], ['square', N('E5'), 0.07, 0.07, 0.4], ['square', N('G5'), 0.14, 0.07, 0.4], ['square', N('C6'), 0.21, 0.07, 0.4],
    ['square', N('E6'), 0.28, 0.07, 0.4], ['square', N('G6'), 0.35, 0.07, 0.4], ['square', N('C7'), 0.42, 0.32, 0.35],
    ['triangle', N('C3'), 0, 0.2, 0.8], ['triangle', N('G3'), 0.21, 0.2, 0.8], ['triangle', N('C4'), 0.42, 0.32, 0.8]] },
};
export const NAMES = Object.keys(SOUNDS);

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = VOL;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  // chunky 'NES' noise: hold each random value for a few samples
  for (let i = 0, v = 0; i < d.length; i++) { if (i % 6 === 0) v = Math.random() * 2 - 1; d[i] = v; }
  return ctx;
}

function voice(ac, [type, f, start, len, gain]) {
  const t0 = ac.currentTime + 0.005 + start;
  const [f0, f1] = Array.isArray(f) ? f : [f, f];
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.004);
  g.gain.setValueAtTime(gain, t0 + len * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  g.connect(master);
  let src;
  if (type === 'noise') {
    src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(f0, t0);
    bp.frequency.exponentialRampToValueAtTime(f1, t0 + len);
    src.connect(bp); bp.connect(g);
  } else {
    src = ac.createOscillator();
    src.type = type;
    src.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) src.frequency.exponentialRampToValueAtTime(f1, t0 + len);
    src.connect(g);
  }
  src.start(t0);
  src.stop(t0 + len + 0.02);
}

function now() { return performance.now(); }

function playNow(name) {
  const s = SOUNDS[name];
  if (!s || !enabled || !gestured) return false;
  const t = now();
  // drop a weaker sound that lands right on top of a stronger one
  if (s.pri < last.pri && last.pri >= 2 && t - last.at < 350) return false;
  if (name === last.name && t - last.at < 40) return false;
  last = { name, pri: s.pri, at: t };
  (window.__sfxLog ||= []).push(name);
  if (s.buzz) buzz(s.buzz);
  try {
    const ac = audio();
    if (!ac) return true;
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    for (const v of s.v) voice(ac, v);
  } catch { /* audio unavailable: stay silent */ }
  return true;
}

// Play a named sound. 'tap' is deferred a moment and cancelled if a more
// specific sound (tick, timer, whoosh...) plays for the same press.
export function play(name) {
  if (!enabled || !gestured) return false;
  if (name === 'tap') {
    clearTimeout(pendingTap);
    pendingTap = setTimeout(() => { pendingTap = null; playNow('tap'); }, 45);
    return true;
  }
  if (pendingTap) { clearTimeout(pendingTap); pendingTap = null; }
  return playNow(name);
}

// The sound for a celebration banner.
export function celebrate(head = '', big = false) {
  const h = head.toUpperCase();
  return play(/LEVEL/.test(h) ? 'levelUp' : /BADGE/.test(h) ? 'badge' : /STREAK|ALL QUESTS/.test(h) || big ? 'levelUp' : 'quest');
}

export function buzz(pattern) {
  if (!enabled || !gestured || !pattern) return false;
  try { return navigator.vibrate ? navigator.vibrate(pattern) : false; } catch { return false; }
}

export function setEnabled(on) {
  enabled = !!on;
  if (!enabled) {
    clearTimeout(pendingTap); pendingTap = null;
    try { navigator.vibrate?.(0); } catch { /* ignore */ }
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  }
}
export const isEnabled = () => enabled;

// A pixel "+XP" that floats up from the bottom of the screen (skipped in calm mode).
export function floatXP(xp) {
  if (!xp || document.documentElement.classList.contains('calm')) return;
  const el = document.createElement('div');
  el.className = 'xpfloat px';
  el.textContent = `+${xp} XP`;
  document.body.append(el);
  setTimeout(() => el.remove(), 1300);
}

// Audio may only start after a user gesture.
const unlock = () => {
  gestured = true;
  if (enabled) { try { const ac = audio(); if (ac?.state === 'suspended') ac.resume().catch(() => {}); } catch { /* ignore */ } }
};
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));
