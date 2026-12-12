# Data sources

## ESPN schedule and records

The loader requests weeks 1 through 18 of the selected regular season. The season is named for its starting year. In January and February the loader uses the previous calendar year, using the date in US Eastern time.

```text
GET https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=2026&seasontype=2&week=14
```

Each final contributes once to the overall, division and conference standings and to head-to-head history. The loader checks for 32 teams and 17 scheduled games per team, rejects duplicate games and incomplete final scores, and excludes preseason, postseason and canceled games from projections. Browsers request one validated snapshot from the same-origin `/api/season` endpoint. Reload the page to get an updated snapshot.

## Kalshi markets

The loader pages through open markets from two series. Game markets match the Eastern date and both teams. For the 2026 regular season the playoff event is `KXNFLPLAYOFF-27`, named for the following January.

| Series | Price used |
| --- | --- |
| `KXNFLGAME` | Latest positive trade, then a two-sided quoted midpoint |
| `KXNFLPLAYOFF` | Two-sided quoted midpoint, then a positive trade |

Prices come from the fixed-point dollar strings. Historical responses can use integer cents. Empty books supply no price. If either series is unavailable, the other remains usable and the simulator uses Elo where needed. [Kalshi price format](https://docs.kalshi.com/getting_started/fixed_point_migration)

## Division and seed markets

On December 9, 2026, Kalshi listed winners for all eight divisions, with 29 open team contracts carrying a usable price. The 2025 division events use a season-start suffix (for example, `KXNFLAFCEAST-25`), and the 2026 events use the following January (`KXNFLAFCEAST-27`). The backtest uses archived prices at each pregame cutoff. [Division markets](https://kalshi.com/hubs/nfl?scope=Division+Winner&tab=Divisions)

Kalshi also listed the regular-season No. 1 seed for both conferences (`KXNFL1SEED`, 19 usable prices) and exact seeds 2 through 7 (`KXNFLSEED`, 141 usable team/seed prices). Another series offers seed thresholds (`KXNFLSEEDOU`, 25 usable prices). Coverage is partial and changes as contracts close. The event catalogs for the two exact-seed series start with the unfinished 2026 season. We have no completed-season replay for fitting those prices. [AFC No. 1 seed](https://kalshi.com/markets/kxnfl1seed/will-team-win-conference-in-regular-season/kxnfl1seed-afc26) · [AFC No. 2 seed](https://kalshi.com/markets/kxnflseed/nfl-playoff-seed/kxnflseed-27afc2)

## Final scoring data

Season team statistics supply touchdowns scored and allowed across all scoring units. The loader checks the requested regular season, games played and points in both directions against the same scoreboard snapshot. ESPN repeats the all-unit touchdown count in the passing category. Its similarly named scoring-category figure can omit touchdowns. Missing or inconsistent aggregates trigger a replay of individual game scoring summaries. The loader caches only reconciled totals. [ESPN team statistics](https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/2/statistics?season=2024&seasontype=2)

## Backtest inputs

- nflverse schedule and play-by-play records supply kickoffs, neutral sites, points and touchdown counts. Training uses 2016 through 2020 and evaluation uses 2021 through 2025. Each archived game row contains week, UTC kickoff, home club, away club, home and away points, home and away touchdowns, and the neutral-site flag. [nflverse schedules](https://github.com/nflverse/nfldata/blob/master/data/games.csv) and [play-by-play releases](https://github.com/nflverse/nflverse-data/releases/tag/pbp)
- ESPN’s season-end conference standings supply independent labels for playoff qualification, division titles, wild cards and byes. The game and touchdown files do not contain these labels. [ESPN standings](https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=2025&type=2)
- Kalshi supplies historical hourly candles for 2025. Each archived observation contains forecast week, contract, candle end in Unix seconds, bid, ask and last trade in dollars. For each open contract the collector retains the most recent fully elapsed candle available at the weekly cutoff. Empty price fields stay empty. Settlement values are excluded. [Kalshi historical candles](https://docs.kalshi.com/api-reference/historical/get-historical-market-candlesticks)
- The repository contains compact derived facts. To regenerate them, run `python3 scripts/backtest/prepare.py` with Python 3.9 or later and network access. Downloads are cached in `.backtest-cache`. Set `NFL_ARCHIVE_CACHE` to use another directory. The original datasets and marks belong to their respective owners. [nflverse terms of use](https://nflverse.nflverse.com/#terms-of-use)
