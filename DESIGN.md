# What should waiting be worth?

The chest on the first chart is six moves from pier A. The shortest trip also requires two waits. Those turns are the price of the crossing.

[Watch the crossing](https://samopkkkk.github.io/harbor-shift/#L0-0~a662b86655666x). At turn 6 the tug has reached the last deep cell. The bar ahead has depth 0. **Take the helm** and follow the tide chart. Enter the shallows one turn too late and the tide falls before you clear the bar.

## The decision

I kept the tide bonus at **2× in the tutorial** to make the choice easy to see. For generated charts I lowered it to **1.25×**, rounded to the nearest coin. I wanted a captain who accounts for time to usually outperform a captain who favors deep water, while keeping quick jobs worth doing.

The first version gave Navigator almost 89% of its earnings from tide jobs. Some of that imbalance comes from geography. Even before a bonus, roughly three quarters of available value is behind a tidal crossing. I measured both the value **offered** and the value **earned** to separate those effects.

| First sample · 1,400 charts | Navigator wins vs. Dockhand | Tie | Tide share offered | Tide share earned by Navigator |
| --- | ---: | ---: | ---: | ---: |
| 1× | 64.4% | 29.1% | 74.7% | 71.8% |
| **1.25×** | **69.8%** | **22.9%** | **79.0%** | **80.2%** |
| 1.5× | 78.0% | 15.2% | 81.3% | 84.3% |
| 2× | 84.1% | 10.1% | 84.3% | 88.9% |

Each percentage of coins is the mean of per-chart shares. A win means a strictly higher score. I used head-to-head results because simply raising prices makes all three captains richer. [Full six-price sweep](evidence/tuning.md)

On [1,400 new charts](evidence/check.md), the lower bonus reduced Navigator's win rate against Dockhand from 81.6% to 69.8%. Quick jobs supplied 19.9% of Navigator's coins at 1.25×, up from 11.7% at 2×. Most of the remaining outcomes were ties. A quick-first captain still wins outright on just 83 of 1,400 charts. The next playtest should examine whether players can spot the profitable quick jobs in time.

## What stays fixed

* The [generator](src/levels.js) draws a connected 9 × 7 harbor and a mix of jobs. A quick job has a low-water path at draft 2. A tide job needs higher water. A two-crate tug draws 3, so it can never cross a bar with base depth 0 and a maximum tide of 2.
* Price starts at `1 + floor(shortest water path / 3)`. Only tide jobs receive the multiplier. Chart layout, cargo endpoints, tide phase and time budget stay fixed across prices. The tutorial has a separate budget of 14 turns.
* Generated turn budgets run from 95% down to 68% of the time Dockhand needs to clear the board with a generous allowance. The three-star mark is the better score of Dockhand and Navigator on that chart. One and two stars use rounded 60% and 85% thresholds.
* All [three captains](src/strategies.js) use the same tide-aware route planner. They carry one crate at a time. Dockhand prefers quick jobs, Navigator maximizes coins per turn and Gambler takes the highest available payout. Each decision is greedy.

## Can a player do better?

[Morning Run, seed 3](https://samopkkkk.github.io/harbor-shift/#L2-3) gives three stars at 17 coins. The [solver](tools/solver.mjs) can earn 18. It enumerates movement, waits and legal loads, including double loads, but excludes unloading a crate at an intermediate pier. That makes the result a lower bound for unrestricted play. The player can beat the star target.

The simulations measure how these policies behave. They cannot tell us whether the timing is clear, whether the player enjoys waiting, or whether two players would choose different routes. No human playtest data is included.

## Reproduce

Use Node.js 24 in the repository root. The first command evaluates seeds 1–200 for seven difficulty settings at six prices, then checks the first three seeds of the first three settings with the solver. The second compares the selected price against the original on seeds 201–400.

```sh
node tools/balance.mjs --seeds 200 --optimum 3 > tuning.local.md
diff -u evidence/tuning.md tuning.local.md
node tools/balance.mjs --start 201 --seeds 200 --premiums 1.25,2 > check.local.md
diff -u evidence/check.md check.local.md
```

For a shorter run, use `npm run balance -- --seeds 5 --premiums 1.25,2`.
