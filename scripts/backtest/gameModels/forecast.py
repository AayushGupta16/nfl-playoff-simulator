"""Walk-forward game probabilities. Scores, starters, lines and play stats enter only after a game ends."""

import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from math import log, log1p
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

DATA = Path(__file__).resolve().parents[1] / "data"
OUT = DATA.parents[2] / ".backtest-results" / "game-models"
OUT.mkdir(parents=True, exist_ok=True)
FORM_PRIOR = np.array([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0])


def sigmoid(x):
    return 1 / (1 + np.exp(-x))


def market_price(home, away):
    if not home or not away:
        return None

    def implied(line):
        return 100 / (line + 100) if line > 0 else -line / (100 - line)

    h, a = implied(home), implied(away)
    return h / (h + a)


@dataclass
class Team:
    elo: float = 0.0
    carry: float = 0.0
    market: float = 0.0
    fast: np.ndarray = field(default_factory=lambda: FORM_PRIOR.copy())
    slow: np.ndarray = field(default_factory=lambda: FORM_PRIOR.copy())
    last: datetime | None = None
    qbs: list = field(default_factory=list)


def game_form(side, opponent):
    def efficiency(s):
        if s[3] is None:
            return np.zeros(6)
        passes, pass_yards, rushes, rush_yards, first, turnovers, sacks, explosive = s[
            3
        ]
        n = max(passes + rushes, 1)
        return np.array(
            [
                pass_yards / max(passes, 1),
                rush_yards / max(rushes, 1),
                first / n,
                turnovers / n,
                sacks / max(passes, 1),
                explosive / n,
            ]
        )

    margin = side[1] - opponent[1]
    return np.r_[
        np.clip(margin, -32, 32),
        np.sign(margin),
        side[1] - 22,
        22 - opponent[1],
        efficiency(side) - efficiency(opponent),
    ]


def update(teams, game, division_update_factor=1.0):
    _, _, date, neutral, _, home, away = game
    h, a = teams[home[0]], teams[away[0]]
    margin = home[1] - away[1]
    site = 0 if neutral else 48
    for attr in ["elo", "carry"]:
        diff = getattr(h, attr) - getattr(a, attr) + site
        expected = float(np.clip(sigmoid(diff * log(10) / 400), 0.01, 0.99))
        mult = (
            log1p(abs(margin)) * 2.2 / (2.2 + np.sign(margin) * diff * 0.001)
            if margin
            else 1
        )
        step = 20 * (0.5 + 0.5 * np.sign(margin) - expected) * mult
        if game[4]:
            step *= division_update_factor
        setattr(h, attr, getattr(h, attr) + step)
        setattr(a, attr, getattr(a, attr) - step)
    price = market_price(home[2], away[2])
    if price is not None:
        residual = log(price / (1 - price)) - (
            h.market - a.market + (0 if neutral else 0.22)
        )
        h.market += 0.30 * residual
        a.market -= 0.30 * residual
    for team, side, opp in [(h, home, away), (a, away, home)]:
        form = game_form(side, opp)
        team.fast = 0.72 * team.fast + 0.28 * form
        team.slow = 0.92 * team.slow + 0.08 * form
        team.last = datetime.fromisoformat(date)
        team.qbs = (team.qbs + [side[4]])[-3:]


BASE = [
    "home_field",
    "lead",
    "week",
    "division",
    "rest_diff",
    "elo",
    "carry_elo",
    "market",
    "lagged_qb_continuity",
]
FORM = [
    "margin",
    "result",
    "points_for",
    "points_against",
    "pass_yards",
    "rush_yards",
    "first_down",
    "turnover",
    "sack",
    "explosive",
]
FEATURES = (
    BASE
    + [speed + "_" + k for speed in ["fast", "slow"] for k in FORM]
    + ["market_at_horizon", "carry_at_horizon"]
)


def features(teams, game, cutoff_week):
    _, week, date, neutral, div, home, away = game
    h, a = teams[home[0]], teams[away[0]]
    lead = week - cutoff_week

    def rest(t):
        return (
            min(15, (datetime.fromisoformat(date).date() - t.last.date()).days)
            if t.last and lead == 0
            else 7
        )

    def continuity(t):
        return int(len(t.qbs) == 3 and t.qbs[0] is not None and len(set(t.qbs)) == 1)

    elo, carry = (h.elo - a.elo) / 100, (h.carry - a.carry) / 100
    market = h.market - a.market
    horizon = 1 / (1 + 0.07 * lead)
    return np.r_[
        int(not neutral),
        lead,
        cutoff_week,
        div,
        rest(h) - rest(a),
        elo,
        carry,
        market,
        continuity(h) - continuity(a),
        h.fast - a.fast,
        h.slow - a.slow,
        market * horizon,
        carry * horizon,
    ]


def build_rows(games, context=None, division_update_factor=1.0):
    """The caller supplies completed games and optional scoreless future fixtures."""
    teams = defaultdict(Team)
    output = []
    for year in sorted({g[0] for g in games}):
        if context is not None:
            context.begin_season()
        for t in teams.values():
            t.elo = 0
            t.carry *= 0.60
            t.market *= 0.60
            t.fast *= 0.5
            t.slow *= 0.6
            t.last = None
            t.qbs.clear()
        schedule = sorted((g for g in games if g[0] == year), key=lambda g: g[2])
        completed = 0
        for week in sorted({g[1] for g in schedule}):
            cutoff = min(
                datetime.fromisoformat(g[2]) for g in schedule if g[1] == week
            ) - timedelta(minutes=1)
            while (
                completed < len(schedule)
                and datetime.fromisoformat(schedule[completed][2]) < cutoff
            ):
                past = schedule[completed]
                if past[5][1] is None:
                    break
                if datetime.fromisoformat(past[2]) + timedelta(hours=6) > cutoff:
                    raise ValueError("Overlapping slate")
                if context is not None:
                    context.observe(past)
                update(teams, past, division_update_factor)
                completed += 1
            for g in schedule:
                if g[1] < week or datetime.fromisoformat(g[2]) <= cutoff:
                    continue
                hp, ap = g[5][1], g[6][1]
                y = -1 if hp is None or hp == ap else int(hp > ap)
                inputs = features(teams, g, week)
                if context is not None:
                    inputs = np.r_[inputs, context.features(g, week)]
                output.append((year, week, g[1], g[5][0], g[6][0], y, inputs))
            if all(g[5][1] is None for g in schedule if g[1] == week):
                break
        for g in schedule[completed:]:
            if g[5][1] is not None:
                if context is not None:
                    context.observe(g)
                update(teams, g, division_update_factor)
    return output


def train_predict(X, y, weights, query):
    def linear(columns):
        model = make_pipeline(
            StandardScaler(), LogisticRegression(C=0.25, max_iter=1500)
        )
        model.fit(X[:, columns], y, logisticregression__sample_weight=weights)
        return model.predict_proba(query[:, columns])[:, 1]

    full = list(range(len(FEATURES)))
    score_features = {
        "home_field",
        "lead",
        "week",
        "division",
        "rest_diff",
        "elo",
        "carry_elo",
        "carry_at_horizon",
        *(
            speed + "_" + name
            for speed in ["fast", "slow"]
            for name in ["margin", "result", "points_for", "points_against"]
        ),
    }
    p = {
        "ridge": linear(full),
        "scores_only": linear(
            [i for i, name in enumerate(FEATURES) if name in score_features]
        ),
    }
    for depth in [2, 3]:
        model = XGBClassifier(
            n_estimators=100,
            max_depth=depth,
            learning_rate=0.045,
            min_child_weight=15,
            reg_lambda=5,
            subsample=0.9,
            colsample_bytree=0.85,
            n_jobs=2,
            random_state=17,
        )
        model.fit(X, y, sample_weight=weights)
        p["boost" + str(depth)] = model.predict_proba(query)[:, 1].astype(float)
    p["blend"] = (p["ridge"] + p["boost2"]) / 2
    p["market_history"] = sigmoid(query[:, 7] + 0.22 * query[:, 0])
    p["carry_elo"] = sigmoid((query[:, 6] * 100 + 48 * query[:, 0]) * log(10) / 400)
    p["elo"] = sigmoid((query[:, 5] * 100 + 48 * query[:, 0]) * log(10) / 400)
    return p


def load_games():
    games = json.loads((DATA / "game-model-inputs.json").read_text())
    # Attach the remainder of the frozen 2026 schedule to evaluate long horizons and to forecast Week 14.
    snap = json.loads((DATA / "2026-week14-markets.json").read_text())["season"]
    info = {t["id"]: t for t in snap["teams"]}
    for g in snap["games"]:
        if g["isFinished"]:
            continue
        h, a = info[g["homeTeamId"]], info[g["awayTeamId"]]
        sides = [[t["abbreviation"], None, None, None, None] for t in (h, a)]
        games.append(
            [
                2026,
                g["week"],
                g["date"],
                g.get("neutralSite", False),
                int(
                    h["conference"] == a["conference"]
                    and h["division"] == a["division"]
                ),
                *sides,
            ]
        )
    return games


def main():
    rows = build_rows(load_games())
    x = np.array([r[-1] for r in rows])
    year, week, target = [np.array([r[i] for r in rows]) for i in range(3)]
    y = np.array([r[5] for r in rows])
    forecasts = []
    for test in range(2021, 2027):
        train = (year >= 2009) & (year < test) & (y >= 0)
        mask = year == test
        # Balance the next slate and longer horizons, giving each game equal total training weight.
        weights = np.where(
            week[train] == target[train],
            np.where(target[train] == 1, 1, 0.5),
            0.5 / np.maximum(1, target[train] - 1),
        )
        predictions = train_predict(x[train], y[train], weights, x[mask])
        for i, index in enumerate(np.flatnonzero(mask)):
            forecasts.append(
                [
                    *rows[index][:6],
                    {k: round(float(v[i]), 7) for k, v in predictions.items()},
                ]
            )
        print("Forecast season", test, flush=True)
    (OUT / "forecasts.json").write_text(json.dumps(forecasts, separators=(",", ":")))


if __name__ == "__main__":
    main()
