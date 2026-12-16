# Harbor Shift

**[Play in your browser](https://samopkkkk.github.io/harbor-shift/) · [Watch the 11-turn crossing](https://samopkkkk.github.io/harbor-shift/#L0-0~a662b86655666x) · [Read the balance study](DESIGN.md)**

You have fourteen turns, a tug and a cargo hold with two slots. The first delivery pays two coins. At pier A you can head north for an easy job, or load a chest worth six and wait for the sandbar to flood.

The second crate is tempting. It also makes your boat sit too deep to cross that bar, even at high tide.

## Try the same chart three ways

| Captain | How it chooses a job | First Light |
| --- | --- | --- |
| [Dockhand](https://samopkkkk.github.io/harbor-shift/#L0-0~a66286688c224444) | Favors deep routes, then short trips | 5 coins in 14 turns |
| [Gambler](https://samopkkkk.github.io/harbor-shift/#L0-0~662b86655666x) | Takes the biggest payout first | 6 coins in 11 turns |
| [Navigator](https://samopkkkk.github.io/harbor-shift/#L0-0~a662b86655666x) | Counts waiting time when comparing coins per turn | 8 coins in 11 turns |

Choose **Take the helm** during a replay to try a different ending. Open **Compare three captains** on any generated chart to get fresh runs for that seed.

## Play

1. Select the highlighted **H → A** contract to load it. Select the same row again to plot the route, then choose **Sail course**. The tug delivers automatically.
2. Read the numbers on the chart. They show the current depth. Your draft starts at 1 and grows by 1 per crate. A falling tide can strand you. Wait for deeper water or undo the course.
3. Use the tide table to time your next job. Each move or wait costs one turn. You can set cargo down at a pier for free. Earn the first star to win, then end the shift or chase a higher score.

Tap a destination twice to plot and sail. On desktop you can hover to preview, then click to sail. Arrow keys or WASD move one cell. Space waits, 1 loads the first crate, Q unloads the last, Z undoes a course and R restarts.

## Build and verify

No dependencies or build step. Use any static HTTP server for the browser and Node.js 24 for the checks.

```sh
git clone https://github.com/Samopkkkk/harbor-shift.git
cd harbor-shift
npm test
npm run verify
npm run serve
```

Open [localhost](http://127.0.0.1:8000/). The replay check regenerates 1,400 charts from share links, verifies 4,200 complete shifts and independently totals the delivered cargo. The [CI workflow](.github/workflows/check.yml) also reproduces a second sample of the balance study.

## Inside the game

* [Rules and routing](src/rules.js) use the same action transitions for manual play, three strategies and replays. An intermediate delivery changes the draft, so two routes to the same cell can have different futures.
* [Chart generation](src/levels.js) starts with a hand-built tutorial and seven seeded difficulty settings. Try [Neap Tide](https://samopkkkk.github.io/harbor-shift/#L3-1938) or [King Tide](https://samopkkkk.github.io/harbor-shift/#L7-9150).
* [SVG rendering](src/chart.js) draws the coast, soundings, tug, cargo, routes and tides in code. The [browser controller](src/main.js) handles input, undo, reduced motion and sharing.
* [Balance experiment](tools/balance.mjs) compares the reward for waiting across identical charts. The [design note](DESIGN.md) explains the change from 2× to 1.25× for generated charts and the limits of automated play.

Replay links store the chart number, seed and actions in the URL fragment. Scores and motion preferences stay in local browser storage. Changing the generator or rules can invalidate old links.
