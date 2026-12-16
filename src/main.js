// Browser controller: input, undo, replays and the ledger. All game logic lives in rules.js.

import { DEFAULT_PREMIUM, LEVELS, getPuzzle, introHint } from './levels.js';
import {
  CAPACITY,
  DONE,
  LAND,
  MOVES,
  SHIP,
  TIDE_NAMES,
  WAIT,
  END,
  applyAction,
  baseDepth,
  draftFor,
  dropCode,
  initialState,
  isAground,
  isOver,
  loadCode,
  outcome,
  pierAt,
  planRoute,
  replay,
  tideAt,
  tideTrend,
} from './rules.js';
import { PIER_COLORS, createChart } from './chart.js';
import { STRATEGIES, playGame } from './strategies.js';
import { decodeHash, encodeHash, MAX_ACTIONS } from './share.js';

const $ = (id) => document.getElementById(id);
const STEP_MS = 170;
const WATCH_MS = 260;
const BEST_KEY = 'harbor-shift.best.v1';
const MOTION_KEY = 'harbor-shift.reduce-motion';

const storage = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: progress is not kept */
    }
  },
};

const ui = {
  level: 0,
  seed: 0,
  p: null,
  s: null,
  actions: [],
  marks: [],
  preview: null,
  hover: null,
  queue: [],
  timer: 0,
  watch: null,
};
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = storage.get(MOTION_KEY) === null ? motionQuery.matches : storage.get(MOTION_KEY) === '1';

const chart = createChart($('chart'), {
  onHover(x, y) {
    if (busy() || isOver(ui.p, ui.s) || (ui.hover?.[0] === x && ui.hover?.[1] === y)) return;
    ui.hover = [x, y];
    preview(x, y);
  },
  onLeave() {
    ui.hover = null;
    if (!busy()) {
      if (!ui.preview?.pinned) ui.preview = null;
      draw();
    }
  },
  onTap: tap,
  onCrate(id) {
    const loc = ui.s.locs[id];
    if (loc >= 0 && loc === pierAt(ui.p, ui.s.x, ui.s.y)) act([loadCode(id)]);
    else if (loc >= 0) tap(ui.p.piers[loc].x, ui.p.piers[loc].y);
  },
});

// ------------------------------------------------------------------ flow

function start(level, seed, watchCodes = null) {
  stopTimers();
  ui.level = level;
  let unavailable = false;
  ui.seed = LEVELS[level].intro ? 0 : (seed ?? LEVELS[level].seed);
  try {
    ui.p = getPuzzle(level, ui.seed);
  } catch (err) {
    if (LEVELS[level].intro || ui.seed === LEVELS[level].seed) throw err;
    unavailable = true;
    watchCodes = null;
    ui.seed = LEVELS[level].seed;
    ui.p = getPuzzle(level, ui.seed);
  }
  Object.assign(ui, {
    actions: [],
    marks: [],
    preview: null,
    hover: null,
    queue: [],
    watch: null,
    s: initialState(ui.p),
  });
  chart.setPuzzle(ui.p);
  $('share-out').hidden = true;
  renderCaptains();
  history.replaceState(null, '', encodeHash({ level, seed: ui.seed }));
  say(
    level === 0
      ? 'Home Quay · Cargo ready for loading.'
      : `${ui.p.name}: earn ${ui.p.stars[0]} coins within ${ui.p.turns} turns.`,
  );
  renderLevels();
  if (unavailable) say('Chart unavailable. Showing the default chart without replaying the old route.');
  if (watchCodes?.length && replay(ui.p, watchCodes).error) {
    say('This replay contains an illegal move. You can play the original chart instead.');
  } else if (watchCodes?.length) {
    ui.watch = { codes: watchCodes, i: 0, playing: true };
    say('Watching a replay. Press any move, or “Take the helm”, to play from here.');
    ui.timer = setTimeout(watchStep, WATCH_MS);
  }
  draw();
}

const busy = () => ui.queue.length > 0 || !!ui.watch;

function stopTimers() {
  clearTimeout(ui.timer);
  ui.timer = 0;
  ui.queue = [];
}

function act(codes) {
  if (ui.watch) takeHelm();
  if (ui.queue.length || !codes.length) return;
  if (isOver(ui.p, ui.s)) return say('The shift is over. Undo, restart or pick another chart.');
  $('share-out').hidden = true;
  ui.marks.push(ui.actions.length);
  ui.preview = null;
  ui.queue = [...codes];
  pump();
}

function pump() {
  ui.timer = 0;
  while (ui.queue.length) {
    const code = ui.queue.shift();
    const r = applyAction(ui.p, ui.s, code);
    if (!r.ok) {
      ui.queue = [];
      if (ui.marks[ui.marks.length - 1] === ui.actions.length) ui.marks.pop();
      say(r.reason);
      break;
    }
    ui.s = r.state;
    ui.actions.push(code);
    narrate(code, r.events);
    if (isOver(ui.p, ui.s)) {
      ui.queue = [];
      finish(true);
    }
    if (ui.queue.length && !reduced) {
      draw({ moving: true });
      ui.timer = setTimeout(pump, STEP_MS);
      return;
    }
  }
  if (ui.hover && !isOver(ui.p, ui.s)) preview(...ui.hover);
  else draw();
}

function watchStep() {
  const w = ui.watch;
  ui.timer = 0;
  if (!w || !w.playing) return;
  if (w.i >= w.codes.length) {
    ui.watch = null;
    if (!isOver(ui.p, ui.s)) say('Replay finished. The helm is yours.');
    return draw();
  }
  const code = w.codes[w.i++];
  const r = applyAction(ui.p, ui.s, code);
  if (!r.ok) {
    ui.watch = null;
    say(`Replay stopped at step ${w.i}: ${r.reason}`);
    return draw();
  }
  ui.marks.push(ui.actions.length);
  ui.actions.push(code);
  ui.s = r.state;
  narrate(code, r.events);
  if (isOver(ui.p, ui.s)) finish(false);
  draw({ moving: MOVES[code] !== undefined });
  ui.timer = setTimeout(watchStep, reduced ? 60 : WATCH_MS);
}

function takeHelm() {
  clearTimeout(ui.timer);
  ui.timer = 0;
  ui.watch = null;
  say('You have the helm.');
  draw();
}

function skipWatch() {
  const w = ui.watch;
  if (!w) return;
  clearTimeout(ui.timer);
  const rest = w.codes.slice(w.i);
  ui.watch = null;
  for (const code of rest) {
    const r = applyAction(ui.p, ui.s, code);
    if (!r.ok) break;
    ui.marks.push(ui.actions.length);
    ui.actions.push(code);
    ui.s = r.state;
  }
  if (isOver(ui.p, ui.s)) finish(false);
  draw();
}

function undo() {
  if (ui.watch) takeHelm();
  stopTimers();
  if (!ui.marks.length) return say('Nothing to undo.');
  $('share-out').hidden = true;
  ui.actions.length = ui.marks.pop();
  ui.s = replay(ui.p, ui.actions).state;
  ui.preview = null;
  say(`Undone. Turn ${ui.s.t}, ${TIDE_NAMES[tideAt(ui.p, ui.s.t)].toLowerCase()}.`);
  draw();
}

function restart() {
  start(ui.level, ui.seed);
}

function finish(record) {
  const o = outcome(ui.p, ui.s);
  if (record) {
    const best = loadBest();
    const key = `L${ui.level}-${ui.seed}`;
    if (o.stars > (best[key] ?? 0)) {
      best[key] = o.stars;
      storage.set(BEST_KEY, JSON.stringify(best));
    }
  }
  say(
    o.won
      ? `Shift complete: ${ui.s.score} coins, ${o.stars} star${o.stars === 1 ? '' : 's'}.`
      : `Shift over with ${ui.s.score} coins. The target was ${ui.p.stars[0]}. Undo or restart to try again.`,
  );
  renderLevels();
}

function loadBest() {
  try {
    return JSON.parse(storage.get(BEST_KEY)) ?? {};
  } catch {
    return {};
  }
}

// ------------------------------------------------------------------ input

function tap(x, y) {
  if (ui.watch) takeHelm();
  if (ui.queue.length || isOver(ui.p, ui.s)) return;
  if (x === ui.s.x && y === ui.s.y) return loadNth(0);
  if (ui.preview && ui.preview.x === x && ui.preview.y === y && ui.preview.route) return sail();
  preview(x, y, true);
}

function preview(x, y, pinned = false) {
  const { p, s } = ui;
  if (isOver(p, s) || baseDepth(p, x, y) === LAND || (x === s.x && y === s.y)) {
    ui.preview = null;
  } else {
    ui.preview = { x, y, pinned, route: planRoute(p, s, x, y) };
  }
  draw();
}

function sail() {
  if (ui.preview?.route) act(ui.preview.route.codes);
}

function plotTo(pierIndex) {
  const q = ui.p.piers[pierIndex];
  tap(q.x, q.y);
}

function here() {
  return pierAt(ui.p, ui.s.x, ui.s.y);
}

function loadNth(n) {
  const pier = here();
  const ids = ui.s.locs.map((loc, id) => (loc === pier && pier >= 0 ? id : -1)).filter((id) => id >= 0);
  if (ids[n] === undefined)
    return say(pier < 0 ? 'Load and unload at a pier.' : 'No crate there to load.');
  act([loadCode(ids[n])]);
}

function dropLast() {
  const id = ui.s.hold[ui.s.hold.length - 1];
  if (id === undefined) return say('The hold is empty.');
  act([dropCode(id)]);
}

function nextChart() {
  start(
    Math.min(ui.level + 1, LEVELS.length - 1),
    ui.level + 1 < LEVELS.length ? undefined : randomSeed(),
  );
}

const randomSeed = () => Math.floor(Math.random() * 1e6);

const KEYS = {
  ArrowUp: '8',
  ArrowRight: '6',
  ArrowDown: '2',
  ArrowLeft: '4',
  w: '8',
  d: '6',
  s: '2',
  a: '4',
};

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const onControl = tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A';
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  let handled = true;
  if (KEYS[key]) act([KEYS[key]]);
  else if ((key === ' ' || key === '.') && !onControl) act([WAIT]);
  else if (key === 'Enter' && !onControl) sail();
  else if (/^[1-7]$/.test(key)) loadNth(Number(key) - 1);
  else if (key === 'q') dropLast();
  else if (key === 'z' || key === 'u' || key === 'Backspace') undo();
  else if (key === 'r') restart();
  else if (key === 'n') nextChart();
  else if (key === 'Escape') {
    ui.preview = null;
    draw();
  } else handled = false;
  if (handled) e.preventDefault();
});

$('btn-wait').addEventListener('click', () => act([WAIT]));
$('btn-sail').addEventListener('click', sail);
$('btn-undo').addEventListener('click', undo);
$('btn-restart').addEventListener('click', restart);
$('btn-end').addEventListener('click', () => act([END]));
$('btn-new').addEventListener('click', () => start(Math.max(1, ui.level), randomSeed()));
$('btn-next').addEventListener('click', nextChart);
$('btn-watch').addEventListener('click', () => start(ui.level, ui.seed, [...ui.actions]));
$('btn-share').addEventListener('click', share);
$('btn-pause').addEventListener('click', () => {
  if (!ui.watch) return;
  ui.watch.playing = !ui.watch.playing;
  clearTimeout(ui.timer);
  if (ui.watch.playing) watchStep();
  draw();
});
$('btn-skip').addEventListener('click', skipWatch);
$('btn-helm').addEventListener('click', takeHelm);
$('btn-motion').addEventListener('click', () => {
  reduced = !reduced;
  storage.set(MOTION_KEY, reduced ? '1' : '0');
  draw();
});

window.addEventListener('hashchange', () => {
  const d = decodeHash(location.hash);
  if (d) start(d.level, d.seed, d.actions);
  else say('Unrecognized chart link. Choose a chart above.');
});

async function share() {
  const url =
    location.href.split('#')[0] + encodeHash({ level: ui.level, seed: ui.seed, actions: ui.actions });
  const out = $('share-out');
  out.value = url;
  out.hidden = false;
  try {
    await navigator.clipboard.writeText(url);
    say('Replay link copied. Anyone opening it watches this exact shift.');
  } catch {
    out.select();
    say('Copy the replay link from the box below the buttons.');
  }
}

// ------------------------------------------------------------------ output

function say(text) {
  $('log').textContent = text;
}

function narrate(code, events) {
  const { p, s } = ui;
  const letter = (i) => p.piers[i].letter;
  const parts = events
    .map((e) => {
      const c = p.crates[e.crate];
      switch (e.type) {
        case 'deliver':
          return `Delivered to ${letter(c.to)}: +${e.value} coins.`;
        case 'load':
          return `Loaded the crate for ${letter(c.to)} (${c.value} coins). Draft ${draftFor(s.hold.length)}.`;
        case 'drop':
          return `Set the crate for ${letter(c.to)} down at ${letter(s.locs[e.crate])}.`;
        case 'aground':
          return 'Aground! The water fell below your keel. Wait for the tide, or undo.';
        case 'refloat':
          return 'Afloat again.';
        case 'end':
          return 'You call it a day.';
        default:
          return '';
      }
    })
    .filter(Boolean);
  if (parts.length) say(parts.join(' '));
  else if (!ui.queue.length && (MOVES[code] || code === WAIT))
    say(`Turn ${s.t}: ${TIDE_NAMES[tideAt(p, s.t)].toLowerCase()}, ${tideTrend(p, s.t)}.`);
}

function node(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v !== undefined) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...children.filter((c) => c !== null && c !== undefined));
  return n;
}

function crateChip(c) {
  return node(
    'span',
    {
      class: `chip${c.tidal ? ' is-tidal' : ''}`,
      style: `--pier:${PIER_COLORS[c.to]}`,
      'aria-hidden': 'true',
    },
    ui.p.piers[c.to].letter,
  );
}

function draw(opts = {}) {
  const { p, s } = ui;
  const result = outcome(p, s);
  const hint = ui.watch ? null : introHint(p, s);
  document.documentElement.classList.toggle('reduce-motion', reduced);
  chart.render({
    s,
    preview: ui.preview,
    hover: ui.hover,
    hint,
    result,
    moving: opts.moving && !reduced,
  });

  const draft = draftFor(s.hold.length);
  const tide = tideAt(p, s.t);
  $('coins').textContent = s.score;
  $('target').textContent = `★ ${p.stars[0]} · ★★ ${p.stars[1]} · ★★★ ${p.stars[2]}`;
  $('turn').textContent = s.t;
  $('turns').textContent = `of ${p.turns}`;
  $('premium').textContent = p.level === 0 ? 'double pay' : `${DEFAULT_PREMIUM}× pay, rounded`;
  $('draft').textContent = draft;
  $('tide').textContent = `${TIDE_NAMES[tide]}, ${tideTrend(p, s.t)}`;
  $('rule').textContent = isAground(p, s)
    ? `Aground: the water here reads less than your draft of ${draft}. Waiting is your only move until the tide rises.`
    : `Sail on depths of ${draft} or more. Hatched water is too shallow for your current draft.`;
  $('note').textContent = hint?.text ?? '';
  $('note').hidden = !hint || !!ui.preview || !!ui.queue.length;
  $('course').hidden = !$('note').hidden;
  $('course').textContent = courseText();

  const pier = here();
  $('hold').replaceChildren(
    ...[...Array(CAPACITY)].map((_, k) => {
      const id = s.hold[k];
      if (id === undefined) return node('li', { class: 'slot is-empty' }, 'empty');
      const c = p.crates[id];
      return node(
        'li',
        { class: 'slot' },
        node(
          'button',
          {
            type: 'button',
            disabled: pier < 0 || busy() || result.over,
            title: pier < 0 ? 'Crates can only be set down at a pier' : 'Set this crate down here',
            'aria-label': `Crate for ${p.piers[c.to].letter}, ${c.value} coins. Set down here.`,
            onclick: () => act([dropCode(id)]),
          },
          crateChip(c),
          ` to ${p.piers[c.to].letter} · ${c.value}`,
        ),
      );
    }),
  );

  $('contracts').replaceChildren(
    ...p.crates.map((c, id) => {
      const loc = s.locs[id];
      const from = p.piers[loc >= 0 ? loc : c.from].letter,
        to = p.piers[c.to].letter;
      let status,
        action = null,
        label;
      if (loc === DONE) status = 'delivered';
      else if (loc === SHIP)
        [status, action, label] = ['aboard', () => plotTo(c.to), `Plot course to ${to}`];
      else if (loc === pier && s.hold.length >= CAPACITY) status = 'hold full';
      else if (loc === pier)
        [status, action, label] = ['load ▸', () => act([loadCode(id)]), `Load crate for ${to}`];
      else
        [status, action, label] = [
          `at ${p.piers[loc].letter}`,
          () => plotTo(loc),
          `Plot course to ${p.piers[loc].letter}`,
        ];
      return node(
        'li',
        {},
        node(
          'button',
          {
            type: 'button',
            class: `contract is-${loc === DONE ? 'done' : loc === SHIP ? 'aboard' : loc === pier ? 'ready' : 'waiting'}`,
            disabled: !action || result.over || busy(),
            'aria-label': `${c.tidal ? 'Tide' : 'Quick'} contract ${from} to ${to}, ${c.value} coins, ${status}. ${label ?? ''}`,
            onclick: action,
          },
          crateChip(c),
          node('span', { class: 'route' }, `${from} → ${to}`),
          node('span', { class: 'kind' }, c.tidal ? 'tide' : 'quick'),
          node('span', { class: 'value' }, `${c.value}`),
          node('span', { class: 'status' }, status),
        ),
      );
    }),
  );

  $('btn-sail').disabled = !ui.preview?.route || result.over;
  $('btn-wait').disabled = result.over || busy();
  $('btn-end').disabled = result.over || busy();
  $('btn-undo').disabled = !ui.marks.length;
  $('btn-new').textContent = p.level === 0 ? 'Random chart' : 'New chart';
  $('btn-next').hidden = !result.over;
  $('btn-watch').disabled = !ui.actions.length || busy();
  $('btn-share').disabled = !ui.actions.length || busy() || ui.actions.length > MAX_ACTIONS;
  $('btn-share').title =
    ui.actions.length > MAX_ACTIONS ? 'Too many actions to fit in a replay link.' : '';
  $('btn-motion').setAttribute('aria-pressed', String(reduced));
  $('replay-bar').hidden = !ui.watch;
  if (ui.watch) {
    $('replay-step').textContent = `Replay ${ui.watch.i} / ${ui.watch.codes.length}`;
    $('btn-pause').textContent = ui.watch.playing ? 'Pause' : 'Play';
  }
}

function courseText() {
  const pv = ui.preview;
  if (isOver(ui.p, ui.s)) return `Shift over · ${ui.s.score} coins. Undo a route or try another chart.`;
  if (ui.watch) return 'Watch the route or take the helm to try your own.';
  if (ui.queue.length) return 'Under way · Undo cancels the whole course.';
  if (!pv) return 'Select water or a contract to plot a course. Select it again to sail.';
  const pier = pierAt(ui.p, pv.x, pv.y);
  const where = pier >= 0 ? `pier ${ui.p.piers[pier].letter}` : 'there';
  if (!pv.route)
    return `No course to ${where} before the shift ends at draft ${draftFor(ui.s.hold.length)}.`;
  const r = pv.route;
  const waits = r.waits ? `, ${r.waits} waiting for water` : '';
  return `Course to ${where} · ${r.codes.length} turn${r.codes.length === 1 ? '' : 's'}${waits}. Arrive turn ${r.arrive}, ${TIDE_NAMES[tideAt(ui.p, r.arrive)].toLowerCase()}.`;
}

function renderCaptains() {
  const results = Object.entries(STRATEGIES).map(([key, strategy]) => {
    const run = playGame(ui.p, key);
    const href = encodeHash({ level: ui.level, seed: ui.seed, actions: run.actions });
    return node(
      'a',
      { href, target: '_blank', rel: 'noopener' },
      node('span', {}, node('strong', {}, strategy.label), node('small', {}, strategy.note)),
      node('b', {}, `${run.score} coins ↗`),
    );
  });
  $('captains').replaceChildren(...results);
}

function renderLevels() {
  const best = loadBest();
  $('levels').replaceChildren(
    ...LEVELS.map((L, i) => {
      const stars = best[`L${i}-${L.intro ? 0 : L.seed}`] ?? 0;
      return node(
        'li',
        {},
        node(
          'button',
          {
            type: 'button',
            class: 'level',
            title: L.name,
            'aria-current': i === ui.level ? 'true' : false,
            'aria-label': `Chart ${i + 1}, ${L.name}, ${stars} of 3 stars`,
            onclick: () => start(i),
          },
          node('span', { class: 'n' }, String(i + 1)),
          node('span', { class: 'name' }, L.name),
          node(
            'span',
            { class: 'stars', 'aria-hidden': 'true' },
            '★'.repeat(stars) + '☆'.repeat(3 - stars),
          ),
        ),
      );
    }),
  );
}

const initial = decodeHash(location.hash);
if (initial) start(initial.level, initial.seed, initial.actions);
else {
  const badLink = !!location.hash;
  start(0);
  if (badLink) say('Unrecognized chart link. Starting at First Light.');
}
