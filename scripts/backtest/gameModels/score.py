"""Select by 2021-24 only, then grade the locked methods on 2025 and 2026 Weeks 1-13."""

import json
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parents[1] / "data"
OUT = DATA.parents[2] / ".backtest-results" / "game-models"
CANDIDATES = [
    "elo",
    "carry_elo",
    "market_history",
    "scores_only",
    "ridge",
    "boost2",
    "boost3",
    "blend",
]


def scores(p, y):
    p = np.clip(np.asarray(p), 1e-7, 1 - 1e-7)
    return [
        float(np.mean((p - y) ** 2)),
        float(-np.mean(y * np.log(p) + (1 - y) * np.log1p(-p))),
    ]


def report():
    rows = [r for r in json.loads((OUT / "forecasts.json").read_text()) if r[5] >= 0]
    cols = {m: np.array([r[-1][m] for r in rows]) for m in CANDIDATES}
    years, week, target, y = [np.array([r[i] for r in rows]) for i in [0, 1, 2, 5]]
    fpi = {
        (s, w, h): p
        for s, w, h, p, _, _ in json.loads((DATA / "espn-pregame-fpi.json").read_text())
    }
    espn = np.array([fpi.get((r[0], r[2], r[3]), np.nan) for r in rows])
    val = years <= 2024

    def score_model(name, cut):
        return [
            scores(cols[name][cut & mask], y[cut & mask])
            for mask in [week == target, week < target]
        ]

    def objective(name):
        return sum(pair[0] for pair in score_model(name, val)) / 2

    best = min(CANDIDATES, key=objective)
    matched = (week == target) & np.isfinite(espn)

    def blend(w, m):
        return espn[m] * w + cols[best][m] * (1 - w)

    weights = [0, 0.25, 0.5, 0.75, 1]
    espn_weight = min(
        weights, key=lambda w: scores(blend(w, val & matched), y[val & matched])[0]
    )
    output = {"selected": best, "espn_weight": espn_weight, "periods": {}}
    for name, cut in [
        ("validation", val),
        ("2025", years == 2025),
        ("2026", years == 2026),
    ]:
        m = cut & matched
        season = {
            "current_n": int(sum(cut & (week == target))),
            "future_n": int(sum(cut & (week < target))),
            "models": {k: score_model(k, cut) for k in CANDIDATES},
            "espn_n": int(sum(m)),
            "espn": [scores(blend(w, m), y[m]) for w in [0, espn_weight, 1]],
        }
        # Block by the target game's week to keep repeated forecasts of one outcome together.
        # This is uncertainty across slates, conditional on the observed seasons.
        for label, mask in [("current", week == target), ("future", week < target)]:
            mask = mask & cut
            diff = (cols[best][mask] - y[mask]) ** 2 - (
                cols["elo"][mask] - y[mask]
            ) ** 2
            keys = years[mask] * 100 + target[mask]
            groups = np.array(
                [[diff[keys == k].sum(), sum(keys == k)] for k in np.unique(keys)]
            )
            rng = np.random.default_rng(8914)
            boot = groups[rng.integers(0, len(groups), (4000, len(groups)))].sum(axis=1)
            season[label + "_delta_ci"] = np.quantile(
                boot[:, 0] / boot[:, 1], [0.025, 0.975]
            ).tolist()
        output["periods"][name] = season
    (OUT / "game-scores.json").write_text(json.dumps(output, indent=2))
    print("Selected", best, "and ESPN weight", espn_weight)
    for k, v in output["periods"].items():
        print(
            k,
            v["current_n"],
            v["future_n"],
            {m: [round(s[0], 4) for s in a] for m, a in v["models"].items()},
        )
        print("ESPN", v["espn_n"], [round(s[0], 4) for s in v["espn"]])


if __name__ == "__main__":
    report()
