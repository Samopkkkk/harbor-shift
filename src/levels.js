// Charts: the authored introduction plus a seeded generator for every later shift.
// The tutorial has its own reward multiplier, turn budget and star targets.

import { makeRng, mixSeed } from './rng.js';
import { DONE, LAND, SHIP, isAground, isOver } from './rules.js';
import { playGame } from './strategies.js';

export const W = 9;
export const H = 7;
// Tide contracts pay this multiple of a quick contract over the same distance (see DESIGN.md).
export const DEFAULT_PREMIUM = 1.25;
export const INTRO_PREMIUM = 2;

const N4 = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const PIER_NAMES = [
  'Ropewalk',
  'Saltworks',
  'Lantern Steps',
  'Oyster Bank',
  'Chandlery',
  'Gull Rock',
  'Mill Wharf',
];

export const LEVELS = [
  { name: 'First Light', intro: true },
  {
    name: 'Slack Water',
    seed: 4411,
    piers: 4,
    crates: 4,
    islands: 3,
    size: 5,
    shore: 0.25,
    bars: 1,
    factor: 0.95,
  },
  {
    name: 'Morning Run',
    seed: 7302,
    piers: 4,
    crates: 5,
    islands: 3,
    size: 5,
    shore: 0.3,
    bars: 1,
    factor: 0.9,
  },
  {
    name: 'Neap Tide',
    seed: 1938,
    piers: 5,
    crates: 5,
    islands: 3,
    size: 6,
    shore: 0.35,
    bars: 2,
    factor: 0.85,
  },
  {
    name: 'Crosscurrent',
    seed: 5521,
    piers: 5,
    crates: 6,
    islands: 4,
    size: 5,
    shore: 0.4,
    bars: 2,
    factor: 0.8,
  },
  {
    name: 'Spring Tide',
    seed: 8064,
    piers: 5,
    crates: 6,
    islands: 4,
    size: 6,
    shore: 0.45,
    bars: 3,
    factor: 0.75,
  },
  {
    name: 'Fog Bank',
    seed: 2675,
    piers: 6,
    crates: 7,
    islands: 4,
    size: 6,
    shore: 0.45,
    bars: 3,
    factor: 0.72,
  },
  {
    name: 'King Tide',
    seed: 9150,
    piers: 6,
    crates: 7,
    islands: 5,
    size: 5,
    shore: 0.5,
    bars: 4,
    factor: 0.68,
  },
];

// ---------------------------------------------------------------- the introduction

const INTRO_MAP = [
  '# # 3 3 3 3 2 1 #',
  '# 3 3 # # 3 2 0 1',
  '3 3 3 # # 3 1 0 1',
  '# 3 3 3 3 3 1 0 1',
  '# 2 3 3 # # 2 1 #',
  '2 1 3 3 # # 3 2 1',
  '# # 2 3 3 3 3 2 #',
];

function introPuzzle(premium) {
  const depth = INTRO_MAP.flatMap((row) => row.split(' ').map((c) => (c === '#' ? LAND : Number(c))));
  const piers = [
    { x: 1, y: 3, lx: 0, ly: 3, letter: 'H', name: 'Home Quay' },
    { x: 3, y: 4, lx: 4, ly: 4, letter: 'A', name: 'Ropewalk' },
    { x: 5, y: 1, lx: 4, ly: 1, letter: 'B', name: 'Saltworks' },
    { x: 8, y: 3, lx: 8, ly: 4, letter: 'C', name: 'Lantern Steps' },
  ];
  const p = {
    id: 'intro',
    level: 0,
    seed: 0,
    name: LEVELS[0].name,
    w: W,
    h: H,
    depth,
    piers,
    home: 0,
    tidePhase: 0,
    turns: 14,
  };
  p.crates = [
    { from: 0, to: 1 }, // quick, sets up the run
    { from: 1, to: 3 }, // the chest behind the bar
    { from: 2, to: 0 }, // the safe alternative
  ].map((c) => priceCrate(p, c, premium));
  // Authored marks: the safe run, the chest alone, or both (the best this chart allows).
  const [quick, chest, safe] = p.crates.map((c) => c.value);
  p.stars = [safe, chest, quick + chest];
  return p;
}

// Harbormaster's notes pinned to the intro chart, chosen from the current state only,
// so they also follow along during undo and replays.
export function introHint(p, s) {
  if (p.id !== 'intro' || isOver(p, s)) return null;
  const [quick, chest, safe] = s.locs;
  const here = p.piers.findIndex((q) => q.x === s.x && q.y === s.y);
  const at = (id, text) => ({ at: [p.piers[id].x, p.piers[id].y], text });
  if (isAground(p, s))
    return { at: [s.x, s.y], text: 'Aground! Wait for the tide to rise, or undo your last move.' };
  if (chest === SHIP && s.hold.length > 1)
    return at(3, 'Two crates draw too much water for the bar. Leave one at a pier.');
  if (chest === SHIP && s.x < 7)
    return {
      at: [7, 3],
      text: 'The bar reaches depth 2 at high tide. Plot a course to C to see where to wait.',
    };
  if (chest === SHIP) return at(3, 'Keep moving to C. The falling tide could leave you aground.');
  if (safe === SHIP) return at(0, 'Bring the crate home to H for 3 coins. Follow the deep channel.');
  if (quick === SHIP)
    return at(1, 'Select pier A to plot a course. Select it again to sail and collect 2 coins.');
  if (chest === DONE && quick === DONE)
    return at(3, 'You have all three stars! Choose End shift to bank your score.');
  if (chest === 1 && here === 1)
    return at(1, 'Load the crate for C to try the 6-coin crossing, or sail to B for a safer job.');
  if (quick === 0 && here === 0)
    return at(0, 'Load the crate for A. Tap your tug, select the H → A contract or press 1.');
  if (chest === DONE)
    return at(0, 'You earned 6 coins from the crossing. End the shift or try one more job.');
  const waiting = s.locs.find((loc) => loc >= 0);
  return at(
    waiting,
    here === waiting
      ? 'Use the highlighted contract to load a crate.'
      : 'Select an available contract to plan your next pickup.',
  );
}

// ---------------------------------------------------------------- shared helpers

const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

// Shortest water path length between two cells, using only cells with base depth >= minBase.
function pathLength(p, a, b, minBase) {
  const dist = new Map([[a.y * W + a.x, 0]]);
  const queue = [[a.x, a.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    const d = dist.get(y * W + x);
    if (x === b.x && y === b.y) return d;
    for (const [dx, dy] of N4) {
      const nx = x + dx,
        ny = y + dy,
        k = ny * W + nx;
      if (inside(nx, ny) && p.depth[k] >= minBase && !dist.has(k)) {
        dist.set(k, d + 1);
        queue.push([nx, ny]);
      }
    }
  }
  return Infinity;
}

// A contract is a tide contract when a tug carrying it (draft 2) cannot reach the
// destination at low water. Value grows with distance; tide contracts earn the premium.
export function priceCrate(p, crate, premium = DEFAULT_PREMIUM) {
  const from = p.piers[crate.from],
    to = p.piers[crate.to];
  const len = pathLength(p, from, to, 0);
  const tidal = pathLength(p, from, to, 2) === Infinity;
  const base = 1 + Math.floor(len / 3);
  return { ...crate, tidal, value: tidal ? Math.round(base * premium) : base };
}

// Star marks come from the better of two automated captains on this exact chart:
// one star at 60% of their score, two at 85%, three for matching it.
function starMarks(p) {
  const three = Math.max(1, playGame(p, 'dockhand').score, playGame(p, 'navigator').score);
  const one = Math.max(1, Math.round(three * 0.6));
  const two = Math.min(three, Math.max(one, Math.round(three * 0.85)));
  return [one, two, three];
}

// ---------------------------------------------------------------- generator

function carveChart(rng, cfg) {
  const depth = new Array(W * H).fill(3);
  for (let i = 0; i < cfg.islands; i++) {
    const cells = [[rng.int(0, W - 1), rng.int(0, H - 1)]];
    depth[cells[0][1] * W + cells[0][0]] = LAND;
    const size = rng.int(2, cfg.size);
    for (let tries = 0; cells.length < size && tries < 40; tries++) {
      const [cx, cy] = rng.pick(cells);
      const [dx, dy] = rng.pick(N4);
      const nx = cx + dx,
        ny = cy + dy;
      if (inside(nx, ny) && depth[ny * W + nx] !== LAND) {
        depth[ny * W + nx] = LAND;
        cells.push([nx, ny]);
      }
    }
  }
  // Water shoals toward land: next to the shore it is mostly flats or drying bars.
  const dist = distanceToLand(depth);
  for (let k = 0; k < W * H; k++) {
    if (depth[k] === LAND) continue;
    const r = rng.next();
    if (dist[k] === 1) depth[k] = r < cfg.shore ? 0 : r < 0.8 ? 1 : 2;
    else if (dist[k] === 2) depth[k] = r < 0.3 ? 1 : 2;
    else depth[k] = r < 0.1 ? 2 : 3;
  }
  // Sandbars: short drying ridges thrown across open water.
  for (let i = 0; i < cfg.bars; i++) {
    let x = rng.int(0, W - 1),
      y = rng.int(0, H - 1);
    const [dx, dy] = rng.pick(N4);
    for (let j = rng.int(2, 3); j > 0 && inside(x, y); j--, x += dx, y += dy) {
      if (depth[y * W + x] !== LAND) depth[y * W + x] = 0;
    }
  }
  return depth;
}

function distanceToLand(depth) {
  const dist = depth.map((d) => (d === LAND ? 0 : Infinity));
  const queue = [];
  dist.forEach((d, k) => d === 0 && queue.push(k));
  while (queue.length) {
    const k = queue.shift(),
      x = k % W,
      y = (k / W) | 0;
    for (const [dx, dy] of N4) {
      const nk = (y + dy) * W + x + dx;
      if (inside(x + dx, y + dy) && dist[nk] > dist[k] + 1) {
        dist[nk] = dist[k] + 1;
        queue.push(nk);
      }
    }
  }
  return dist;
}

// Keep the largest body of water; fill enclosed ponds with land.
function keepMainWater(depth) {
  const comp = new Array(W * H).fill(-1);
  let best = -1,
    bestSize = 0;
  for (let s = 0, id = 0; s < W * H; s++) {
    if (depth[s] === LAND || comp[s] >= 0) continue;
    let size = 0;
    const stack = [s];
    comp[s] = id;
    while (stack.length) {
      const k = stack.pop(),
        x = k % W,
        y = (k / W) | 0;
      size++;
      for (const [dx, dy] of N4) {
        const nk = (y + dy) * W + x + dx;
        if (inside(x + dx, y + dy) && depth[nk] !== LAND && comp[nk] < 0) {
          comp[nk] = id;
          stack.push(nk);
        }
      }
    }
    if (size > bestSize) [best, bestSize] = [id, size];
    id++;
  }
  return depth.map((d, k) => (comp[k] === best ? d : LAND));
}

function placePiers(rng, depth, count) {
  const shore = [];
  for (let k = 0; k < W * H; k++) {
    const x = k % W,
      y = (k / W) | 0;
    if (depth[k] === LAND) continue;
    const land = N4.map(([dx, dy]) => [x + dx, y + dy]).filter(
      ([lx, ly]) => inside(lx, ly) && depth[ly * W + lx] === LAND,
    );
    if (land.length) shore.push({ x, y, land });
  }
  if (shore.length < count) return null;
  const chosen = [rng.pick(shore)];
  const probe = { depth };
  while (chosen.length < count) {
    let pick = null,
      score = -1;
    for (const c of shore) {
      const near = Math.min(...chosen.map((q) => pathLength(probe, q, c, 0)));
      const s = near + rng.next() * 1.5;
      if (near >= 3 && near < Infinity && s > score) [pick, score] = [c, s];
    }
    if (!pick) return null;
    chosen.push(pick);
  }
  return chosen.map((c, i) => {
    // Berths are dredged: home always to full depth, about half the others to 2.
    const k = c.y * W + c.x;
    if (i === 0) depth[k] = 3;
    else if (rng.next() < 0.5) depth[k] = Math.max(depth[k], 2);
    const [lx, ly] = rng.pick(c.land);
    return {
      x: c.x,
      y: c.y,
      lx,
      ly,
      letter: i === 0 ? 'H' : String.fromCharCode(64 + i),
      name: i === 0 ? 'Home Quay' : PIER_NAMES[i - 1],
    };
  });
}

function placeCrates(rng, piers, count) {
  const crates = [],
    load = piers.map(() => 0);
  for (let tries = 0; crates.length < count && tries < 200; tries++) {
    const from = rng.int(0, piers.length - 1),
      to = rng.int(0, piers.length - 1);
    if (from === to || load[from] >= 2 || crates.some((c) => c.from === from && c.to === to)) continue;
    load[from]++;
    crates.push({ from, to });
  }
  return crates.length === count ? crates : null;
}

// Every choice the generator makes is independent of contract values, so charts are
// identical across premiums and the balance tool compares like with like.
export function generatePuzzle(level, seed, { premium = DEFAULT_PREMIUM } = {}) {
  const cfg = LEVELS[level];
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = makeRng(mixSeed(seed, level, attempt));
    const depth = keepMainWater(carveChart(rng, cfg));
    if (depth.filter((d) => d !== LAND).length < W * H * 0.55) continue;
    const piers = placePiers(rng, depth, cfg.piers);
    if (!piers) continue;
    const raw = placeCrates(rng, piers, cfg.crates);
    if (!raw) continue;
    const p = {
      id: `L${level}-${seed}`,
      level,
      seed,
      name: cfg.name,
      w: W,
      h: H,
      depth,
      piers,
      home: 0,
      tidePhase: rng.int(0, 5),
      turns: 250,
      stars: [],
    };
    p.crates = raw.map((c) => priceCrate(p, c, premium));
    const tidal = p.crates.filter((c) => c.tidal).length;
    if (!tidal || tidal === p.crates.length) continue;
    // Turn limit: a fraction of what the value-blind Dockhand needs to clear the whole board.
    const full = playGame(p, 'dockhand').state;
    if (!full.locs.every((l) => l === DONE)) continue;
    p.turns = Math.max(12, Math.round(full.t * cfg.factor));
    p.stars = starMarks(p);
    return p;
  }
  throw new Error(`No playable chart for level ${level}, seed ${seed}`);
}

export function getPuzzle(level, seed, opts) {
  return LEVELS[level].intro
    ? introPuzzle(INTRO_PREMIUM)
    : generatePuzzle(level, seed ?? LEVELS[level].seed, opts);
}
