// Automated captains. They play through the exact same rules as the UI (applyAction +
// planRoute), one crate at a time, and differ only in how they choose the next contract.

import { END, applyAction, initialState, isOver, loadCode, planRoute } from './rules.js';

function run(p, s, codes) {
  for (const code of codes) {
    const r = applyAction(p, s, code);
    if (!r.ok) throw new Error(`Strategy produced an illegal action ${code}: ${r.reason}`);
    s = r.state;
  }
  return s;
}

// Sail to the crate, load it, then time the delivery leg from the moment of loading.
function legFor(p, s, id) {
  const from = p.piers[s.locs[id]],
    to = p.piers[p.crates[id].to];
  const pickup = planRoute(p, s, from.x, from.y);
  if (!pickup || pickup.arrive >= p.turns) return null;
  const loaded = run(p, s, [...pickup.codes, loadCode(id)]);
  const drop = planRoute(p, loaded, to.x, to.y);
  if (!drop) return null;
  return {
    codes: [...pickup.codes, loadCode(id)],
    time: pickup.codes.length + drop.codes.length,
    waits: pickup.waits + drop.waits,
  };
}

function chooser(rank) {
  return (p, s) => {
    if (s.hold.length) {
      const to = p.piers[p.crates[s.hold[0]].to];
      return planRoute(p, s, to.x, to.y)?.codes ?? null;
    }
    let best = null;
    s.locs.forEach((loc, id) => {
      if (loc < 0) return;
      const leg = legFor(p, s, id);
      if (!leg) return;
      const key = rank(p.crates[id], leg);
      if (!best || key < best.key) best = { key, codes: leg.codes };
    });
    return best?.codes ?? null;
  };
}

export const STRATEGIES = {
  // Takes every quick contract first (nearest first) and only touches tide contracts when nothing else is left.
  dockhand: {
    label: 'Dockhand',
    note: 'quick jobs first, shortest trip first',
    choose: chooser((c, leg) => (c.tidal ? 1e6 : 0) + leg.time),
  },
  // Ranks every contract by coins per turn, counting the turns spent waiting for water.
  navigator: {
    label: 'Navigator',
    note: 'best coins per turn, tide waits included',
    choose: chooser((c, leg) => -c.value / leg.time),
  },
  // Chases the biggest payout first regardless of how long it takes.
  gambler: {
    label: 'Gambler',
    note: 'biggest contract first',
    choose: chooser((c, leg) => -c.value * 1000 + leg.time),
  },
};

export function playGame(p, strategy) {
  const choose = typeof strategy === 'string' ? STRATEGIES[strategy].choose : strategy.choose;
  let s = initialState(p);
  const actions = [];
  for (let guard = 0; !isOver(p, s) && guard < 500; guard++) {
    let codes = choose(p, s);
    if (!codes || !codes.length) codes = [END];
    s = run(p, s, codes);
    actions.push(...codes);
  }
  return { state: s, actions, score: s.score };
}
