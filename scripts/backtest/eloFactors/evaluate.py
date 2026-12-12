"""Add small, independently measurable corrections to the score-based Elo game forecast."""

import csv
import json
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / folder) for folder in ("deep", "gameModels")]
from context import EXTRA, Matchups
from forecast import DATA, FEATURES, build_rows, load_games

UNIT = np.log(10) / 400
OUT = DATA.parents[2] / ".backtest-results" / "elo-factors"


def weather_inputs(games):
    earliest = {}
    kickoffs = {}
    for y, w, date, _, _, h, a in games:
        kick = datetime.fromisoformat(date)
        earliest[y, w] = min(earliest.get((y, w), kick), kick)
        kickoffs[y, w, h[0], a[0]] = kick
    values = {}
    with (DATA / "pregame-weather.csv").open() as f:
        for r in csv.DictReader(f):
            y, w, t = (int(r[k]) for k in ("season", "forecast_week", "game_week"))
            key = (y, w, t, r["home"], r["away"])
            kick, valid, run = [
                datetime.fromisoformat(r[k])
                for k in ("kickoff_utc", "valid_utc", "run_utc")
            ]
            if not (
                kick == kickoffs.get((y, t, r["home"], r["away"]))
                and kick > earliest[y, w] - timedelta(minutes=1)
                and valid - timedelta(hours=12) < kick <= valid
                and run + timedelta(days=1) <= earliest[y, w] - timedelta(minutes=1)
                and key not in values
            ):
                raise ValueError(f"Weather timing or fixture mismatch: {key}")
            values[key] = [float(r[k]) for k in ("temp_f", "max_wind_kt", "precip_pct")]
    return values


def fit_offset(offset, features, outcomes, weights):
    # Fixed shrinkage on coefficients of prescaled inputs, with no intercept or change to baseline Elo.
    def objective(beta):
        z = offset + features @ beta
        loss = weights @ (np.logaddexp(0, z) - outcomes * z) + 10 * (beta @ beta)
        gradient = features.T @ (weights * (expit(z) - outcomes)) + 20 * beta
        return loss, gradient

    result = minimize(
        objective, np.zeros(features.shape[1]), jac=True, method="L-BFGS-B"
    )
    if not result.success:
        raise ValueError(result.message)
    return result.x


def main():
    games = load_games()
    rows = build_rows(
        games, Matchups(json.loads((DATA / "deep-game-context.json").read_text()))
    )
    reduced_updates = build_rows(games, division_update_factor=0.75)
    if [r[:6] for r in rows] != [r[:6] for r in reduced_updates]:
        raise ValueError("Division-update forecasts are not paired")
    names = FEATURES + EXTRA
    x = np.stack([r[6] for r in rows])

    def col(name):
        return x[:, names.index(name)]

    year, week, target, y = [np.array([r[i] for r in rows]) for i in (0, 1, 2, 5)]
    keys = [r[:5] for r in rows]
    now = week == target
    division = col("division").astype(bool)
    elo = 100 * col("elo")
    site = 48 * col("home_field")
    base = (elo + site) * UNIT
    reduced = np.array([r[6][FEATURES.index("elo")] for r in reduced_updates])
    pred = {
        "Elo + home": expit(base),
        "Division gap x 0.75": expit((elo * (1 - 0.25 * division) + site) * UNIT),
        "All gaps x 0.75": expit((0.75 * elo + site) * UNIT),
        "Division result update x 0.75": expit((100 * reduced + site) * UNIT),
    }
    # Infer rest from the scheduled kickoffs of adjacent games, available at long horizons too.
    # The archive uses the schedule as ultimately recorded, including later rescheduling.
    rest = {}
    last = {}
    for s, w, date, _, _, h, a in sorted(games, key=lambda g: g[2]):
        kick = datetime.fromisoformat(date)
        days = []
        for team in (h[0], a[0]):
            previous = last.get((s, team))
            days.append(
                min(15, round((kick - previous) / timedelta(days=1))) if previous else 7
            )
            last[s, team] = kick
        rest[s, w, h[0], a[0]] = days[0] - days[1]
    schedule = np.column_stack(
        [
            np.array([rest[s, t, h, a] for s, _, t, h, a in keys]) / 5,
            col("away_clock_shift") / 3,
            col("home_field")
            * (
                np.maximum(0, 13 - col("away_local_kickoff"))
                - np.maximum(0, 13 - col("home_local_kickoff"))
            )
            / 3,
        ]
    )

    def advantage(metric):
        return col("long_home_attack_" + metric) - col("long_away_attack_" + metric)

    matchup = np.column_stack(
        [advantage("pass_epa") / 0.15, advantage("rush_epa") / 0.1]
    )
    book = {
        tuple(r[:5]) for r in json.loads((DATA / "sportsbook-asof.json").read_text())
    }
    quoted = set(
        map(
            tuple,
            json.loads(
                subprocess.check_output(["node", str(HERE / "quoteCoverage.mjs")])
            ),
        )
    )
    missing = np.array([k not in quoted and k not in book for k in keys])
    weather = weather_inputs(games)
    outdoor = np.array([k in weather for k in keys])
    # Unavailable weather inputs have exactly zero effect. Wind and rain have a direction
    # only through differences between the two teams (or through favorite strength).
    conditions = np.zeros((len(rows), 4))
    for i in np.flatnonzero(outdoor):
        temp, wind, rain = weather[keys[i]]
        wind_term = max(0, wind - 10) / 10
        conditions[i] = [
            wind_term * base[i],
            wind_term * matchup[i, 0],
            rain / 100 * matchup[i, 0],
            max(0, 40 - temp) / 20 * matchup[i, 0],
        ]
    variants = {
        "Rest alone": schedule[:, :1],
        "Travel clock alone": schedule[:, 1:],
        "Travel and rest": schedule,
        "Passing and rushing matchups": matchup,
        "Weather": conditions,
        "Travel and matchups": np.column_stack([schedule, matchup]),
        "Travel, matchups and weather": np.column_stack(
            [schedule, matchup, conditions]
        ),
    }
    weights = np.where(
        now, np.where(target == 1, 1, 0.5), 0.5 / np.maximum(1, target - 1)
    )
    schedule_fits = {}
    for name, features in variants.items():
        estimate = np.full(len(y), np.nan)
        for s in range(2021, 2027):
            fit = (year >= 2009) & (year < s) & (y >= 0)
            test = year == s
            beta = fit_offset(base[fit], features[fit], y[fit], weights[fit])
            estimate[test] = expit(base[test] + features[test] @ beta)
            if name == "Travel and rest":
                # Convert log odds on scaled inputs into Elo points per day or hour.
                schedule_fits[s] = dict(
                    zip(
                        ("restDay", "zoneHour", "earlyHour"),
                        beta / (UNIT * np.array([5, 3, 3])),
                    )
                )
        pred[name] = estimate
    periods = {
        "2021-24 next slate": (year >= 2021) & (year <= 2024) & now,
        "2025 next slate": (year == 2025) & now,
        "2026 next slate": (year == 2026) & now,
        "2025 no Kalshi or book": (year == 2025) & missing,
        "2025 no Kalshi or book, division": (year == 2025) & missing & division,
        "2021-24 division next slate": (year >= 2021) & (year <= 2024) & now & division,
        "2025 division next slate": (year == 2025) & now & division,
        "2026 division next slate": (year == 2026) & now & division,
        "2025 outdoor forecast": (year == 2025) & outdoor,
        "2026 outdoor forecast": (year == 2026) & outdoor,
        "2026 later weeks": (year == 2026) & ~now,
    }
    result = {}
    for period, eligible in periods.items():
        mask = eligible & (y >= 0)
        block = year[mask] * 100 + target[mask]
        unique = np.unique(block)
        sizes = np.array([(block == k).sum() for k in unique])
        draw = np.random.default_rng(17).integers(len(unique), size=(3000, len(unique)))
        summary = {
            "forecasts": int(mask.sum()),
            "unique_games": len(
                {(s, t, h, a) for (s, _, t, h, a), yes in zip(keys, mask) if yes}
            ),
            "weather_forecasts": int(np.sum(mask & outdoor)),
            "models": {},
        }
        for name, values in pred.items():
            loss = (values[mask] - y[mask]) ** 2
            diff = loss - (pred["Elo + home"][mask] - y[mask]) ** 2
            sums = np.array([diff[block == k].sum() for k in unique])
            interval = np.quantile(
                sums[draw].sum(axis=1) / sizes[draw].sum(axis=1), [0.025, 0.975]
            )
            summary["models"][name] = {
                "brier": float(loss.mean()),
                "delta_ci": interval.tolist(),
            }
        result[period] = summary
    OUT.mkdir(exist_ok=True, parents=True)
    (OUT / "schedule-fits.json").write_text(json.dumps(schedule_fits, indent=2) + "\n")
    (OUT / "scores.json").write_text(json.dumps(result, indent=2) + "\n")
    for label, r in result.items():
        scores = " ".join(f"{v['brier']:.4f}" for v in r["models"].values())
        print(label, r["forecasts"], scores)
    print("Model order:", ", ".join(pred))


if __name__ == "__main__":
    main()
