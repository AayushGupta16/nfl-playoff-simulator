# NFL game forecasts and the playoff simulator

Keep direct game quotes first. For an unpriced game in the coming week, the strongest candidate was an equal blend of a regularized logistic regression and a small XGBoost model. Adding a modest amount of ESPN's matchup forecast helped slightly where we could verify its pregame publication. For a team's remaining schedule, the existing path-dependent Elo model still has the stronger result on the completed season with archived game prices.

## What a visitor would notice

In the December 9, 2026 snapshot, all 15 games that week already had direct prices. Among the 79 remaining games, 48 lacked a direct price. Replacing the near-term fallback would change few estimates in this snapshot. Replacing the long-range fallback could substantially change playoff scenarios.

For Cleveland at home against Indianapolis in Week 17, the current simulation gave Cleveland a 74.8% chance to win a decisive game. The learned model gave it 66.9% and ESPN gave it 44.9%. This game had no direct price. Those estimates, and every other remaining game's forecasts, were saved before kickoff so they can be scored against future results. ESPN's feed was captured at 2:00 a.m. Pacific on December 9. The underlying season and market snapshot was taken at 1:42 a.m. [Frozen forecasts](../scripts/backtest/data/2026-week14-forecasts.csv) and [frozen ESPN inputs](../scripts/backtest/data/2026-week14-fpi.json)

## How the models were evaluated

The input archive covers 4,880 completed regular-season games from 2008 through Week 13 of 2026. The first season initializes each team's history. At one minute before the first kickoff of each week, every model gets the completed scores, play statistics, past starters and past betting lines available from games that had already ended. Forecasts use the archived schedule, including its eventual kickoff dates. Historical corrections to the source statistics and schedule revisions are possible. The archive contains final starting quarterbacks and closing prices for each game, but a game's own values enter the feature calculation only after that game has finished. No injury status, current starting lineup or current game closing price enters the learned model. [nflverse schedule dictionary](https://nflreadr.nflverse.com/articles/dictionary_schedules.html) and [play-by-play source](https://github.com/nflverse/nflverse-data/releases/tag/pbp)

Each evaluation season trains on previous seasons only. The four 2021 through 2024 walk-forward seasons select the model with the lowest average of two Brier scores, one for the current slate and one for future weeks. Training balances these two horizons and gives each decisive game equal total weight across its repeated forecasts. The selected method and ESPN blend fraction were fixed using those four seasons. The 2025 and partial 2026 scores then evaluate the choices. The project had previously analyzed 2025 with other models. For 2026, the annual training window includes completed 2025 games. Ties remain possible in the season simulator and are excluded when grading decisive game winners.

The full models take 31 inputs. These include home field, neutral sites, rest, division matchups, weeks until kickoff, score-based ratings with and without offseason carryover, and an opponent-adjusted strength estimate from earlier games' two-sided betting lines after removing the bookmaker margin. Recent and longer-term histories track scoring margin, wins, points scored and allowed, net passing and rushing efficiency, first downs, turnovers, sacks and explosive plays. Quarterback continuity counts only previously observed starts. XGBoost uses 100 shallow trees. We compared depths two and three. The selected blend averages the depth-two and logistic probabilities.

The next-slate game comparison has 1,084 decisive games in selection, 271 in 2025 and 192 in 2026. Later-slate forecasts reuse eventual outcomes, with 9,197, 2,313 and 1,124 forecasts respectively. The bootstrap in the score output resamples whole target weeks. For next-slate Brier score, the learned model's difference from Elo had a 95% interval of −0.019 to +0.009 in 2025 and −0.028 to +0.002 in 2026. Both point estimates favor the blend, with meaningful uncertainty about the size of the advantage.

### Decisive game winners

Each cell gives next-slate / later-slate Brier scores. Lower is better.

| Method | 2021 to 2024 selection | 2025 | 2026 through Week 13 |
| --- | --- | --- | --- |
| Current Elo at cutoff | 0.2325 / 0.2346 | 0.2265 / 0.2411 | 0.2274 / 0.2285 |
| Elo with prior-season carryover | 0.2259 / 0.2286 | 0.2237 / 0.2452 | 0.2155 / 0.2110 |
| Strength from prior game prices | 0.2226 / 0.2285 | 0.2276 / 0.2464 | 0.2162 / 0.2186 |
| Score and schedule regression | 0.2261 / 0.2291 | 0.2256 / 0.2479 | 0.2157 / 0.2138 |
| Full regression | 0.2230 / 0.2273 | 0.2243 / 0.2460 | 0.2120 / 0.2122 |
| Depth-2 XGBoost | 0.2228 / 0.2267 | 0.2212 / 0.2453 | 0.2182 / 0.2146 |
| Depth-3 XGBoost | 0.2228 / 0.2266 | 0.2214 / 0.2451 | 0.2172 / 0.2145 |
| Equal regression and depth-2 XGBoost | 0.2224 / 0.2266 | 0.2222 / 0.2453 | 0.2145 / 0.2130 |

### ESPN on matched games

The held-out comparisons use the 25% ESPN weight selected in 2021 to 2024. Columns show Brier score and log loss.

| Period | Games | Learned only | With ESPN | ESPN only |
| --- | --- | --- | --- | --- |
| validation | 328 | 0.2283 / 0.6470 | 0.2276 / 0.6454 | 0.2305 / 0.6520 |
| 2025 | 80 | 0.2237 / 0.6335 | 0.2231 / 0.6327 | 0.2286 / 0.6465 |
| 2026 | 163 | 0.2114 / 0.6094 | 0.2109 / 0.6087 | 0.2155 / 0.6215 |

### Season simulation

Columns give Brier scores. Each pick uses the observed winner.

| Seasons | Method | Unpriced game | Playoffs | After 1 pick | After 2 picks | Division | No. 1 seed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2021 to 2024 | Current | 0.2344 | 0.1376 | 0.1252 | 0.1246 | 0.1213 | 0.0381 |
| 2021 to 2024 | Full schedule | 0.2262 | 0.1369 | 0.1267 | 0.1264 | 0.1036 | 0.0367 |
| 2021 to 2024 | Next slate | 0.2329 | 0.1363 | 0.1252 | 0.1248 | 0.1182 | 0.0378 |
| 2021 to 2024 | Adjusted ratings | 0.2273 | 0.1341 | 0.1232 | 0.1227 | 0.1091 | 0.0365 |
| 2021 to 2024 | Quote-adjusted ratings | 0.2344 | 0.1376 | 0.1252 | 0.1246 | 0.1213 | 0.0381 |
| 2025 | Current | 0.2415 | 0.1418 | 0.1252 | 0.1256 | 0.1542 | 0.0507 |
| 2025 | Full schedule | 0.2469 | 0.1710 | 0.1583 | 0.1580 | 0.1877 | 0.0525 |
| 2025 | Next slate | 0.2414 | 0.1418 | 0.1252 | 0.1256 | 0.1541 | 0.0505 |
| 2025 | Adjusted ratings | 0.2432 | 0.1561 | 0.1412 | 0.1410 | 0.1757 | 0.0527 |
| 2025 | Quote-adjusted ratings | 0.2430 | 0.1508 | 0.1349 | 0.1348 | 0.1709 | 0.0531 |

### Two successive games for one club

Playoff Brier score after locking both results. This tests one team per eligible weekly cutoff.

| Period | Cases | Current | Full schedule | Next slate | Adjusted ratings | Quote-adjusted ratings |
| --- | --- | --- | --- | --- | --- | --- |
| 2021 to 2024 | 68 | 0.1166 | 0.1052 | 0.1159 | 0.1075 | 0.1166 |
| 2025 | 17 | 0.0686 | 0.0891 | 0.0686 | 0.0656 | 0.0612 |

### Games with all three sources

Only 2025 has archived direct game quotes and verified ESPN previews in this comparison.

| Decisive games | Direct quote | ESPN | Learned | Learned plus ESPN | All three |
| --- | --- | --- | --- | --- | --- |
| 80 | 0.2120 | 0.2286 | 0.2237 | 0.2231 | 0.2133 |

## When ESPN or a market has a price

We recovered FPI probabilities from ESPN's weekly matchup previews and kept only records whose publication and last modification both predated the individual game's kickoff. ESPN's direct historical predictor endpoint can return a post-season modification time, so it cannot establish what visitors would have seen months earlier. The dated article sample contains 572 forecasts, of which 571 had decisive outcomes. Coverage varies by season, with most selection-period examples coming from 2023. ESPN percentages from articles are rounded and use the quoted favorite percentage or its complement. For the prospective ledger, we normalize ESPN's two team projections over decisive outcomes. [Example weekly preview](https://www.espn.com/nfl/story/_/id/46684415) and [archived percentages and publication times](../scripts/backtest/data/espn-pregame-fpi.json)

The selected next-slate blend uses 75% learned probability and 25% ESPN. On the 80 eligible games in 2025 its Brier gain over the learned model alone was 0.0006. On 163 games in 2026 it was also about 0.0006. These previews became available after the first weekly kickoff and before the individual game's kickoff. They supply a later information set and are evaluated separately from the weekly playoff replay. We have no comparable historical long-range FPI archive. The frozen December 9 ledger contains direct ESPN projections for all 79 remaining games.

For the 269 decisive 2025 current-week games with an archived Kalshi quote, the quote alone scored 0.2138, a 75% quote and 25% learned blend scored 0.2147, and the learned model alone scored 0.2228. On the 80 games that also had a verified ESPN preview, the market alone scored 0.2120, ESPN alone scored 0.2286 and the three-source combination scored 0.2133. The three-source combination gives 75% to the market and 25% to the learned-plus-ESPN fallback. Only two decisive current-week games lacked a direct quote, so that subset cannot establish the performance of a deployed near-term fallback.

## How the season forecasts use picks

Each model runs 6,000 seasons at each of 90 weekly cutoffs with the same random draws and standings rules. The current model takes direct quotes where available and otherwise updates team Elo along each simulated season. Full schedule uses fixed learned probabilities for every unpriced game. Next slate uses fixed learned probabilities for unpriced games in the forecast week and lets Elo handle later weeks. Fixed game probabilities still allow a pick to change the records and tiebreakers.

The two rating-adjustment variants were added after inspecting the first season replay, so their 2025 measurements are exploratory. Both preserve Elo updates within each simulated season. Adjusted ratings fits starting team strengths to matchup probabilities, giving each current rating a weight of one, a quoted matchup a weight of one and a learned matchup a weight of 0.12. Quote-adjusted ratings uses only quoted matchups to adjust the starting ratings. In both cases a directly priced game still uses its quote. The 2021 through 2024 replays have no contemporaneous game quotes in this archive.

Each one-pick case reveals the actual winner of a current-week game, then scores both participants against their eventual playoff outcomes. A two-pick case also reveals the winner of the next game in the same slate, wrapping around at its end. The forecast counts complete simulations consistent with the picks. On the 542 one-pick team forecasts in 2025, the current model improved from 0.1408 before the pick to 0.1252 afterward. The full-schedule learned model improved from 0.1710 to 0.1583. A separate test selects the first scheduled game's home club and locks its actual results in that game and its next game, including ties, with 3,000 paired simulations of the remaining games per scenario using the app's pick mechanism. It contributes at most one club per week, so it is a smaller check on picks across weeks. Counterfactual branches have no observed final outcome. The 2026 season is still in progress, so its playoff and seed forecasts cannot yet be graded.

## Small adjustments to Elo

We kept the existing score-based Elo rating and its 48-point home advantage. The division experiment shrinks the team rating difference by 25% before kickoff. For a neutral-site game, a 100-point advantage becomes 75 points, taking the favorite from 64.0% to 60.6%. A separate experiment keeps the usual pregame formula and transfers 25% fewer rating points after a completed division game. The all-games shrinkage row is a control for general overconfidence.

Each column measures forecast accuracy against decisive game outcomes using Brier score. Lower is better. The last column contains 1,835 weekly forecasts of 223 distinct games, each missing both a Kalshi and an archived sportsbook price on its forecast date. The baseline uses Elo as of the weekly cutoff. It differs slightly from the season replay, which updates Elo along simulated paths.

| Adjustment | 2021 to 2024 next slate | 2025 next slate | 2026 next slate through Week 13 | 2025 without either price |
| --- | ---: | ---: | ---: | ---: |
| Elo + home | 0.2325 | 0.2265 | 0.2274 | 0.2419 |
| Division gap x 0.75 | 0.2324 | 0.2266 | 0.2269 | 0.2416 |
| All gaps x 0.75 | 0.2337 | 0.2288 | 0.2306 | 0.2422 |
| Division result update x 0.75 | 0.2330 | 0.2273 | 0.2272 | 0.2429 |
| Rest alone | 0.2324 | 0.2266 | 0.2255 | 0.2425 |
| Travel clock alone | 0.2325 | 0.2256 | 0.2273 | 0.2405 |
| Travel and rest | 0.2324 | 0.2257 | 0.2253 | 0.2412 |
| Passing and rushing matchups | 0.2296 | 0.2233 | 0.2201 | 0.2463 |
| Weather | 0.2325 | 0.2265 | 0.2273 | 0.2419 |
| Travel and matchups | 0.2297 | 0.2229 | 0.2182 | 0.2462 |
| Travel, matchups and weather | 0.2295 | 0.2231 | 0.2181 | 0.2462 |

For the 778 unpriced forecasts involving division rivals, reducing the pregame gap moved the score from 0.2436 to 0.2430. A 95% interval for the change ran from −0.0029 to +0.0021, resampling by the week the games took place. Those 778 forecasts cover 76 games. Across the full unpriced sample, the travel-clock adjustment had the lowest score, but its interval for the change also included zero. Passing and rushing matchups improved the next-slate results in all three periods and worsened the 2025 unpriced result. The simulator now uses the combined travel and rest adjustment on unpriced games. The improvement on the 2025 unpriced sample is small and uncertain.

For learned adjustments, a regularized logistic regression estimates a correction to the existing Elo log odds. Travel uses the time-zone difference and early kickoff relative to each team’s home clock. Rest uses the difference in scheduled days off. Matchups compare each offense’s passing and rushing expected points added with the opposing defense’s record against the same play types. Rest uses the schedule as ultimately recorded. All performance features come from completed games before the cutoff. Each annual fit uses earlier seasons only. Repeated forecasts are weighted within games in training and counted individually in evaluation.

We recovered 1,163 point-in-time outdoor forecasts from 2020 through Week 13 of 2026. Each comes from a station near a fixed open-air stadium and a model cycle that began at least 24 hours before the weekly cutoff. Wind and precipitation cover the 12-hour window containing kickoff. Temperature is the forecast for the end of that window. We tested whether wind changed the favorite’s advantage, and whether wind, cold or rain changed the value of a team’s passing advantage. Fixtures beyond the forecast range or without an eligible station get zero weather adjustment. None of the 1,835 unpriced 2025 forecasts had eligible weather. The 175 upcoming-slate outdoor forecasts in 2025 and 118 in 2026 with decisive outcomes showed little difference. [Iowa Environmental Mesonet archive](https://mesonet.agron.iastate.edu/mos/) and [NOAA forecast definitions](https://vlab.noaa.gov/web/mdl/mex-card)

Run `npm run backtest:elo-factors` to reproduce the paired scores and confidence intervals using the bundled data. [Experiment](../scripts/backtest/eloFactors/evaluate.py) and [weather inputs](../scripts/backtest/data/pregame-weather.csv)

## Reproduction

With the project's Node dependencies and `uv` installed, run `npm run backtest:models`. It runs the feature-timing checks, retrains the models, scores the splits, replays the seasons, and regenerates the prospective ledger and report under `.backtest-results/game-models/`. The benchmark reads the bundled inputs and uses an isolated Python environment. The JSON score output also includes log loss and the week-block bootstrap intervals. [Runner](../scripts/backtest/gameModels/run.py)
