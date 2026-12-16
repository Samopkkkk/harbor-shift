// Exhaustive search for the best possible score on a chart, used by tests and the
// balance report as a yardstick. It explores every move/wait/load sequence turn by
// turn but never sets cargo down at an intermediate pier, so it is the optimum over
// plans without re-staging (a lower bound on the true optimum).

import {
  CAPACITY,
  MOVES,
  WAIT,
  applyAction,
  initialState,
  isOver,
  loadCode,
  pierAt,
} from '../src/rules.js';

const key = (s) => `${s.x},${s.y}|${s.locs.join(',')}`;

function withLoads(p, s, out) {
  out.set(key(s), s);
  const pier = pierAt(p, s.x, s.y);
  if (pier < 0 || s.hold.length >= CAPACITY) return;
  s.locs.forEach((loc, id) => {
    if (loc !== pier) return;
    const r = applyAction(p, s, loadCode(id));
    if (r.ok && !out.has(key(r.state))) withLoads(p, r.state, out);
  });
}

export function solveOptimal(p, maxStates = 3e6) {
  let layer = new Map();
  withLoads(p, initialState(p), layer);
  let best = 0,
    explored = 0;
  while (layer.size) {
    const next = new Map();
    for (const s of layer.values()) {
      best = Math.max(best, s.score);
      if (isOver(p, s)) continue;
      for (const code of [WAIT, ...Object.keys(MOVES)]) {
        const r = applyAction(p, s, code);
        if (r.ok) withLoads(p, r.state, next);
      }
    }
    explored += layer.size;
    if (explored > maxStates) return { best, complete: false, explored };
    layer = next;
  }
  return { best, complete: true, explored };
}
