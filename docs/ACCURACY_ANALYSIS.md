# 2026 simulator audit

## Week 14 verification, December 8 and 9, 2026

| Check | Result |
| --- | --- |
| Current schedule | 32 teams, 272 games, 193 final and 79 remaining entering Week 14 |
| Standings reconstructed from finals | All 32 overall, division and conference records matched [NFL.com](https://www.nfl.com/standings/league/2026/REG) |
| Market coverage at verification | 31 remaining games and 29 team playoff markets had usable prices |
| Playoff allocation | 10,000 iterations produced 70,000 berths, 40,000 division titles and 10,000 byes in each conference |
| Completed-season replay | The 2025 finals reproduced all 14 playoff teams, all eight division winners and both byes in the [final standings](https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=2025&type=2) |

The production build, lint and offline regression suite passed. Browser checks exercised picks, reset, automatic runs, search, both tree generators, Elo fallback with no markets, and the error state for an unavailable schedule. The Week 14 batch evaluated all 32 teams at 10,000 simulations per tree node and generated 24 pairs of share cards. Eight teams fell outside the inclusion range.

## Corrections

- ESPN rejected the previous date-range request. The loader now validates weekly regular-season scoreboards and derives all records from their final scores. Incomplete schedules stop the run.
- The old parser missed fixed-point Kalshi prices and could mix playoff markets from different seasons. Dates, team aliases and January contract years now match the selected schedule.
- Multi-team division ties now use head-to-head percentage. The four-game common-opponent minimum applies only to wild cards. Wild-card selection preserves the original division order.
- Games without markets now use ratings derived from completed scores. Neutral-site games use a zero venue adjustment. The schedule display and the simulation share the same starting ratings.
- Scenario trees preserve locked picks. The graphics generator returns a browser page to its pool once per team and tests the requested simulation count when deciding which graphics to include.

## Five-season replay

Replaying 1,359 completed regular-season games reproduced the published playoff field, division champions, wild cards and first-round byes in all five seasons from 2021 through 2025. This includes the 2022 season when Buffalo and Cincinnati played 16 games. All 160 team-season touchdown totals for and against matched ESPN’s all-unit statistics. In the live 2026 snapshot, the individual scoring summaries for all 193 finals contained 976 touchdowns and matched all 32 team touchdown differentials.

## Historical forecasts

The backtest makes one forecast per team one minute before each week’s first kickoff. Ratings restart at 1500 each season. Only completed earlier games enter team records, scoring totals and ratings. The archived schedule supplies eventual kickoff dates and neutral-site flags. The backtest has no archive of earlier flex announcements. The canceled 2022 Buffalo at Cincinnati game remains on the forecast schedule until its cancellation became public before Week 18.

Each of the 90 weekly snapshots runs 3,000 simulated seasons per model. The 50% baseline knows the same standings, venues and remaining schedule. All models share the same tie probability and seeding rules. Team outcomes are scored against final standings. The game metric scores each week’s pregame home-win probability conditional on a decisive result. Four tied games are excluded from that binary metric. Each weekly forecast is a reconstruction made with today’s code.

Across 2,880 team forecasts, the Elo fallback scored **0.1378** on playoff qualification compared with **0.1416** for the baseline. Elo beat the baseline on this measure in three of five seasons. Across 1,355 decisive games, the corresponding game scores were **0.2313** and **0.2500**. Lower Brier scores are better.

The archived market comparison covers one season. In 2025, direct game prices improved the game score from **0.2265** with Elo alone to **0.2139**. For playoff qualification, Elo scored **0.1379**, the direct-game-price model **0.1417**, the additional playoff-market fit **0.1631**, and the 50% baseline **0.1343**. The original baseline used direct game prices and score-based ratings. The app now fits game and playoff quotes together before picks, and measures agreement separately. [Market agreement replay](MARKET_WEIGHTING.md) Weekly forecasts for a given team share a season outcome.

Run `npm run backtest` for an offline replay. It writes per-team and per-game forecasts, paired pick scenarios, weekly market coverage and a report under `.backtest-results/`. The published run uses fixed random streams and a separate calibration stream. Override `NFL_BACKTEST_RUNS` for a different simulation count. [Full results by season, outcome and probability band](BACKTEST_RESULTS.md)

## Market fitting and picked games

The expanded replay includes 514 weekly division contract observations across all 32 clubs in 2025. We tested two adjustments before applying any picks. The first fits starting Elo ratings to division-title prices. The second retains one quarter of the Elo adjustment to test a gentler fit. All models use the same direct game prices where available. Across 576 team-week forecasts, the game-price model scored **0.1544** on division winners, the full fit scored **0.1869**, and the quarter fit scored **0.1607**. The corresponding playoff scores were **0.1417**, **0.1606**, and **0.1449**. Lower is better. The public model continues to use direct game prices and score-based Elo.

The scenario check starts with each week's pregame forecast, then fixes only the first scheduled game's observed winner or tie. It evaluates the two teams involved. Across 90 weeks in five seasons (180 team forecasts), Elo's playoff score moved from **0.1253** before the pick to **0.1088** after revealing the result. For the 18 market-covered weeks in 2025, the public model moved from **0.1038** to **0.0827**. The quarter fit scored **0.0822** on that small conditional playoff sample while scoring worse on conditional division and bye forecasts. These comparisons measure the value of knowing one real outcome. They cannot verify an alternate season that never happened. Exact-seed contract coverage begins in 2026 for the two Kalshi series checked. [Market sources](DATA_SOURCES.md) · [Full replay](BACKTEST_RESULTS.md)

## Interpreting the odds

A 50% estimate from 10,000 equally weighted independent seasons has a Monte Carlo standard error of about 0.5 percentage points. Weighting to season markets reduces the effective sample size. Increasing the count reduces this sampling variability. Model error, injuries and changes after the snapshot are separate sources of uncertainty. A team appearing in zero or every simulated field is a sample result, and can occur before official elimination or clinching.
