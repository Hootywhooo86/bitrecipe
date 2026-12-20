// TRACK MAP: bitrecipe's own recipe grid.
//
// Cooking for Engineers draws a wide table: ingredients on the left, steps
// as boxes that span them. Great on paper, cramped on a phone, and it can't
// show *time*. The Track Map is vertical and phone-first:
//   - every vessel/job is a TRACK (Dry bowl, Mixer, Oven) drawn as a pixel
//     rail on the left, each with its own letter AND line pattern (never
//     colour alone);
//   - steps hang off their track in the order you do them;
//   - when two things combine, the rail physically joins the other one;
//   - when two rails run side by side, you can do both at once ("meanwhile");
//   - amounts are written inside each step, scaled and converted live;
//   - hands-off steps (chill, bake) are dashed, with a one-tap named timer.

import { amountText, itemText, minutesText } from './units.js';
import { flame, sprite } from './sprites.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// "{flour}" -> "<b>2¼ cups flour</b>"
export function renderText(text, recipe, ctx) {
  return esc(text).replace(/\{([\w-]+)(?:\*([\d.]+))?\}/g, (all, id, part) => {
    const ing = recipe.ingredients.find((i) => i.id === id);
    if (!ing) return '';
    const p = part ? parseFloat(part) : 1;
    const amt = amountText(ing, ctx.factor, ctx.system, p);
    const name = esc(itemText(ing, ctx.factor, p));
    if (ing.loose) return `<b class="amt">${name}</b> <i class="loose">(${esc(ing.loose)})</i>`;
    if (amt == null) return `<b class="amt missing" title="${esc(ing.note || 'Amount missing')}">?? ${name}</b>`;
    return `<b class="amt">${esc(amt)} ${name}</b>`;
  });
}

export function laneIndex(recipe) {
  const order = [];
  for (const s of recipe.steps) if (!order.includes(s.lane)) order.push(s.lane);
  for (const l of recipe.lanes) if (!order.includes(l.id)) order.push(l.id);
  return order;
}

// For each lane: first and last row it is "live" on the rail.
export function laneSpans(recipe) {
  const spans = {};
  recipe.steps.forEach((s, i) => {
    const touch = (id) => {
      spans[id] = spans[id] || { start: i, end: i };
      spans[id].end = i;
    };
    touch(s.lane);
    (s.merges || []).forEach(touch);
  });
  return spans;
}

// Biggest number of tracks running at the same moment.
export function maxParallel(recipe) {
  const spans = laneSpans(recipe);
  let best = 1;
  recipe.steps.forEach((_, i) => {
    const n = Object.values(spans).filter((sp) => sp.start <= i && i < sp.end).length;
    best = Math.max(best, n);
  });
  return best;
}

const COL = 30; // px per track column
const cx = (k) => k * COL + 15; // centre line of track k

// 128-bit pixel glyphs for the map (text maps, coloured by theme tokens).
const CHECK = [
  '.......KK',
  '......KKK',
  'KK...KKK.',
  'KKK.KKK..',
  '.KKKKK...',
  '..KKK....',
];
const CLOCK = [
  '..OOOOO..',
  '.OLyyyyO.',
  'OLyyOyyYO',
  'OyyyOyyYO',
  'OyyyOOOYO',
  'OyyyyyyYO',
  'OYyyyyYYO',
  '.OYYYYYO.',
  '..OOOOO..',
];
const FLAG = [
  'OOOOOOOOO.',
  'OWWKKWWKO.',
  'OWWKKWWKO.',
  'OKKWWKKWO.',
  'OKKWWKKWO.',
  'OOOOOOOOO.',
  'OM........',
  'OM........',
  'OM........',
  'OM........',
  'OOO.......',
];
const check = (size = 11) => sprite([CHECK], { size, cls: 'chk' });
const clock = (size = 12) => sprite([CLOCK], { size, cls: 'clk' });
const flag = (size = 14) => sprite([FLAG], { size, cls: 'flg' });

export function laneName(recipe, id) {
  return recipe.lanes.find((l) => l.id === id)?.name || `Track ${id}`;
}

export function renderLegend(recipe) {
  const order = laneIndex(recipe);
  return `<div class="legend">${order
    .map((id, k) => `<span class="lg"><i class="sw lane-${k + 1}"></i><b class="tag lane-${k + 1}">${esc(id)}</b>${esc(laneName(recipe, id))}</span>`)
    .join('')}</div>`;
}

// One rail piece. Vertical pieces run between rows; horizontal ones are switches.
const rail = (dir, k, style, extra = '') => `<i class="seg ${dir} rail lane-${k + 1}${extra}" style="${style}"></i>`;

export function renderTrackMap(recipe, ctx) {
  const order = laneIndex(recipe);
  const col = Object.fromEntries(order.map((id, k) => [id, k]));
  const spans = laneSpans(recipe);
  const width = order.length * COL + 4;
  const next = ctx.done ? recipe.steps.findIndex((s) => !ctx.done.has(s.id)) : -1;
  const rows = recipe.steps.map((s, i) => {
    let g = '';
    const k = col[s.lane];
    for (const id of order) {
      const sp = spans[id];
      if (!sp) continue;
      const j = col[id];
      const x = cx(j) - 6;
      const merging = (s.merges || []).includes(id);
      // a hands-off step leaves its own rail idle (dashed) around the station
      const idle = s.wait && id === s.lane ? ' idle' : '';
      if (sp.start < i && i <= sp.end) g += rail('v', j, `left:${x}px;top:0;height:22px`, idle);
      if (sp.start <= i && i < sp.end && !merging) g += rail('v', j, `left:${x}px;top:22px;bottom:0`, idle);
      if (merging) {
        const a = Math.min(cx(j), cx(k)) - 6, b = Math.max(cx(j), cx(k)) + 6;
        g += rail('h', j, `left:${a}px;width:${b - a}px;top:15px`);
        g += `<i class="jct lane-${j + 1}" style="left:${cx(j) - 7}px"></i>`;
      }
    }
    const done = ctx.done?.has(s.id);
    const state = done ? ' done' : i === next ? ' next' : '';
    g += `<b class="node lane-${k + 1}${state}" style="left:${cx(k) - 11}px" aria-label="Step ${i + 1}${done ? ', done' : ''}">${done ? check() : i + 1}${s.wait ? `<span class="nflame">${flame(9)}</span>` : ''}</b>`;
    const prev = recipe.steps[i - 1];
    const others = order.filter((id) => id !== s.lane && spans[id] && spans[id].start < i && i < spans[id].end && !(s.merges || []).includes(id));
    const meanwhile = prev && prev.lane !== s.lane && others.length ? `<span class="pill mw"><i class="par"></i>while ${esc(others.map((o) => laneName(recipe, o)).join(' + '))}</span>` : '';
    const joins = (s.merges || []).map((m) => `<div class="joins lane-${col[m] + 1}"><i class="jmini"></i><b class="tag lane-${col[m] + 1}">${esc(m)}</b><span><b>${esc(laneName(recipe, m))}</b> joins here</span></div>`).join('');
    const timer = s.timer ? `<button class="pill timer" data-timer="${esc(s.id)}">${clock()}<span>${esc(s.timer.label)}</span><b>${minutesText(s.timer.min)}</b></button>` : '';
    const at = s.at ? `<a class="pill at" ${recipe.source?.url ? `href="${esc(recipe.source.url)}" target="_blank" rel="noopener"` : ''} title="Where this happens in the video">▶ ${esc(s.at)}</a>` : '';
    return `<div class="trow${state}">
      <div class="tgraph" style="width:${width}px">${g}</div>
      <div class="tcard lane-${k + 1}${s.wait ? ' wait' : ''}${state}" data-step="${esc(s.id)}">
        <div class="thead"><span class="sn">${String(i + 1).padStart(2, '0')}</span><span class="tag lane-${k + 1}">${esc(s.lane)} · ${esc(laneName(recipe, s.lane))}</span>${s.wait ? `<span class="pill off">${flame(10)} hands-off</span>` : ''}${meanwhile}</div>
        ${joins}
        <p>${renderText(s.text, recipe, ctx)}</p>
        ${timer || at ? `<div class="tfoot">${timer}${at}</div>` : ''}
      </div>
    </div>`;
  });
  const last = col[recipe.steps.at(-1)?.lane] ?? 0;
  const allDone = ctx.done && recipe.steps.length && next === -1;
  return `<div class="trackmap">${rows.join('')}<div class="trow end${allDone ? ' done' : ''}"><div class="tgraph" style="width:${width}px">${rail('v', last, `left:${cx(last) - 6}px;top:0;height:14px`)}<b class="node fin" style="left:${cx(last) - 11}px">${flag(16)}</b></div><div class="tcard fin">Serve it up.</div></div></div>`;
}

// Cook mode: every step as a station on one rail, the current one lit.
export function renderCookRail(recipe, i, done) {
  const order = laneIndex(recipe);
  const n = recipe.steps.length;
  const st = recipe.steps.map((s, j) => {
    const k = order.indexOf(s.lane) + 1;
    const cls = j === i ? ' cur' : done?.has(s.id) || j < i ? ' done' : '';
    return `${j ? `<i class="clink${j <= i ? ' on' : ''}"></i>` : ''}<b class="cst lane-${k}${cls}${s.wait ? ' wait' : ''}" title="Step ${j + 1}: ${esc(laneName(recipe, s.lane))}">${j === i ? j + 1 : ''}</b>`;
  }).join('');
  const nx = recipe.steps[i + 1];
  const nk = nx ? order.indexOf(nx.lane) + 1 : 0;
  const peek = nx
    ? `<div class="cpeek"><span class="px">NEXT</span><b class="tag lane-${nk}">${esc(nx.lane)}</b><span class="cpt">${esc(nx.text.replace(/\{([\w-]+)(?:\*[\d.]+)?\}/g, (a, id) => recipe.ingredients.find((x) => x.id === id)?.item || ''))}</span></div>`
    : `<div class="cpeek"><span class="px">NEXT</span>${flag(12)}<span class="cpt">Serve it up</span></div>`;
  return `<div class="crail" role="img" aria-label="Step ${i + 1} of ${n}">${st}<i class="clink${i >= n - 1 ? ' on' : ''}"></i><b class="cst fin">${flag(10)}</b></div>${peek}`;
}

export function renderList(recipe, ctx) {
  return `<ol class="plainlist">${recipe.steps
    .map((s, i) => {
      const done = ctx.done?.has(s.id);
      return `<li class="${done ? 'done' : ''}" data-step="${esc(s.id)}"><span class="sn">${i + 1}</span><p>${renderText(s.text, recipe, ctx)}${s.timer ? ` <button class="pill timer" data-timer="${esc(s.id)}">⏱ ${minutesText(s.timer.min)}</button>` : ''}</p></li>`;
    })
    .join('')}</ol>`;
}
