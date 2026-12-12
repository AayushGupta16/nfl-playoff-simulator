# Historical forecast results

Each forecast uses 3,000 seeded simulations. Lower Brier scores are better.

The baseline assigns 50% to either side in each decisive remaining game. Elo uses the completed scores. Game-prices adds available game quotes to Elo. Playoff-fit and division-fit independently adjust the starting ratings toward playoff or division-title prices before picks. Division-quarter tests retaining one quarter of the fitted division adjustment as a sensitivity check.

The Brier score is the mean squared difference between a probability and its binary outcome. Each club contributes one forecast per week. Each decisive game contributes once, using the probability at the weekly cutoff. Repeated weekly forecasts share a season outcome.

| Seasons | Model | Team forecasts | Playoff | Division | Wild card | Bye | Decisive games | Home win |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 2021–25 | baseline | 2880 | 0.1416 | 0.1288 | 0.1150 | 0.0421 | 1355 | 0.2500 |
| 2021–25 | elo | 2880 | 0.1378 | 0.1264 | 0.1137 | 0.0405 | 1355 | 0.2313 |
| 2021 | baseline | 576 | 0.1541 | 0.1145 | 0.1399 | 0.0469 | 271 | 0.2500 |
| 2021 | elo | 576 | 0.1609 | 0.1156 | 0.1492 | 0.0484 | 271 | 0.2438 |
| 2022 | baseline | 576 | 0.1411 | 0.1221 | 0.1074 | 0.0368 | 269 | 0.2500 |
| 2022 | elo | 576 | 0.1287 | 0.1100 | 0.0980 | 0.0304 | 269 | 0.2285 |
| 2023 | baseline | 576 | 0.1604 | 0.1455 | 0.1333 | 0.0451 | 272 | 0.2500 |
| 2023 | elo | 576 | 0.1560 | 0.1420 | 0.1401 | 0.0433 | 272 | 0.2384 |
| 2024 | baseline | 576 | 0.1180 | 0.1228 | 0.0915 | 0.0312 | 272 | 0.2500 |
| 2024 | elo | 576 | 0.1055 | 0.1177 | 0.0825 | 0.0298 | 272 | 0.2194 |
| 2025 | baseline | 576 | 0.1343 | 0.1392 | 0.1030 | 0.0504 | 271 | 0.2500 |
| 2025 | elo | 576 | 0.1379 | 0.1467 | 0.0988 | 0.0507 | 271 | 0.2265 |
| 2025 | game-prices | 576 | 0.1417 | 0.1544 | 0.0999 | 0.0504 | 271 | 0.2139 |
| 2025 | playoff-fit | 576 | 0.1631 | 0.1849 | 0.1020 | 0.0534 | 271 | 0.2139 |
| 2025 | division-fit | 576 | 0.1606 | 0.1869 | 0.1032 | 0.0547 | 271 | 0.2136 |
| 2025 | division-quarter | 576 | 0.1449 | 0.1607 | 0.1005 | 0.0513 | 271 | 0.2138 |

## Playoff probability calibration

| Model and seasons | Forecast range | Count | Mean forecast | Qualified |
|---|---|---:|---:|---:|
| elo 2021–25 | 0–20% | 916 | 5.4% | 6.0% |
| elo 2021–25 | 20–40% | 461 | 29.3% | 31.0% |
| elo 2021–25 | 40–60% | 546 | 48.4% | 49.3% |
| elo 2021–25 | 60–80% | 370 | 69.9% | 68.9% |
| elo 2021–25 | 80–100% | 587 | 94.2% | 91.7% |
| game-prices 2025 | 0–20% | 196 | 4.2% | 3.6% |
| game-prices 2025 | 20–40% | 85 | 30.2% | 42.4% |
| game-prices 2025 | 40–60% | 87 | 50.5% | 52.9% |
| game-prices 2025 | 60–80% | 89 | 70.7% | 66.3% |
| game-prices 2025 | 80–100% | 119 | 93.5% | 87.4% |
| playoff-fit 2025 | 0–20% | 215 | 4.5% | 7.4% |
| playoff-fit 2025 | 20–40% | 77 | 30.4% | 50.6% |
| playoff-fit 2025 | 40–60% | 55 | 50.1% | 54.5% |
| playoff-fit 2025 | 60–80% | 95 | 70.8% | 63.2% |
| playoff-fit 2025 | 80–100% | 134 | 92.5% | 79.9% |

## Archived 2025 market coverage

Game counts include all remaining games with a matched price at that cutoff. A contract can contribute at multiple cutoffs.

| Week | Game prices | Team playoff prices | Division prices |
|---:|---:|---:|---:|
| 1 | 32 | 32 | 32 |
| 2 | 32 | 32 | 32 |
| 3 | 32 | 32 | 32 |
| 4 | 16 | 32 | 32 |
| 5 | 14 | 32 | 32 |
| 6 | 30 | 32 | 32 |
| 7 | 28 | 32 | 32 |
| 8 | 27 | 32 | 32 |
| 9 | 14 | 32 | 32 |
| 10 | 14 | 32 | 32 |
| 11 | 29 | 32 | 32 |
| 12 | 30 | 32 | 32 |
| 13 | 30 | 32 | 32 |
| 14 | 30 | 32 | 32 |
| 15 | 32 | 23 | 20 |
| 16 | 32 | 23 | 20 |
| 17 | 16 | 11 | 18 |
| 18 | 14 | 4 | 8 |

## Forecasts after a game pick

Each week we select the earliest scheduled game (game ID breaks simultaneous kickoff ties). We compare the forecast just before kickoff with a paired run that fixes only the eventual winner or tie. Both runs use the same pregame inputs and random draws. Each of the two participating teams is scored against its final season outcome. This tests the branch that actually happened. Other branches have no observed season outcome.

| Model | Seasons | Team forecasts | Playoff before | After pick | Division before | After pick | Bye before | After pick |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| elo | 2021–25 | 180 | 0.1253 | 0.1088 | 0.1326 | 0.1140 | 0.0468 | 0.0378 |
| game-prices | 2025 | 36 | 0.1038 | 0.0827 | 0.1210 | 0.1118 | 0.0728 | 0.0546 |
| division-fit | 2025 | 36 | 0.1088 | 0.0928 | 0.1482 | 0.1430 | 0.0830 | 0.0670 |
| division-quarter | 2025 | 36 | 0.1025 | 0.0822 | 0.1250 | 0.1172 | 0.0751 | 0.0575 |
