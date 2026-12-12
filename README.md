# NFL Playoff Simulator

Browser-based Monte Carlo projections for the 2026 NFL regular season. The app selects the season automatically and keeps January and February with the previous fall.

## What it does

Simulates the rest of the NFL season 10,000 times to estimate each team's probability of

- Making the playoffs
- Winning their division  
- Getting the #1 seed

Uses Kalshi game prices when available. Unpriced games use Elo with home field, travel and rest.

## Run it

```bash
npm ci
npm run dev
```

Open http://localhost:5173. Use Node 22.12 or later on a supported LTS line.

## Generate leverage-tree graphics (local)

Generates win/loss leverage-tree cards for teams where **any node in the tree (any depth)** has playoff odds between **10% and 90%** and writes into `graphics/{season}/week-{week}/` by default. Each included team gets three files.

- `{team_name}/win.png`
- `{team_name}/loss.png`
- `{team_name}/title.txt`

Setup:

```bash
npx playwright install chromium
```

Run (50,000 sims per tree node, 4 parallel workers):

```bash
npm run generate:graphics -- --sims=50000 --concurrency=4
```

Options

- `--sims=N`, simulations per tree node (default: 50000)
- `--outDir=path`, explicit output directory for this batch. A repeat run archives superseded generated files in `.previous/`.
- `--concurrency=N`, parallel browser workers (default: 4)
- `--headless=false`, show browser windows for debugging

## How it works

1. Load the regular-season schedule from ESPN and derive standings from final scores.
2. Replay completed games to estimate current Elo ratings. Use available Kalshi game prices for individual matchups. For unpriced games, adjust for rest and the time on each team’s home clock at kickoff. Fit available playoff and game prices together by weighting complete simulated seasons.
3. Simulate the remaining games in kickoff order. Update records and ratings after each outcome, then award four division titles, three wild cards and one first-round bye per conference.

The simulator applies the NFL postseason tiebreakers through scoring ranks, net points, net touchdowns and the final coin toss. Projected games use historical scoring samples consistent with the selected winner. [Simulation logic](docs/SIMULATION_LOGIC.md)

## Click games to set outcomes

Search results for a team or search the schedule for either or both opponents. Picking a winner automatically reruns 10,000 simulated seasons. Changes of at least one percentage point appear beside each affected probability. Picks across games and weeks combine into one scenario. Reset picks restores the original forecast in one click, and Undo reset brings back the whole selection. Click a team's row to see its remaining games and open the win/loss tree. Use the table headings to sort by playoff, division, wild-card or first-seed odds.

## Accuracy

All 32 team records matched the NFL’s 2026 Week 14 standings. Final-score replays reproduced the playoff field, division winners and byes for all five seasons from 2021 through 2025. Run `npm run backtest` to reproduce 90 weekly forecasts, including a comparison using archived 2025 market prices. [Audit results and limitations](docs/ACCURACY_ANALYSIS.md)

The [season market experiment](docs/MARKET_WEIGHTING.md) compares the original Elo fallback with market-weighted seasons before and after game picks. Reproduce it with `npm run backtest:weights` and `npm run backtest:weights:report`. The travel and rest replay for large playoff-market gaps runs with `npm run backtest:market-gaps`. Run `npm run backtest:market-fit` to compare agreement with playoff prices before and after the current fit, including a fresh simulation sample. Use `node scripts/debug_simulation.cjs` for live team gaps and game-price coverage.

The [game-model comparison](docs/GAME_MODEL_COMPARISON.md) tests XGBoost, regression, ESPN and alternatives to Elo on scheduled games and playoff scenarios. Reproduce it with `npm run backtest:models`.

The [deeper XGBoost study](docs/DEEP_GAME_MODELS.md) compares 84-input models against dated sportsbook lines and public nfelo forecasts. Run `npm run backtest:deep` to train and export the challenger and replay picks.

Run the offline regression suite with `npm test`. With Playwright Chromium installed, `npm run test:ui` exercises the production interface against a frozen season. Run `npm run lint` for the lint check.

## Tech

- React + TypeScript + Vite
- Web Worker for non-blocking simulation
- Tailwind CSS

## License

MIT
