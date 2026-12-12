# Simulation logic

The default run projects the rest of the regular season 10,000 times. Each run starts with the same completed games and ratings. It awards four divisions, three wild cards and one first-round bye per conference.

## Ratings and probabilities

Teams start the season at 1500 Elo. Final scores update the ratings in kickoff order with a K-factor of 20, a margin-of-victory multiplier and an adjustment for the expected result. A tie gives each team half a win. Equally rated teams with equal rest at a neutral site each have a 50% chance of winning a decisive game. Home-field advantage adds 48 Elo points at other venues.

For unpriced games, the public forecast adds a schedule adjustment to the home team’s Elo for that game. It uses the difference in scheduled rest days, the time difference between the clubs, and kickoff time on both teams’ home clocks. Days between games are rounded and capped at 15, and each team starts the season with seven days of rest. Neutral venues get only the rest adjustment. For an unconfirmed kickoff time we estimate rest using midday on the scheduled date and omit the early-kickoff effect. The coefficients for each season were fitted to prior seasons. The latest available fit carries forward. [Travel and rest backtest](GAME_MODEL_COMPARISON.md#small-adjustments-to-elo)

## Fitting the playoff market

Before any picks, the simulator compares the initial forecast to the available team playoff prices. For teams with unpriced games, up to three pilot runs of 1,200 seasons can move the starting Elo ratings toward those prices. A pass stops when the mean absolute gap across the eligible quoted teams falls below 3.5 percentage points. A rating update is 280 times the signed probability gap, capped at 75 Elo points per pass.

The full fit uses 10,000 seasons. It first balances the quoted playoff targets against seven berths per conference, allowing unquoted teams to absorb any feasible difference. Teams that qualify in every draw or in zero draws are fixed within this sample. For remaining discrepancies, the target adjustment minimizes total absolute change under those bounds and spreads it as evenly as feasible. A second step fits weights on whole seasons to those playoff targets and the direct prices for decisive games. Each season’s log weight is a sum of fitted terms for its qualifiers and game results. The fit uses up to 100 coordinate passes, with a ridge penalty of 0.0003 times half the sum of squared coefficients and a cap of 2.5 on each log multiplier. These limits reduce sensitivity to rare paths. The final fit can leave residual disagreement when the quotes, sampled paths or multiplier limits conflict. [Market agreement replay](MARKET_WEIGHTING.md)

All reported odds use the same weighted seasons. Division and seed odds follow from the simulated standings. Only game and playoff prices enter this fit.

## Remaining games and picks

A user pick fixes that game’s result. In the starting simulation each remaining unpicked game has a 0.3% chance of ending in a tie. For a decisive game, the simulator uses a matching game market price or the Elo probability below.

```text
P(home wins | decisive) = 1 / (1 + 10^(-(home Elo - away Elo + venue adjustment + schedule adjustment) / 400))
```

Each outcome updates both teams’ records and Elo. The starting simulation draws each market-priced game at its quoted decisive probability. Later Elo-priced games use the updated ratings. Each game receives its own schedule adjustment. The adjustment is used to price that matchup and leaves the score-derived rating update independent of travel and rest. The two-team odds display gives the split among decisive outcomes. Leverage trees preserve all existing picks and branch over the next four unpicked games for the selected team.

The simulator saves the initial 10,000-season forecast. After a pick it reuses the draw for each remaining matchup in each simulated season, with separate randomness for tiebreakers. The locked result changes standings, later Elo probabilities and seeding. The market weights stay fixed. When a pick forces an unpriced game, its likelihood at the point it was played also weights the season. This accounts for earlier results affecting the chance of the pick. Constant likelihood factors cancel in the conditional probabilities. The table shows changes of at least one percentage point for playoff berths, divisions, wild cards and first seeds. The display threshold is a readability choice. Reset restores the saved forecast.

## Seeding

Ties count as half a win when comparing records. Division ties use head-to-head winning percentage among the tied teams, then division record, common games, conference record, strength of victory and strength of schedule.

Wild-card ties first admit the highest-ranked remaining team from each division. They use a head-to-head result for two teams or a sweep for three or more, then conference record, common games (at least four per team), strength of victory and strength of schedule. Strength calculations pool opponent records, counting repeat matchups separately. After an elimination, the applicable procedure restarts. A division’s established order carries into subsequent wild-card berths.

When records and opponent strengths are tied, both procedures compare the sum of the points-scored and points-allowed ranks, first in the conference and then in the league. Smaller sums win. Clubs tied in either category share the same position and subsequent ranks skip those positions.

Division ties next use point differential against common opponents. Wild-card ties use point differential against conference opponents. Both then compare total point differential and total touchdown differential. The last step is a coin toss. [NFL tiebreaking procedures](https://www.nfl.com/standings/tie-breaking-procedures)

Finals use actual points and touchdown totals. If a projection reaches a scoring criterion, the simulator draws a historical score and both touchdown counts together for every unplayed game in that iteration. It preserves the winner, including any user pick, or draws from tied games when appropriate. All clubs and tie comparisons within that iteration use the same scores. Sampling uses 1,280 regular-season games from 2016 through 2020, with each game weighted equally. It conditions on the outcome only. Team strength, weather and betting spreads do not enter this score-margin model.
