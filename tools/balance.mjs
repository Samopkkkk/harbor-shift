// Headless balance experiment.
//   node tools/balance.mjs [--seeds 30] [--premiums 1,1.25,1.5,2,2.5,3] [--optimum 4]
// Plays the automated captains on the same generated charts (levels 1–7, seeds 1..N)
// while sweeping the tide-contract premium. Charts, contracts and turn limits are
// identical across premiums; only prices change. Optionally solves a few small
// charts exactly to show how far the captains sit from the optimum.

import { DEFAULT_PREMIUM, LEVELS, generatePuzzle } from '../src/levels.js';
import { DONE, WAIT } from '../src/rules.js';
import { STRATEGIES, playGame } from '../src/strategies.js';
import { solveOptimal } from './solver.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const START = Number(arg('start', 1));
const SEEDS = Number(arg('seeds', 30));
const PREMIUMS = arg('premiums', '1,1.25,1.5,2,2.5,3').split(',').map(Number);
const OPTIMUM = Number(arg('optimum', 0));
if (
  ![SEEDS, START, OPTIMUM].every(Number.isSafeInteger) ||
  START < 0 ||
  SEEDS <= 0 ||
  OPTIMUM < 0 ||
  OPTIMUM > SEEDS ||
  START + SEEDS - 1 > 0xffffffff ||
  PREMIUMS.some((n) => !Number.isFinite(n) || n <= 0)
) {
  throw new Error(
    'Expected positive prices, a valid seed range and an optimum count within that range.',
  );
}
const KEYS = Object.keys(STRATEGIES);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const fmt = (x, d = 1) => x.toFixed(d);

function measure(premium) {
  const rows = [];
  for (let level = 1; level < LEVELS.length; level++) {
    for (let seed = START; seed < START + SEEDS; seed++) {
      const p = generatePuzzle(level, seed, { premium });
      const value = (c) => c.value;
      const sum = (list) => list.map(value).reduce((a, b) => a + b, 0);
      const supply = sum(p.crates.filter((c) => c.tidal)) / sum(p.crates);
      const row = { level, seed, p, supply };
      for (const key of KEYS) {
        const run = playGame(p, key);
        const tideCoins = p.crates.reduce(
          (sum, c, i) => sum + (c.tidal && run.state.locs[i] === DONE ? c.value : 0),
          0,
        );
        row[key] = {
          score: run.score,
          tideShare: run.score ? tideCoins / run.score : 0,
          waits: run.actions.filter((a) => a === WAIT).length,
        };
      }
      rows.push(row);
    }
  }
  return rows;
}

console.log(
  `# Harbor Shift · ${LEVELS.length - 1} levels × ${SEEDS} seeds per premium (${START}–${START + SEEDS - 1})\n`,
);
console.log(
  `| premium | ${KEYS.map((k) => STRATEGIES[k].label + ' mean').join(' | ')} | Navigator beats Dockhand | ties | Dockhand beats Navigator | Tide share of available value | Navigator coins from tide | Navigator waits/shift |`,
);
console.log(`|---|${KEYS.map(() => '---').join('|')}|---|---|---|---|---|---|`);

let byLevelAtDefault = null;
for (const premium of PREMIUMS) {
  const rows = measure(premium);
  const nav = rows.map((r) => r.navigator.score),
    dock = rows.map((r) => r.dockhand.score);
  const win = rows.filter((r, i) => nav[i] > dock[i]).length,
    tie = rows.filter((r, i) => nav[i] === dock[i]).length;
  const pct = (n) => `${n} (${fmt((100 * n) / rows.length, 1)}%)`;
  console.log(
    `| ${premium} | ${KEYS.map((k) => fmt(mean(rows.map((r) => r[k].score)))).join(' | ')} | ${pct(win)} | ${pct(tie)} | ${pct(rows.length - win - tie)} | ${fmt(100 * mean(rows.map((r) => r.supply)), 1)}% | ${fmt(100 * mean(rows.map((r) => r.navigator.tideShare)), 1)}% | ${fmt(mean(rows.map((r) => r.navigator.waits)))} |`,
  );
  if (premium === DEFAULT_PREMIUM) byLevelAtDefault = rows;
}

if (byLevelAtDefault) {
  console.log(
    `\n## Level means at ${DEFAULT_PREMIUM}×\n\nThe last column compares the better of Dockhand and Navigator to the available value on each chart.\n`,
  );
  console.log(
    `| level | turns | ${KEYS.map((k) => STRATEGIES[k].label).join(' | ')} | best / total value |`,
  );
  console.log(`|---|---|${KEYS.map(() => '---').join('|')}|---|`);
  for (let level = 1; level < LEVELS.length; level++) {
    const rows = byLevelAtDefault.filter((r) => r.level === level);
    const total = rows.map((r) => r.p.crates.reduce((s, c) => s + c.value, 0));
    const best = rows.map((r) => Math.max(r.dockhand.score, r.navigator.score));
    console.log(
      `| ${level} ${LEVELS[level].name} | ${fmt(mean(rows.map((r) => r.p.turns)))} | ${KEYS.map((k) => fmt(mean(rows.map((r) => r[k].score)))).join(' | ')} | ${fmt(100 * mean(best.map((b, i) => b / total[i])), 0)}% |`,
    );
  }
}

if (OPTIMUM > 0) {
  console.log(`\n## Optimum without re-staging · levels 1–3 at ${DEFAULT_PREMIUM}×\n`);
  console.log('| level | seed | optimum | Dockhand | Navigator | Gambler |');
  console.log('|---|---|---|---|---|---|');
  for (let level = 1; level <= 3; level++) {
    for (let seed = START; seed < START + OPTIMUM; seed++) {
      const p = generatePuzzle(level, seed);
      const opt = solveOptimal(p, 2e6);
      const s = KEYS.map((k) => playGame(p, k).score);
      console.log(
        `| ${level} | ${seed} | ${opt.best}${opt.complete ? '' : ' (search capped)'} | ${s.join(' | ')} |`,
      );
    }
  }
}
