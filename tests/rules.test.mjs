import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DONE,
  SHIP,
  WAIT,
  END,
  applyAction,
  draftFor,
  initialState,
  isAground,
  isOver,
  loadCode,
  dropCode,
  outcome,
  planRoute,
  replay,
  soundingAt,
  tideAt,
} from '../src/rules.js';

// A one-row strait: deep berth, flat, drying bar, deep berth. Tide phase 0 runs 0,0,1,2,2,1.
const strait = () => ({
  w: 4,
  h: 1,
  depth: [3, 1, 0, 3],
  tidePhase: 0,
  turns: 12,
  home: 0,
  piers: [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
  ],
  crates: [
    { from: 0, to: 1, value: 6, tidal: true },
    { from: 0, to: 1, value: 4, tidal: true },
    { from: 0, to: 1, value: 2, tidal: true },
  ],
  stars: [4, 8, 12],
});

function play(p, codes) {
  let s = initialState(p);
  const events = [];
  for (const c of codes) {
    const r = applyAction(p, s, c);
    assert.ok(r.ok, `action ${c} failed: ${r.reason}`);
    s = r.state;
    events.push(...r.events.map((e) => e.type));
  }
  return { s, events };
}

test('tide table and soundings', () => {
  const p = strait();
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map((t) => tideAt(p, t)),
    [0, 0, 1, 2, 2, 1, 0],
  );
  assert.equal(soundingAt(p, 2, 0, 0), 0);
  assert.equal(soundingAt(p, 2, 0, 3), 2);
  assert.equal(soundingAt(p, -1, 0, 0), -1);
  assert.equal(draftFor(0), 1);
  assert.equal(draftFor(2), 3);
});

test('draft decides where the tug may go', () => {
  const p = strait();
  const s0 = initialState(p);
  assert.ok(applyAction(p, s0, '6').ok, 'empty tug floats over a flat at low water');
  const loaded = applyAction(p, s0, loadCode(0)).state;
  const r = applyAction(p, loaded, '6');
  assert.equal(r.ok, false);
  assert.match(r.reason, /Too shallow/);
  assert.match(applyAction(p, s0, '4').reason, /Land/);
});

test('loading is free, limited by capacity, and drops need a pier', () => {
  const p = strait();
  const { s } = play(p, [loadCode(0), loadCode(1)]);
  assert.equal(s.t, 0);
  assert.deepEqual(s.hold, [0, 1]);
  assert.equal(s.locs[0], SHIP);
  assert.match(applyAction(p, s, loadCode(2)).reason, /full/);
  const back = applyAction(p, s, dropCode(1));
  assert.ok(back.ok);
  assert.equal(back.state.locs[1], 0);
  const empty = play(p, ['6']).s;
  assert.match(applyAction(p, { ...empty, hold: [0], locs: [SHIP, 0, 0] }, dropCode(0)).reason, /pier/);
});

test('crates pay on arrival and the shift ends when everything is delivered', () => {
  const p = { ...strait(), crates: [strait().crates[0]] };
  const { s, events } = play(p, [loadCode(0), WAIT, WAIT, '6', '6', '6']);
  assert.equal(s.locs[0], DONE);
  assert.equal(s.score, 6);
  assert.ok(events.includes('deliver'));
  assert.ok(isOver(p, s));
  assert.equal(outcome(p, s).stars, 1);
});

test('a falling tide grounds the tug until the water returns', () => {
  const p = { ...strait(), depth: [3, 1, 1, 3] };
  // Two crates (draft 3) can sit on a flat only at high water.
  const { s, events } = play(p, [loadCode(0), loadCode(1), WAIT, WAIT, WAIT, '6', WAIT]);
  assert.ok(events.includes('aground'));
  assert.ok(isAground(p, s));
  assert.match(applyAction(p, s, '6').reason, /Aground/);
  const later = play(p, [loadCode(0), loadCode(1), WAIT, WAIT, WAIT, '6', WAIT, WAIT, WAIT, WAIT, WAIT]);
  assert.ok(later.events.includes('refloat'));
  assert.equal(later.s.t, 9);
  assert.ok(!isAground(p, later.s));
});

test('planRoute waits for the tide and its course is legal', () => {
  const p = strait();
  const s = applyAction(p, initialState(p), loadCode(0)).state;
  const r = planRoute(p, s, 3, 0);
  assert.deepEqual(r.codes, [WAIT, WAIT, '6', '6', '6']);
  assert.equal(r.arrive, 5);
  assert.equal(r.waits, 2);
  const two = applyAction(p, s, loadCode(1)).state;
  assert.equal(planRoute(p, two, 3, 0), null, 'draft 3 never clears a drying bar');
  assert.equal(
    planRoute(p, initialState(p), 3, 0).arrive,
    4,
    'an empty tug still needs half tide over the bar',
  );
});

test('replay is deterministic and reports the first illegal action', () => {
  const p = strait();
  const codes = [loadCode(0), WAIT, WAIT, '6', '6', '6'];
  assert.deepEqual(replay(p, codes).state, replay(p, codes).state);
  const bad = replay(p, [WAIT, '4', WAIT]);
  assert.equal(bad.index, 1);
  assert.equal(bad.state.t, 1);
});

test('ending the shift early is an action, and nothing follows it', () => {
  const p = strait();
  const { s } = play(p, [END]);
  assert.ok(isOver(p, s));
  assert.equal(applyAction(p, s, WAIT).ok, false);
  assert.equal(outcome(p, s).won, false);
});

test('an intermediate delivery can open a channel that never admits a full load', () => {
  const p = strait();
  p.depth = [3, 3, 0, 3];
  p.piers.push({ x: 1, y: 0 });
  p.crates[0].to = 2;
  const { s } = play(p, ['a', 'b']);
  const route = planRoute(p, s, 3, 0);
  assert.equal(route.arrive, 5);
  const result = play(p, ['a', 'b', ...route.codes]);
  assert.equal(result.s.score, 10);
  assert.deepEqual(result.s.locs, [DONE, DONE, 0]);
  assert.deepEqual([result.s.x, result.s.y], [3, 0]);
});

test('a route cannot continue through the last delivery', () => {
  const p = strait();
  p.crates = [p.crates[0]];
  p.piers[1].x = 1;
  const { s } = play(p, ['a']);
  assert.equal(planRoute(p, s, 3, 0), null);
  assert.equal(planRoute(p, play(p, ['x']).s, 3, 0), null);
});

test('unknown actions and non-grid coordinates are rejected without mutation', () => {
  const p = strait();
  const s = initialState(p);
  for (const code of [null, 6, 'constructor', 'load', '']) {
    assert.equal(applyAction(p, s, code).ok, false);
  }
  assert.equal(planRoute(p, s, 0.5, 0), null);
  assert.deepEqual(s, initialState(p));
});
