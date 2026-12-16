// End-to-end check. Regenerate each chart from the link and independently
// re-score its delivery ledger instead of trusting the strategy's total.
import assert from 'node:assert/strict';
import { getPuzzle, LEVELS } from '../src/levels.js';
import { replay, isOver, starsFor, DONE } from '../src/rules.js';
import { encodeHash, decodeHash } from '../src/share.js';
import { playGame, STRATEGIES } from '../src/strategies.js';

const count = Number(process.argv[2] ?? 200);
if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffffff)
  throw new Error('Expected a positive seed count.');
let charts = 0,
  runs = 0,
  actions = 0;
for (let level = 1; level < LEVELS.length; level++) {
  for (let seed = 1; seed <= count; seed++) {
    const p = getPuzzle(level, seed);
    assert.ok(p.turns > 0 && p.stars[0] > 0, p.id);
    const best = Math.max(
      ...Object.keys(STRATEGIES).map((captain) => {
        const course = playGame(p, captain);
        const link = encodeHash({ level, seed, actions: course.actions });
        const log = decodeHash(link);
        assert.deepEqual(log, { level, seed, actions: course.actions }, link);
        const chart = getPuzzle(log.level, log.seed);
        const played = replay(chart, log.actions);
        assert.equal(played.error, undefined, link);
        assert.deepEqual(played.state, course.state, link);
        assert.ok(isOver(chart, played.state), link);
        const earned = played.state.locs.reduce(
          (sum, loc, i) => (loc === DONE ? sum + chart.crates[i].value : sum),
          0,
        );
        assert.equal(earned, played.state.score, link);
        actions += log.actions.length;
        runs++;
        return earned;
      }),
    );
    assert.equal(starsFor(p, best), 3, p.id);
    charts++;
  }
}
console.log(`Verified ${charts} charts, ${runs} replays and ${actions} actions.`);
