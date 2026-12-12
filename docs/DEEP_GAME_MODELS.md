# Can a deeper model price an NFL game?

The first study tested XGBoost trees with at most two or three splits along a path. That compared lightweight baselines and left the question of deeper trees open. This study trains 220-tree XGBoost ensembles at depths 2, 4, 6 and 8. It varies the football inputs separately from depth and tests another way of learning the odds: predicting the probabilities implied by past sportsbook moneylines.

The six-level sportsbook-trained model is a runnable challenger. It improved on score-based Elo for next-slate game winners in both 2025 and 2026 through Week 13. Its results against our earlier shallow regression/XGBoost blend were mixed. The dated public nfelo forecasts and the actual sportsbook prices both beat the challenger on the same set of games in each evaluation period. For the simulator's central use case, the incumbent gave more accurate 2025 playoff forecasts after a pick.

On the 271 decisive games in 2025, the deep model averaged about six percentage points from the posted no-vig sportsbook price. The published nfelo forecast averaged about two points from it. Agreement with a price and accuracy against what happened are measured separately below. The paired, target-week bootstrap interval for the deep model’s next-slate Brier difference from the shallow blend includes zero in both 2025 and 2026.

## What a sportsbook price contains

Pinnacle describes adjusting NFL odds for the value of the replacement quarterback and for multiple injuries to the same unit. It also describes changing prices in response to informed bettors. A published moneyline reflects both a football forecast and the information available to traders at that time. The book's internal weights and an exact breakdown of how much each input moved a particular price are unavailable here. [Pinnacle on NFL injuries](https://www.pinnacle.com/betting-resources/en/Football/nfl-injuries-how-should-bettors-react-to-lineup-changes/PDL2T447KGXPKWT5) and [Pinnacle on line movement](https://www.pinnacle.com/betting-resources/en/educational/the-basics-of-reverse-line-movement/qah26xggqqs7m3gd)

For each archived game with both American moneylines, we divide the implied probability on each side by the sum of the two probabilities. That removes the book's overround proportionally. The source reports the two prices without a bookmaker identifier or a per-quote timestamp. The timestamp used in the comparison establishes when those numbers were observable in the published schedule. [nflverse schedule dictionary](https://nflreadr.nflverse.com/articles/dictionary_schedules.html)

## Inputs and forecast date

The original 31 inputs include score-derived ratings, strength inferred from **previous games'** prices, form, estimated rest and quarterback continuity. The new models have 84 inputs. The 53 additions describe the following.

- Each team's expected offense against the opposing defense is estimated separately over shorter and longer windows. The eight measures cover pass and rush expected points added, early-down success, third-down conversions, red-zone touchdowns per snap, average depth of target, early-down pass rate and field-goal rate. Completed-game observations are shrunk toward fixed baselines and adjusted for the opponent's entering offensive or defensive profile.
- Each team's last observed starting quarterback has a rolling adjusted dropback-yardage estimate and workload. That history follows the player across teams. A new season starts with the identity of the expected starter unknown.
- Each team's last completed game contributes counts of questionable, doubtful or out players, including quarterback and offensive-line absences. A missing-report indicator distinguishes missing records from zero reported designations.
- Venue and schedule context include the clubs' local kickoff times, time-zone difference for non-neutral games, previous road streaks and entering bye-week rest.

Only data from games completed before the weekly cutoff can update these histories. The injury features describe the last game. A new same-day injury, a newly announced starter or a weather forecast can move the price before these features change. The historical matchup replay also uses the schedule as ultimately recorded and revised play-by-play statistics. [nflverse play-by-play](https://github.com/nflverse/nflverse-data/releases/tag/pbp), [injury archives](https://github.com/nflverse/nflverse-data/releases/tag/injuries) and [expected-points model](https://nflfastr.com/reference/calculate_expected_points.html)

## How we tested depth and training targets

All binary depth comparisons use the same 220 rounds, 0.035 learning rate, row and feature sampling, minimum child weight and regularization. Trees can select from every available input at each eligible split. The depth limit controls how many splits can interact along one path. All four limits were actually reached in the 2025 model fits.

The alternatives learn from game winners, score margins, final archived sportsbook probabilities, or an equal blend of a sportsbook probability and the actual outcome. For example, a club priced at 60% that goes on to lose supplies a target of 0.60 to the sportsbook-trained regressor and 0 to the winner classifier. A game's own final moneyline serves only as a training label in a later season. The unpriced-game model receives none of that game's market lines at prediction time.

Training begins with 2009, after 2008 initializes team histories. Each evaluated season fits on earlier seasons only. Calibration rescales log odds using predictions made out of sample in earlier seasons, beginning with 2018. The selection criterion equally weights next-slate and later-slate Brier scores across 2021 through 2024. The six-level model trained on historical prices won among the deep challengers considered in that selection. The additional depths for the sportsbook target are sensitivity checks. Differences between depths on that target were small. We kept the selected model fixed for the scenario test. The 2025 and partial 2026 seasons had been examined in previous project studies and are retrospective evaluations. Repeated weekly forecasts share eventual outcomes.

In the generated tables, `original` and `rich` identify 31 and 84 inputs. A trailing number is the depth. `book` uses the archived sportsbook probability as the target, `mixed` combines that target with the winner, and `margin` predicts score difference. The plain depth variants predict the winner. `blend` is the earlier shallow model.

### Current-week game winners

Brier scores for decisive games. Lower is better.

| Model | 2021 to 2024 selection | 2025 | 2026 through Week 13 |
| --- | --- | --- | --- |
| original-2 | 0.2223 | 0.2214 | 0.2164 |
| original-4 | 0.2228 | 0.2206 | 0.2156 |
| original-6 | 0.2237 | 0.2221 | 0.2166 |
| original-8 | 0.2247 | 0.2219 | 0.2177 |
| rich-2 | 0.2225 | 0.2209 | 0.2159 |
| rich-4 | 0.2229 | 0.2217 | 0.2196 |
| rich-6 | 0.2243 | 0.2243 | 0.2202 |
| rich-8 | 0.2237 | 0.2235 | 0.2243 |
| rich-linear | 0.2233 | 0.2249 | 0.2156 |
| rich-margin-6 | 0.2246 | 0.2263 | 0.2166 |
| rich-book-2 | 0.2219 | 0.2207 | 0.2179 |
| rich-book-4 | 0.2219 | 0.2206 | 0.2174 |
| rich-book-6 | 0.2221 | 0.2210 | 0.2173 |
| rich-book-8 | 0.2219 | 0.2207 | 0.2163 |
| rich-mixed-6 | 0.2223 | 0.2199 | 0.2181 |
| original-book-6 | 0.2231 | 0.2209 | 0.2157 |
| blend | 0.2224 | 0.2222 | 0.2145 |
| elo | 0.2325 | 0.2265 | 0.2274 |

### Next slate versus later weeks

Each cell gives the selected deep model / earlier shallow blend.

| Period | Next-slate games | Next-slate Brier | Later game forecasts | Later Brier |
| --- | --- | --- | --- | --- |
| selection | 1084 | 0.2221 / 0.2224 | 9197 | 0.2262 / 0.2266 |
| 2025 | 271 | 0.2210 / 0.2222 | 2313 | 0.2448 / 0.2453 |
| 2026 | 192 | 0.2173 / 0.2145 | 1124 | 0.2159 / 0.2130 |

### Dated public forecasts and sportsbook prices

All three sources are scored on the same decisive games at the weekly cutoff.

| Period | Games | Deep model | Published nfelo | No-vig sportsbook | 75% book / 25% deep |
| --- | --- | --- | --- | --- | --- |
| Selection | 208 | 0.1975 | 0.1889 | 0.1876 | 0.1889 |
| 2025 | 271 | 0.2210 | 0.2159 | 0.2133 | 0.2140 |
| 2026 | 192 | 0.2173 | 0.2114 | 0.2135 | 0.2135 |

### Agreement with the posted price

Mean absolute gap from the no-vig sportsbook probability, in percentage points, on the same next-slate games. This measures reproduction of prices independently of who won.

| Period | Games | Score-based Elo | Shallow blend | Deep model | Published nfelo |
| --- | --- | --- | --- | --- | --- |
| Selection | 208 | 8.2 | 6.4 | 6.0 | 2.6 |
| 2025 | 271 | 9.3 | 6.2 | 5.9 | 2.3 |
| 2026 | 192 | 10.1 | 5.6 | 5.5 | 2.9 |

### Season simulations

Each cell gives a Brier score against the eventual outcome. Same-week pick branches score both participants.

| Period | Fallback method | Playoffs | One pick | Two picks | Division | No. 1 seed | Games without Kalshi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Selection | Current | 0.1376 | 0.1252 | 0.1246 | 0.1213 | 0.0381 | 0.2344 |
| Selection | Full schedule | 0.1346 | 0.1245 | 0.1240 | 0.1050 | 0.0360 | 0.2257 |
| Selection | Adjusted ratings | 0.1333 | 0.1225 | 0.1221 | 0.1102 | 0.0364 | 0.2274 |
| Selection | nfelo weekly | 0.1373 | 0.1252 | 0.1246 | 0.1205 | 0.0380 | 0.2339 |
| Selection | nfelo team strengths | 0.1391 | 0.1271 | 0.1266 | 0.1176 | 0.0371 | 0.2334 |
| Selection | Books then Elo | 0.1332 | 0.1231 | 0.1229 | 0.1136 | 0.0370 | 0.2295 |
| Selection | Books then deep | 0.1339 | 0.1244 | 0.1240 | 0.1035 | 0.0359 | 0.2241 |
| 2025 | Current | 0.1418 | 0.1252 | 0.1256 | 0.1542 | 0.0507 | 0.2415 |
| 2025 | Full schedule | 0.1710 | 0.1582 | 0.1578 | 0.1902 | 0.0530 | 0.2464 |
| 2025 | Adjusted ratings | 0.1565 | 0.1416 | 0.1412 | 0.1772 | 0.0528 | 0.2436 |
| 2025 | nfelo weekly | 0.1418 | 0.1252 | 0.1256 | 0.1542 | 0.0506 | 0.2415 |
| 2025 | nfelo team strengths | 0.1643 | 0.1496 | 0.1494 | 0.1862 | 0.0532 | 0.2466 |
| 2025 | Books then Elo | 0.1430 | 0.1272 | 0.1276 | 0.1592 | 0.0513 | 0.2413 |
| 2025 | Books then deep | 0.1691 | 0.1565 | 0.1560 | 0.1910 | 0.0534 | 0.2459 |

2025 overlapping Kalshi and sportsbook observations (449 scored game forecasts), 0.2169 and 0.2131 respectively.

2025 sportsbook observations without Kalshi (299 scored game forecasts), 0.2433 and 0.2414 respectively.

## Price and simulation comparisons

Weekly cutoffs are one minute before the first scheduled kickoff. The sportsbook archive uses the last nflverse schedule repository revision at or before that instant and requires an unplayed matching game with two valid prices. Each record retains its commit hash. For nfelo, we use the most recent published tracker revision in the prior seven days. It must match a majority of that week's slate and the exact home and away teams. These checks recovered 208 game forecasts in 2024 and every decisive next-slate game in 2025 and 2026 through Week 13. The public model incorporates market information, quarterback adjustments and other inputs. Its archived predictions are an available source of odds, with some of the same information as the sportsbook benchmark. [nfelo methodology](https://www.nfeloapp.com/about/), [published projections](https://github.com/greerreNFL/nfelo/tree/main/output_data) and [dated sportsbook inputs](../scripts/backtest/data/sportsbook-asof.json)

Every season method gives directly matched Kalshi game prices first priority when archived. Current falls back to path-dependent Elo. Full schedule uses the selected deep model on every unpriced game. Adjusted ratings uses it to adjust starting team ratings and retains within-season Elo updates. The nfelo weekly method uses its dated game projections for a matching unpriced game, then Elo. The nfelo team strengths variant also initializes Elo from that week's published base team ratings when a full, valid league snapshot exists. Bye teams can retain their immediately preceding week's rating. Using those ratings to extrapolate the schedule is our experiment. The published nfelo game forecasts cover the upcoming slate. Books then Elo and Books then deep use the available two-sided sportsbook line as the first fallback.

The season replay runs 6,000 paired simulated seasons per method and weekly cutoff, through the site's actual standings and tiebreaker code. One-pick and two-pick cases reveal actual outcomes within the same slate and score the two participants from the first game. These can be verified only on the branches that occurred. The 2025 Kalshi archive is available across all 18 weeks. Earlier years exercise fallback behavior. The 2026 season has no final playoff labels yet.

## Reproduce or inspect the model

Run `npm run backtest:deep` with Node dependencies and `uv` installed. It uses the bundled snapshots, tests forecast timing, retrains the models, replays the seasons and writes results to `.backtest-results/deep/`. The exported `selected-model.ubj` is the fitted XGBoost estimator. The companion `selected-model.json` contains its input order, training years, objective and probability calibration slope. The runner reloads the exported model and checks its predictions against the in-memory estimator. The public nfelo comparison reads forecast data and uses our own evaluation code. [Experiment](../scripts/backtest/deep/experiment.py) and [Week 14 prospective forecasts](../scripts/backtest/data/2026-week14-deep.csv)
