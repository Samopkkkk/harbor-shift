import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, generatePuzzle, getPuzzle, introHint } from '../src/levels.js';
import {
  DONE,
  LAND,
  MOVES,
  WAIT,
  applyAction,
  initialState,
  outcome,
  planRoute,
  replay,
} from '../src/rules.js';
import { STRATEGIES, playGame } from '../src/strategies.js';
import { decodeHash, encodeHash } from '../src/share.js';
import { solveOptimal } from '../tools/solver.mjs';

// The intended intro line: load, deliver to A, take the chest, hold at the bar, cross at high water.
const INTRO_LINE = ['a', '6', '6', '2', 'b', '8', '6', '6', WAIT, WAIT, '6', '6', '6', 'x'];

test('the intro teaches the trade-off and the intended line earns three stars', () => {
  const p = getPuzzle(0);
  assert.deepEqual(
    p.crates.map((c) => [c.value, c.tidal]),
    [
      [2, false],
      [6, true],
      [3, false],
    ],
  );
  assert.deepEqual(p.stars, [3, 6, 8]);
  const { state, error } = replay(p, INTRO_LINE);
  assert.equal(error, undefined);
  assert.equal(state.score, 8);
  assert.deepEqual(outcome(p, state), { over: true, won: true, stars: 3 });
  assert.match(introHint(p, initialState(p)).text, /Load the crate/);
});

test('the intro maximum is 8, confirmed by exhaustive search', () => {
  const p = getPuzzle(0);
  const best = solveOptimal(p);
  assert.ok(best.complete);
  assert.equal(best.best, 8);
});

test('lingering on the intro bar grounds the tug', () => {
  const p = getPuzzle(0);
  const late = [...INTRO_LINE.slice(0, 11), WAIT, '6'];
  const r = replay(p, late);
  assert.equal(r.error, undefined);
  assert.match(applyAction(p, r.state, '6').reason, /Aground/);
});

test('every chart generates deterministically with both kinds of contract', () => {
  for (let level = 1; level < LEVELS.length; level++) {
    const a = getPuzzle(level),
      b = getPuzzle(level);
    assert.deepEqual(a, b, `level ${level} is not deterministic`);
    assert.ok(
      a.crates.some((c) => c.tidal) && a.crates.some((c) => !c.tidal),
      `level ${level} lacks a mix`,
    );
    assert.ok(
      a.stars[0] <= a.stars[1] && a.stars[1] <= a.stars[2],
      `level ${level} star marks out of order`,
    );
    assert.equal(a.depth[a.piers[0].y * a.w + a.piers[0].x], 3, 'home berth is dredged');
    for (const q of a.piers) {
      assert.notEqual(a.depth[q.y * a.w + q.x], LAND);
      assert.equal(a.depth[q.ly * a.w + q.lx], LAND, 'piers are built against land');
    }
  }
});

test('different seeds give different charts', () => {
  const maps = new Set([1, 2, 3, 4, 5].map((seed) => generatePuzzle(3, seed).depth.join('')));
  assert.ok(maps.size >= 4);
});

test('the premium only changes prices, never the chart', () => {
  for (const seed of [11, 12, 13]) {
    const cheap = generatePuzzle(4, seed, { premium: 1 }),
      dear = generatePuzzle(4, seed, { premium: 3 });
    assert.deepEqual(cheap.depth, dear.depth);
    assert.deepEqual(cheap.piers, dear.piers);
    assert.equal(cheap.turns, dear.turns);
    assert.deepEqual(
      cheap.crates.map((c) => [c.from, c.to, c.tidal]),
      dear.crates.map((c) => [c.from, c.to, c.tidal]),
    );
    for (let i = 0; i < cheap.crates.length; i++) {
      if (!cheap.crates[i].tidal) assert.equal(cheap.crates[i].value, dear.crates[i].value);
      else assert.ok(dear.crates[i].value > cheap.crates[i].value);
    }
  }
});

test('strategies play legal games and their logs replay to the same score', () => {
  for (const level of [1, 4, 7]) {
    const p = getPuzzle(level);
    for (const key of Object.keys(STRATEGIES)) {
      const run = playGame(p, key);
      const again = replay(p, run.actions);
      assert.equal(again.error, undefined, `${key} on level ${level}`);
      assert.equal(again.state.score, run.score);
    }
    const best = Math.max(playGame(p, 'dockhand').score, playGame(p, 'navigator').score);
    assert.equal(p.stars[2], best, 'three stars means matching the best automated captain');
  }
});

test('planRoute agrees with a brute-force search through applyAction', () => {
  const p = getPuzzle(5);
  // A crate addressed to nowhere stays aboard, so the draft is fixed for the whole search.
  const probe = { ...p, crates: [...p.crates, { from: 0, to: 99, value: 0, tidal: false }] };
  for (const hold of [[], [p.crates.length]]) {
    for (let t0 = 0; t0 < 6; t0++) {
      const start = {
        ...initialState(probe),
        t: t0,
        hold,
        locs: [...probe.crates.map((c) => c.from).slice(0, -1), hold.length ? -1 : 0],
      };
      for (let goal = 0; goal < p.w * p.h; goal += 5) {
        const gx = goal % p.w,
          gy = (goal / p.w) | 0;
        if (p.depth[goal] === LAND) continue;
        const plan = planRoute(probe, start, gx, gy);
        const brute = bruteArrival(probe, start, gx, gy);
        assert.equal(
          plan ? plan.arrive : null,
          brute,
          `goal ${gx},${gy} from t${t0} hold ${hold.length}`,
        );
        if (plan) {
          let s = start;
          for (const c of plan.codes) s = applyAction(probe, s, c).state;
          assert.deepEqual([s.x, s.y, s.t], [gx, gy, plan.arrive]);
        }
      }
    }
  }
});

function bruteArrival(p, s, gx, gy) {
  let frontier = new Map([[`${s.x},${s.y}`, s]]);
  while (frontier.size) {
    for (const st of frontier.values()) if (st.x === gx && st.y === gy) return st.t;
    const next = new Map();
    for (const st of frontier.values()) {
      for (const code of [WAIT, ...Object.keys(MOVES)]) {
        const r = applyAction(p, st, code);
        if (r.ok && !r.state.ended) next.set(`${r.state.x},${r.state.y}`, r.state);
      }
    }
    frontier = next;
  }
  return null;
}

test('share links round-trip and reject junk', () => {
  const link = encodeHash({ level: 3, seed: 1938, actions: ['a', '6', '5', 'A', 'x'] });
  assert.equal(link, '#L3-1938~a65Ax');
  assert.deepEqual(decodeHash(link), { level: 3, seed: 1938, actions: ['a', '6', '5', 'A', 'x'] });
  assert.deepEqual(decodeHash('#L0-0'), { level: 0, seed: 0, actions: [] });
  for (const junk of ['', '#L99-1', '#L1-abc', '#L1-5~<script>', 'L1-5~9'])
    assert.equal(decodeHash(junk), null, junk);
});

test('a decoded replay reproduces the shift exactly', () => {
  const p = getPuzzle(2);
  const run = playGame(p, 'navigator');
  const d = decodeHash(encodeHash({ level: 2, seed: p.seed, actions: run.actions }));
  const again = replay(getPuzzle(d.level, d.seed), d.actions);
  assert.equal(again.state.score, run.score);
  assert.deepEqual(
    again.state.locs.map((l) => l === DONE),
    run.state.locs.map((l) => l === DONE),
  );
});

test('the published captain links reproduce their scores, turns and outcomes', () => {
  const p = getPuzzle(0);
  for (const [captain, hash, score, turns] of [
    ['dockhand', '#L0-0~a66286688c224444', 5, 14],
    ['navigator', '#L0-0~a662b86655666x', 8, 11],
    ['gambler', '#L0-0~662b86655666x', 6, 11],
  ]) {
    const log = decodeHash(hash);
    const { state, error } = replay(p, log.actions);
    assert.equal(error, undefined);
    assert.deepEqual([state.score, state.t], [score, turns]);
    assert.equal(outcome(p, state).over, true);
    assert.deepEqual(playGame(p, captain).actions, log.actions);
    assert.equal(encodeHash(log), hash);
  }
});
test('replay link parser limits the seed, level and action log', () => {
  for (const hash of ['#L8-11', '#L2-4294967296', '#L2-1~6$', '#L0-0~' + 'aA'.repeat(751), {}])
    assert.equal(decodeHash(hash), null);
  assert.equal(decodeHash('#L2-4294967295').seed, 4294967295);
});
