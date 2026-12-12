# Fitting playoff probabilities to market prices

The simulator fits its forecast before a visitor makes any picks. It starts with direct game prices and Elo with travel and rest for unpriced games, then adjusts the weight of each simulated season to fit playoff and game prices together. The probability of a playoff berth, division title or bye comes from that same set of seasons. A pick fixes the game result and changes the conditional forecast. [Simulation logic](SIMULATION_LOGIC.md)

## Agreement with playoff prices

These gaps use the absolute difference between the simulated probability and the original playoff quote. Each priced team counts equally. Total and worst gap answer different questions. The default forecast uses the same 10,000 draws as the fit. A second run with 30,000 independent draws tests sensitivity to simulation noise.

| 2026 Week 14 snapshot, 29 quoted teams | Total gap (pp) | Mean gap (pp) | Worst gap (pp) | Within 2 pp |
| --- | ---: | ---: | ---: | ---: |
| Game markets and score-based Elo with travel and rest | 56.04 | 1.93 | 10.25 | 18/29 |
| Fitted baseline | 8.50 | 0.29 | 1.00 | 29/29 |
| Fitted model on independent draws | 12.71 | 0.44 | 1.03 | 29/29 |

On the 10,000 baseline draws, seven berths per conference and the teams that always or never qualified imposed a lower bound of 8.50 points of total absolute error. The fit reached that bound to two decimals. Its scope is the sampled seasons.

The December 9 snapshot at 1:42 a.m. Pacific had 31 direct game prices. Their largest decisive-game gap after fitting was 0.004 percentage points on the baseline. Cleveland moved from 60.75% to 50.76% against a playoff price of 50.5%. With the same fitted model, picking Cleveland to beat Atlanta gives the Browns 60.50% to make the playoffs. Picking Atlanta gives Cleveland 29.75%. Run `node scripts/backtest/eloFactors/marketFit.mjs --picks` to reproduce both branches. [Frozen quotes and schedule](../scripts/backtest/data/2026-week14-markets.json)

| 2025 weekly replay, 509 quoted team-weeks | Mean gap (pp) | Worst gap (pp) | Within 2 pp | Weeks with every quote within 2 pp |
| --- | ---: | ---: | ---: | ---: |
| Game markets and score-based Elo with travel and rest | 7.19 | 45.63 | 154/509 | 0/18 |
| Fitted baseline | 0.78 | 4.00 | 473/509 | 14/18 |
| Fitted model on independent draws | 0.91 | 4.00 | 449/509 | 8/18 |

In 2025 Week 7, the 16 NFC prices summed to 740.5%. Awarding seven berths requires 700%. Even a perfectly even allocation of that 40.5-point discrepancy leaves at least one team 2.53 points away. Other limits include clinched or eliminated teams, conflicting game prices and rare outcomes absent from the sample. The replay measures agreement with quoted prices. The earlier studies below score forecasts against actual outcomes. Reproduce all 18 cutoffs with `npm run backtest:market-fit`, or check current prices with `node scripts/debug_simulation.cjs`. [Replay script](../scripts/backtest/eloFactors/marketFit.mjs)

## Earlier accuracy experiments

The experiments below compared previous models on the only completed season in our archive with game and season prices. In those tables, “Current” denotes the game-price and Elo baseline used at the time of the experiment. Weighting to playoff and division prices increased playoff forecast error against actual outcomes in that replay, both before picks and after revealing one or two game results.

## Large gaps with travel and rest

This earlier experiment used the playoff quote as a comparison for the forecast with no picks. Run `node scripts/debug_simulation.cjs` to rank the current gaps and see how many remaining games for each team depend on Elo. For a large gap, check the standings and kickoff dates, the quote’s timestamp and bid/ask, and whether the unpriced games depend on information such as a change of quarterback. A pick changes the set of possible seasons and may legitimately widen the difference.

We replayed the 18 weekly cutoffs of 2025 with the travel and rest coefficients fitted through 2024. For each team with a playoff quote, we compared its no-pick forecast to the quote and grouped cases by the size of that gap. We also fitted ratings to all available playoff prices and reran the same schedule. Each method used 10,000 simulations with shared random draws. The one-pick scores reveal the actual result of the team’s game that week. Fitting happens before the pick. Lower Brier scores are better.

| Baseline gap | Team-week forecasts | Model | Market price | Model fitted to markets | After-pick forecasts | After pick, model | After pick, fitted |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All quoted teams | 509 | 0.1592 | 0.1869 | 0.1853 | 475 | 0.1416 | 0.1707 |
| At least 10 points | 127 | 0.2066 | 0.2885 | 0.2830 | 120 | 0.1952 | 0.2800 |
| At least 20 points | 38 | 0.1746 | 0.3101 | 0.3000 | 34 | 0.1388 | 0.2887 |

These are repeated weekly observations from one completed season. The 10-point and 20-point cutoffs describe the sample. Reproduce this comparison with `npm run backtest:market-gaps`. [Replay](../scripts/backtest/eloFactors/marketGaps.mjs)

### Reconciling prices without identifying the cause

We tested two smaller adjustments on the same weekly snapshots. Both start with the rating change suggested by the playoff-price fit. The first applies one quarter of that change. The second also fits relative team strengths to the available Kalshi game prices after accounting for opponents, home field, travel and rest. When both sets of prices suggest the same direction for a team, it applies one quarter of the smaller implied change. When they disagree or one signal is missing, that team keeps its original rating. The one-quarter fraction was a trial value. Both rules keep directly quoted game probabilities fixed and rerun the schedule from the adjusted ratings. All adjustments are set before a hypothetical pick.

| 2025 rule | Playoff price gap, RMS percentage points | Playoff Brier before picks | Playoff Brier after one pick | Unpriced game Brier |
| --- | ---: | ---: | ---: | ---: |
| Elo, travel and rest | 10.84 | 0.1592 | 0.1416 | 0.2405 |
| Quarter playoff adjustment | 8.24 | 0.1640 | 0.1471 | 0.2417 |
| Quarter adjustment requiring agreement | 9.66 | 0.1606 | 0.1433 | 0.2405 |
| Full playoff fit | 1.85 | 0.1853 | 0.1707 | 0.2509 |

The price-gap and pre-pick columns cover 509 quoted team-weeks. The one-pick column covers 475 with an observed decisive game for that team in the forecast week. The last column covers 1,835 game forecasts lacking both a Kalshi quote and a sportsbook line in the archive. All variants moved closer to the season markets. Requiring agreement matched the original unpriced-game score to four decimals and gave slightly worse playoff forecasts after picks. In the 120 one-pick cases where the original gap was at least 10 percentage points, the original model scored 0.1952, the rule requiring agreement scored 0.2000, and the quarter playoff adjustment scored 0.2098. These retrospective comparisons reuse weekly forecasts of the same season outcomes.

In the December 9, 2026 snapshot, Elo gave Cleveland 72.3% against Atlanta and 43.3% against the Giants. The Kalshi game prices were 68% and 40%. On 50,000 paired season draws, the original model put Cleveland at 59.9% to qualify. The quarter playoff adjustment gave 58.6%, and the adjustment requiring agreement gave 59.2%. The playoff contract was 50.5%. These comparisons use the rest of the league's quotes as well. A playoff price alone cannot distinguish between a change to Cleveland's strength and a change to its rivals. [Frozen prices and fixtures](../scripts/backtest/data/2026-week14-markets.json)

## What the comparison tests

Every week of the 2025 regular season was replayed as of one minute before its first kickoff. All five models start with the same completed games, schedule and tiebreakers. The outcome labels are the final seeds. Prices are the last eligible historical candles at each cutoff. Each game or team can contribute again at a later forecast date.

| Model | How it simulates the remaining games |
| --- | --- |
| Elo only | Uses the team's score-derived rating, home field and ratings updated along each simulated season. |
| Current | Uses a direct game price wherever one is available and Elo everywhere else. |
| Market + 50/50 | Uses direct game prices and gives both sides of every unpriced game equal chances of a decisive win. |
| Market weighted | Starts from Market + 50/50. Weights complete seasons to fit available game, playoff and division prices together. |
| Weighted Elo | Applies the same procedure to the current model's simulations. |

At each weekly cutoff, the two fitted models each use 20,000 training seasons. A season gets a larger weight when its combination of game winners and final seeds helps the full simulated league match the quoted probabilities. All 14 playoff berths, eight division titles and two byes still belong to actual teams in each simulation. The fit uses only prices available at that cutoff. It never sees the eventual results. The decisive game-win target accounts for ties, and the starting simulator keeps its usual 0.3% tie probability.

The fit minimizes log mean exponential weight minus the dot product of prices and coefficients, plus a quadratic penalty. The penalty coefficients are 0.002 for game prices and 0.01 for season markets, with the conventional one-half multiplier. If training weights would have an effective sample size below 20% of training paths, all coefficients are scaled down until that floor is met. These settings were fixed before comparing outcomes. A separate 20,000 paths per starting model are used to score both market agreement and predictions. Unweighted models reuse the corresponding evaluation draws.

To test a pick, we reveal the actual winner of each decisive game and evaluate playoff, division and bye forecasts for both participants. The two-pick test also reveals the next game in kickoff order in the same week, wrapping around at the end. The paired game is chosen using the schedule alone. All models use the same cases. For each model, the forecast is the weighted fraction of seasons with the indicated result or results. Both picks concern teams playing their first game since the forecast cutoff, so the Elo game probabilities for the picks are already determined. No model refits to prices after seeing a pick. Scenarios involving the one observed tie are excluded from these win/loss tests. Only the branches that took place have verifiable season outcomes.

## 2025 results

### Forecast accuracy

Mean Brier scores by forecast. Lower is better.

| Forecast | Count | Elo only | Current | Market + 50/50 | Market weighted | Weighted Elo |
| --- | --- | --- | --- | --- | --- | --- |
| Playoffs, before picks | 576 | 0.1383 | 0.1420 | 0.1370 | 0.1589 | 0.1614 |
| Division, before picks | 576 | 0.1464 | 0.1544 | 0.1477 | 0.1783 | 0.1819 |
| No. 1 seed, before picks | 576 | 0.0508 | 0.0505 | 0.0494 | 0.0509 | 0.0521 |
| Playoffs, one pick | 542 | 0.1237 | 0.1255 | 0.1208 | 0.1443 | 0.1470 |
| Division, one pick | 542 | 0.1384 | 0.1428 | 0.1360 | 0.1678 | 0.1708 |
| No. 1 seed, one pick | 542 | 0.0479 | 0.0476 | 0.0467 | 0.0483 | 0.0491 |
| Playoffs, two picks | 540 | 0.1235 | 0.1253 | 0.1208 | 0.1438 | 0.1467 |
| Division, two picks | 540 | 0.1379 | 0.1422 | 0.1354 | 0.1671 | 0.1706 |
| No. 1 seed, two picks | 540 | 0.0483 | 0.0480 | 0.0469 | 0.0486 | 0.0496 |
| Current-week game winner | 271 | 0.2266 | 0.2139 | 0.2141 | 0.2140 | 0.2133 |
| Future unpriced game winner | 2134 | 0.2422 | 0.2416 | 0.2499 | 0.2503 | 0.2443 |

### Improvement from revealing the pick

Pregame Brier score minus post-pick Brier score for the same clubs. Positive means the pick improved the forecast.

| Forecast | Elo only | Current | Market + 50/50 | Market weighted | Weighted Elo |
| --- | --- | --- | --- | --- | --- |
| one / playoff | 0.0133 | 0.0155 | 0.0151 | 0.0138 | 0.0137 |
| one / division | 0.0080 | 0.0120 | 0.0120 | 0.0109 | 0.0114 |
| one / bye | 0.0031 | 0.0032 | 0.0027 | 0.0025 | 0.0030 |
| two / playoff | 0.0126 | 0.0148 | 0.0144 | 0.0135 | 0.0132 |
| two / division | 0.0075 | 0.0115 | 0.0115 | 0.0106 | 0.0106 |
| two / bye | 0.0028 | 0.0030 | 0.0027 | 0.0024 | 0.0028 |

### Agreement with contemporaneous quotes

Root mean squared gap in percentage points, evaluated on fresh simulation draws.

| Market | Quotes | Elo only | Current | Market + 50/50 | Market weighted | Weighted Elo |
| --- | --- | --- | --- | --- | --- | --- |
| game | 452 | 12.34 | 0.31 | 0.31 | 1.04 | 1.05 |
| playoff | 509 | 13.06 | 10.75 | 12.61 | 3.32 | 2.72 |
| division | 514 | 12.32 | 10.58 | 10.85 | 2.85 | 2.43 |

### Playoff accuracy by season phase

| Weeks | Elo only | Current | Market + 50/50 | Market weighted | Weighted Elo |
| --- | --- | --- | --- | --- | --- |
| 1 to 6 | 0.2168 | 0.2100 | 0.2090 | 0.2177 | 0.2199 |
| 7 to 12 | 0.1479 | 0.1550 | 0.1427 | 0.1855 | 0.1908 |
| 13 to 18 | 0.0501 | 0.0610 | 0.0592 | 0.0735 | 0.0736 |

### Effective sample sizes

Smallest effective sample across the 18 held-out weeks or their scored pick scenarios.

| Model | Baseline | One pick | Two picks |
| --- | --- | --- | --- |
| Market weighted | 3305 | 407 | 184 |
| Weighted Elo | 3320 | 445 | 276 |

The unweighted 50/50 fallback scored best for season outcomes in 2025. Elo scored better for the missing game prices themselves. For the 2,134 decisive unquoted game forecasts, current scored 0.2416, the flat fallback scored 0.2499 and the market-weighted replacement scored 0.2503. These include repeated forecasts of the same future game. Fitting season markets can improve agreement with those prices without recovering the strength of the individual matchups.

Before Week 13, the archived playoff prices put Indianapolis at about 85% and Pittsburgh at about 23%. Pittsburgh qualified and Indianapolis missed. Moving toward the market in cases like these carried a cost on the final outcomes. A second run with independent simulation seeds reproduced the result. The one-pick playoff scores were 0.1254 for current, 0.1454 for market weighted and 0.1473 for weighted Elo. The independent run checks simulation noise. Both runs are still comparisons on one NFL season.

## Cleveland in Week 14 of 2026

The December 9 snapshot at 1:42 a.m. Pacific has 31 quoted games, 29 team playoff prices, 29 division prices and 160 seed prices, including 19 No. 1 seed contracts. This example adds the available seed quotes to the fit. Kalshi's historical catalogs for these seed series have no 2025 contracts, so the historical scores above evaluate No. 1 seed predictions derived from games and standings without using a direct seed target. The Week 14 example has no final season label. [Kalshi market data](https://docs.kalshi.com/api-reference/market/get-markets)

| Cleveland playoff probability | Current | Market weighted | Weighted Elo |
| --- | ---: | ---: | ---: |
| Before picks | 60.0% | 56.5% | 55.6% |
| Beat Atlanta | 69.9% | 64.8% | 65.0% |
| Lose to Atlanta | 38.9% | 38.3% | 34.3% |
| Beat Atlanta and the Giants | 85.0% | 80.2% | 81.1% |

A fitted season price does not uniquely determine which opponent Cleveland is likely to beat. For example, the Indianapolis matchup had no direct price at the cutoff. The current model gave Cleveland a 75.0% chance of a decisive win. The market-weighted model inferred 47.7%, and weighted Elo inferred 73.6%, even though those two fitted models projected Cleveland's playoff chances within one point of each other.

Kalshi's Cleveland playoff midpoint was 50.5%. Using the app's quote rules, its seven individual seed prices summed to 63.5%. Four division-winning seeds summed to 17%, while the division contract priced at 12.5%. A consistent simulated league cannot match all those numbers at once. Some seed prices used the most recent trade because the book lacked a usable two-sided quote. The experiment treats all season targets with the same penalty. The 60,000-path evaluation had an effective sample of about 7,089 for the market-weighted baseline. Repeating with independent draws moved the baseline from 56.5% to 55.4%, and the Atlanta-loss branch from 38.3% to 36.2%. Treat these as scenario estimates. [Frozen season and quotes](../scripts/backtest/data/2026-week14-markets.json)

## Reproducing the comparison

Run the following from the repository root. The commands use bundled data and write weekly aggregates to the ignored `.backtest-results/season-weights/` directory.

```sh
npm run backtest:weights
npm run backtest:weights:report
NFL_WEIGHT_SEED=73091 npm run backtest:weights
NFL_WEIGHT_SEED=73091 npm run backtest:weights:report
NFL_WEIGHT_RUNS=60000 npm run backtest:weights -- --snapshot
```

The archive identifies teams, game dates, observed results and the timestamp of each historical quote. The frozen 2026 quote rows contain ticker, yes bid, yes ask and last trade, in dollars. More than two picks and very unlikely combinations need a separate sampling test before this method could support arbitrary interactive scenarios. [Archive preparation](../scripts/backtest/prepare.py) and [experiment runner](../scripts/backtest/compareWeights.mjs)
