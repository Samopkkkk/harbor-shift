// Harbor Shift — pure rules shared by the browser UI, replays, tests and the balance tool.
// Nothing here touches the DOM, the clock or randomness: same puzzle + same actions = same result.

export const LAND = -1;
export const SHIP = -1; // crate location: aboard the tug
export const DONE = -2; // crate location: delivered
export const CAPACITY = 2;

// One tide cycle, sampled once per turn: low, low, half, high, high, half.
export const TIDE_PATTERN = [0, 0, 1, 2, 2, 1];
export const TIDE_NAMES = ['Low water', 'Half tide', 'High water'];

// Action codes are single URL-safe characters so a whole shift fits in a link.
// Moves use numpad digits, loads are a–z (crate index), drops are A–Z.
export const MOVES = { 8: [0, -1], 6: [1, 0], 2: [0, 1], 4: [-1, 0] };
export const DIR_NAMES = { 8: 'north', 6: 'east', 2: 'south', 4: 'west' };
export const WAIT = '5';
export const END = 'x';
export const loadCode = (i) => String.fromCharCode(97 + i);
export const dropCode = (i) => String.fromCharCode(65 + i);
const MOVE_KEYS = Object.keys(MOVES);

export const draftFor = (load) => 1 + load;

export function tideAt(p, t) {
  return TIDE_PATTERN[(t + p.tidePhase) % TIDE_PATTERN.length];
}

export function tideTrend(p, t) {
  const now = tideAt(p, t),
    next = tideAt(p, t + 1);
  return next > now ? 'rising' : next < now ? 'falling' : 'slack';
}

export function baseDepth(p, x, y) {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return LAND;
  return p.depth[y * p.w + x];
}

// The sounding printed on the chart: charted depth plus the current tide.
export function soundingAt(p, x, y, t) {
  const base = baseDepth(p, x, y);
  return base === LAND ? LAND : base + tideAt(p, t);
}

export function pierAt(p, x, y) {
  return p.piers.findIndex((q) => q.x === x && q.y === y);
}

export function initialState(p) {
  const home = p.piers[p.home];
  return {
    t: 0,
    x: home.x,
    y: home.y,
    heading: 6,
    hold: [],
    locs: p.crates.map((c) => c.from),
    score: 0,
    ended: false,
  };
}

export const isAground = (p, s) => soundingAt(p, s.x, s.y, s.t) < draftFor(s.hold.length);
export const isOver = (p, s) => s.ended || s.t >= p.turns || s.locs.every((l) => l === DONE);
export const starsFor = (p, score) => p.stars.filter((v) => score >= v).length;

export function outcome(p, s) {
  const over = isOver(p, s);
  const stars = starsFor(p, s.score);
  return { over, won: over && stars > 0, stars };
}

const fail = (reason) => ({ ok: false, reason });

function deliverHere(p, s, events) {
  const pier = pierAt(p, s.x, s.y);
  if (pier < 0) return;
  for (const id of s.hold.filter((i) => p.crates[i].to === pier)) {
    s.locs[id] = DONE;
    s.score += p.crates[id].value;
    events.push({ type: 'deliver', crate: id, value: p.crates[id].value });
  }
  s.hold = s.hold.filter((i) => s.locs[i] === SHIP);
}

function withGrounding(p, before, after, events) {
  const was = isAground(p, before),
    now = isAground(p, after);
  if (!was && now) events.push({ type: 'aground' });
  if (was && !now) events.push({ type: 'refloat' });
  return { ok: true, state: after, events };
}

export function applyAction(p, s, code) {
  if (isOver(p, s)) return fail('The shift is over.');
  if (typeof code !== 'string' || code.length !== 1) return fail('Unknown action.');
  const events = [];
  const next = { ...s, hold: [...s.hold], locs: [...s.locs] };

  if (code === END) {
    next.ended = true;
    return { ok: true, state: next, events: [{ type: 'end' }] };
  }
  if (code === WAIT) {
    next.t += 1;
    events.push({ type: 'wait' });
    return withGrounding(p, s, next, events);
  }
  if (MOVES[code]) {
    if (isAground(p, s)) return fail('Aground — wait for the tide to lift you.');
    const [dx, dy] = MOVES[code];
    const depth = soundingAt(p, s.x + dx, s.y + dy, s.t);
    const draft = draftFor(s.hold.length);
    if (depth === LAND) return fail('Land ahead.');
    if (depth < draft) return fail(`Too shallow: sounding ${depth}, your draft ${draft}.`);
    Object.assign(next, { x: s.x + dx, y: s.y + dy, t: s.t + 1, heading: Number(code) });
    events.push({ type: 'move', code });
    deliverHere(p, next, events);
    return withGrounding(p, s, next, events);
  }

  const ch = code.charCodeAt(0);
  const pier = pierAt(p, s.x, s.y);
  if (ch >= 97 && ch <= 122) {
    const id = ch - 97;
    if (id >= p.crates.length) return fail('No such crate.');
    if (pier < 0 || s.locs[id] !== pier) return fail('That crate is not on this pier.');
    if (s.hold.length >= CAPACITY) return fail(`The hold is full (${CAPACITY} crates).`);
    next.locs[id] = SHIP;
    next.hold.push(id);
    events.push({ type: 'load', crate: id });
    return withGrounding(p, s, next, events);
  }
  if (ch >= 65 && ch <= 90) {
    const id = ch - 65;
    if (!s.hold.includes(id)) return fail('That crate is not aboard.');
    if (pier < 0) return fail('Crates can only be set down at a pier.');
    next.locs[id] = pier;
    next.hold = next.hold.filter((i) => i !== id);
    // Crates are delivered on arrival, so a crate aboard is never at its own destination here.
    events.push({ type: 'drop', crate: id });
    return withGrounding(p, s, next, events);
  }
  return fail('Unknown action.');
}

// Re-run a list of actions from the start. Stops at the first illegal one.
export function replay(p, codes) {
  let state = initialState(p);
  for (let i = 0; i < codes.length; i++) {
    const r = applyAction(p, state, codes[i]);
    if (!r.ok) return { state, error: r.reason, index: i };
    state = r.state;
  }
  return { state };
}

// A delivery on the way to another destination changes draft instantly.
// Search the real transitions for these trips, keeping cargo sets apart.
// Reaching the same cell with the same cargo one full tide later cannot
// improve arrival. The queue is bounded by cells × 6 phases × 4 cargo sets.
function planViaDeliveries(p, s, goal) {
  const key = (state) =>
    [state.y * p.w + state.x, state.t % TIDE_PATTERN.length, ...state.hold].join(',');
  const queue = [{ state: s, previous: null }];
  const visited = new Set([key(s)]);
  const choices = [...MOVE_KEYS, WAIT];
  for (let i = 0; i < queue.length; i++) {
    const previous = queue[i];
    if (isOver(p, previous.state)) continue;
    for (const code of choices) {
      const result = applyAction(p, previous.state, code);
      if (!result.ok) continue;
      const state = result.state;
      const k = key(state);
      if (visited.has(k)) continue;
      const node = { state, code, previous };
      if (state.y * p.w + state.x === goal) {
        const codes = [],
          cells = [];
        for (let cursor = node; cursor; cursor = cursor.previous) {
          cells.push(cursor.state.y * p.w + cursor.state.x);
          if (cursor.previous) codes.push(cursor.code);
        }
        return {
          codes: codes.reverse(),
          cells: cells.reverse(),
          arrive: state.t,
          waits: codes.filter((c) => c === WAIT).length,
        };
      }
      visited.add(k);
      queue.push(node);
    }
  }
  return null;
}

// Earliest-arrival course to (tx, ty) that respects the tide table.
// Breadth-first search over (cell, turn); waiting is always allowed, moving obeys
// the same depth rule as applyAction. Waits are placed as late as possible, so a
// course runs up to a bar and holds there until the water is deep enough.
export function planRoute(p, s, tx, ty) {
  const draft = draftFor(s.hold.length);
  if (!Number.isInteger(tx) || !Number.isInteger(ty)) return null;
  const n = p.w * p.h;
  const start = s.y * p.w + s.x,
    goal = ty * p.w + tx;
  if (baseDepth(p, tx, ty) === LAND) return null;
  if (start === goal) return { codes: [], cells: [start], arrive: s.t, waits: 0 };

  if (isOver(p, s)) return null;
  if (
    s.hold.some((id) => {
      const q = p.piers[p.crates[id].to];
      return q && (q.x !== tx || q.y !== ty);
    })
  )
    return planViaDeliveries(p, s, goal);

  // A cell can be entered, or left, at turn t only if its sounding covers the draft.
  const floats = (c, t) => soundingAt(p, c % p.w, (c / p.w) | 0, t) >= draft;
  const layers = [new Uint8Array(n)];
  layers[0][start] = 1;

  for (let t = s.t; t < p.turns; t++) {
    const cur = layers[layers.length - 1];
    const nxt = new Uint8Array(n);
    for (let c = 0; c < n; c++) {
      if (!cur[c]) continue;
      nxt[c] = 1;
      if (!floats(c, t)) continue;
      const x = c % p.w,
        y = (c / p.w) | 0;
      for (const k of MOVE_KEYS) {
        const nx = x + MOVES[k][0],
          ny = y + MOVES[k][1];
        if (nx >= 0 && ny >= 0 && nx < p.w && ny < p.h && floats(ny * p.w + nx, t))
          nxt[ny * p.w + nx] = 1;
      }
    }
    layers.push(nxt);
    if (nxt[goal]) return traceBack(p, layers, s.t, goal, floats);
  }
  return null;
}

function traceBack(p, layers, t0, goal, floats) {
  const codes = [],
    cells = [goal];
  let c = goal;
  for (let i = layers.length - 1; i > 0; i--) {
    const t = t0 + i - 1;
    if (layers[i - 1][c]) {
      codes.push(WAIT);
    } else {
      const x = c % p.w,
        y = (c / p.w) | 0;
      for (const k of MOVE_KEYS) {
        const px = x - MOVES[k][0],
          py = y - MOVES[k][1];
        const pc = py * p.w + px;
        if (
          px >= 0 &&
          py >= 0 &&
          px < p.w &&
          py < p.h &&
          layers[i - 1][pc] &&
          floats(pc, t) &&
          floats(c, t)
        ) {
          codes.push(k);
          c = pc;
          break;
        }
      }
    }
    cells.push(c);
  }
  codes.reverse();
  cells.reverse();
  return { codes, cells, arrive: t0 + codes.length, waits: codes.filter((k) => k === WAIT).length };
}
