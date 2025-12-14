# Simulation Logic

We run 10,000 Monte Carlo simulations. Each one plays out the rest of the NFL season and records which teams make the playoffs, win their division, or grab a wild card spot.

## Game Outcomes

For each unplayed game, we need a win probability. We pull these from Kalshi prediction markets when available (typically games within the next 2 weeks). For games further out, we fall back to Elo-based probabilities.

### Elo Formula

```
P(Home wins) = 1 / (1 + 10^(-(HomeElo - AwayElo + 48) / 400))
```

The +48 represents home field advantage, which works out to roughly 57% for two equally-rated teams.

### Where Elo Ratings Come From

Every team starts at 1500 (league average). Before running the main simulation, we run a calibration step that adjusts these ratings until the simulated playoff probabilities match Kalshi's "Make Playoffs" market odds. This way we're backing out team strength from what the market actually believes, rather than trying to model it ourselves.

## The Simulation Loop

Each of the 10,000 iterations does the following:

1. Start with current standings
2. Lock in any games the user has picked
3. Simulate remaining games week by week:
   - Roll against the win probability to determine the outcome
   - Update team records (wins, losses, division/conference records)
   - Update Elo ratings based on the result
4. Once the regular season is done, apply NFL tiebreakers to determine playoff seeding
5. Record which teams made it

## Elo Updates During Simulation

We use a K-factor of 20 (same as FiveThirtyEight used for NFL). This means if a team goes on a winning streak in a simulated season, their Elo goes up and they become more likely to win subsequent games. It adds path-dependence to the simulation.

## Calibration

The calibration step runs before the main simulation:

- Start all teams at 1500 Elo
- Run a batch of 2,000 simulations
- Compare each team's simulated playoff probability to Kalshi's market odds
- Adjust Elo up or down proportional to the difference
- Repeat for up to 20 rounds, stopping early if the error (RMSE) drops below 2%

This typically converges in 5-10 rounds. The whole process takes 2-3 seconds.

## Tiebreakers

We implement the main NFL tiebreaker steps. For both division and wild card tiebreakers, we go through the criteria in order and fall back to a coin flip if nothing breaks the tie.

**Division tiebreakers:**
1. Head-to-head record (must be a sweep for 3+ teams)
2. Division record
3. Record in common games (need at least 4 common opponents)
4. Conference record
5. Strength of Victory
6. Strength of Schedule
7. Coin flip

**Wild card tiebreakers:**
1. Head-to-head (sweep required for 3+ teams)
2. Conference record
3. Common games (4+ opponents)
4. Strength of Victory
5. Strength of Schedule
6. Coin flip

We don't implement the NFL's point-based tiebreakers (net points, touchdowns, etc.) since we don't simulate actual scores. In practice, ties almost never get past SOV/SOS anyway.

When a team gets eliminated mid-tiebreaker, we restart from the top with the remaining teams, per NFL rules.
