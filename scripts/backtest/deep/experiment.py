"""Depth-by-input ablation with expanding training windows and out-of-season calibration."""

import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize_scalar
from scipy.special import expit, logit, ndtr
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier, XGBRegressor

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gameModels"))
from context import EXTRA, Matchups
from forecast import DATA, FEATURES, build_rows, load_games, market_price
from score import scores

OUT = DATA.parents[2] / ".backtest-results" / "deep"
OUT.mkdir(parents=True, exist_ok=True)
DEPTHS = (2, 4, 6, 8)


def read(name):
    return json.loads((DATA / (name + ".json")).read_text())


def classifier(depth):
    return XGBClassifier(
        n_estimators=220,
        max_depth=depth,
        learning_rate=0.035,
        min_child_weight=6,
        reg_lambda=8,
        subsample=0.85,
        colsample_bytree=0.8,
        n_jobs=3,
        random_state=17,
    )


def actual_depth(tree):
    if "children" not in tree:
        return 0
    return 1 + max(actual_depth(child) for child in tree["children"])


def loss_weights(week, target):
    return np.where(
        week == target, np.where(target == 1, 1.0, 0.5), 0.5 / np.maximum(1, target - 1)
    )


def train():
    games = load_games()
    rows = build_rows(games, Matchups(read("deep-game-context")))
    x = np.asarray([r[6] for r in rows], dtype=np.float32)
    assert x.shape[1] == len(FEATURES) + len(EXTRA) and np.isfinite(x).all()
    year, week, target, y = [np.array([r[i] for r in rows]) for i in [0, 1, 2, 5]]
    margins = {
        (g[0], g[1], g[5][0]): g[5][1] - g[6][1] for g in games if g[5][1] is not None
    }
    margin = np.array([margins.get((r[0], r[2], r[3]), np.nan) for r in rows])
    final_prices = {
        (g[0], g[1], g[5][0]): market_price(g[5][2], g[6][2]) for g in games
    }
    teacher = np.array(
        [final_prices.get((r[0], r[2], r[3])) for r in rows], dtype=float
    )
    weights = loss_weights(week, target)
    raw = {}
    adjusted = {}
    realized = {}
    latest_models = {}
    latest_slopes = {}

    def store(t, key, prob):
        query = year == t
        past = (year >= 2018) & (year < t) & (y >= 0)
        raw.setdefault(key, np.full(len(x), np.nan))[query] = prob
        z = logit(np.clip(raw[key], 1e-6, 1 - 1e-6))
        factor = 1.0
        if t >= 2021:
            # A single slope estimated only from earlier walk-forward forecasts.
            factor = minimize_scalar(
                lambda a: np.average(
                    np.logaddexp(0, a * z[past]) - y[past] * a * z[past],
                    weights=weights[past],
                ),
                bounds=(0.35, 1.7),
                method="bounded",
            ).x
        adjusted.setdefault(key, np.full(len(x), np.nan))[query] = expit(
            factor * z[query]
        )
        if t == 2026:
            latest_slopes[key] = float(factor)

    # These three early out-of-sample seasons provide a calibration history at the first evaluation date.
    for t in range(2018, 2027):
        fit = (year >= 2009) & (year < t) & (y >= 0)
        query = year == t

        for name, ncol in [("original", len(FEATURES)), ("rich", x.shape[1])]:
            for depth in DEPTHS:
                key = f"{name}-{depth}"
                model = classifier(depth)
                model.fit(x[fit, :ncol], y[fit], sample_weight=weights[fit])
                store(t, key, model.predict_proba(x[query, :ncol])[:, 1].astype(float))
                if t == 2026 and name == "rich":
                    latest_models[key] = model
                if t == 2025:
                    realized[key] = max(
                        actual_depth(json.loads(s))
                        for s in model.get_booster().get_dump(dump_format="json")
                    )
        linear = make_pipeline(
            StandardScaler(), LogisticRegression(C=0.25, max_iter=1500)
        )
        linear.fit(x[fit], y[fit], logisticregression__sample_weight=weights[fit])
        store(t, "rich-linear", linear.predict_proba(x[query])[:, 1])
        reg = XGBRegressor(
            **{k: v for k, v in classifier(6).get_params().items() if k != "objective"},
            objective="reg:squarederror",
        )
        fit_margin = (year >= 2009) & (year < t) & np.isfinite(margin)
        reg.fit(
            x[fit_margin],
            np.clip(margin[fit_margin], -42, 42),
            sample_weight=weights[fit_margin],
        )
        # Use a fixed scoring-margin scale, then the same prior-year probability calibration.
        store(t, "rich-margin-6", ndtr(reg.predict(x[query]) / 13.5))
        if t == 2026:
            latest_models["rich-margin-6"] = reg
        # Closing prices are training labels for finished past seasons only. Neither these prices
        # nor the present game's starter, injuries, or outcome are included in its feature vector.
        book_fit = fit & np.isfinite(teacher)
        soft_specs = [
            (f"rich-book-{depth}", depth, 0.0, x.shape[1]) for depth in DEPTHS
        ]
        soft_specs += [
            ("rich-mixed-6", 6, 0.5, x.shape[1]),
            ("original-book-6", 6, 0.0, len(FEATURES)),
        ]
        for key, depth, observed_weight, columns in soft_specs:
            label = (1 - observed_weight) * teacher[book_fit] + observed_weight * y[
                book_fit
            ]
            learner = XGBRegressor(
                **{
                    k: v
                    for k, v in classifier(depth).get_params().items()
                    if k != "objective"
                },
                objective="reg:logistic",
            )
            learner.fit(x[book_fit, :columns], label, sample_weight=weights[book_fit])
            store(t, key, learner.predict(x[query, :columns]).astype(float))
            if t == 2025:
                realized[key] = max(
                    actual_depth(json.loads(s))
                    for s in learner.get_booster().get_dump(dump_format="json")
                )
            if t == 2026:
                latest_models[key] = learner
        print("Scored season", t, flush=True)
    # The previously chosen shallow blend, reproduced even in a clean checkout.
    old = DATA.parents[2] / ".backtest-results/game-models/forecasts.json"
    benchmark = {
        (r[0], r[1], r[2], r[3], r[4]): r[6] for r in json.loads(old.read_text())
    }
    for key in ["blend", "elo"]:
        adjusted[key] = np.array(
            [benchmark[tuple(r[:5])][key] if r[0] >= 2021 else np.nan for r in rows]
        )
    val = (year >= 2021) & (year <= 2024) & (y >= 0)
    now = week == target
    deep = [f"rich-{d}" for d in DEPTHS if d > 2] + [
        "rich-margin-6",
        "rich-book-6",
        "rich-mixed-6",
    ]

    def objective(key):
        return (
            sum(
                scores(adjusted[key][mask], y[mask])[0]
                for mask in [val & now, val & ~now]
            )
            / 2
        )

    best = min(deep, key=objective)
    estimator = latest_models[best]
    estimator.save_model(OUT / "selected-model.ubj")
    margin_model = best == "rich-margin-6"
    schema = {
        "method": best,
        "input_order": FEATURES + EXTRA,
        "training_seasons": [2009, 2025],
        "objective": "score_margin"
        if margin_model
        else (
            "soft_probability"
            if best in ("rich-book-6", "rich-mixed-6")
            else "home_win"
        ),
        "slope": latest_slopes[best],
        "margin_scale": 13.5 if margin_model else None,
    }
    (OUT / "selected-model.json").write_text(json.dumps(schema, indent=2))
    restored = XGBClassifier() if schema["objective"] == "home_win" else XGBRegressor()
    restored.load_model(OUT / "selected-model.ubj")
    check = (year == 2026) & (week == 14)
    prob = (
        restored.predict_proba(x[check])[:, 1]
        if schema["objective"] == "home_win"
        else restored.predict(x[check])
    )
    if margin_model:
        prob = ndtr(prob / 13.5)
    np.testing.assert_allclose(
        expit(latest_slopes[best] * logit(np.clip(prob.astype(float), 1e-6, 1 - 1e-6))),
        adjusted[best][check],
        atol=1e-7,
    )
    result = {
        "selected": best,
        "actual_depths": realized,
        "original_features": len(FEATURES),
        "extra_features": EXTRA,
        "periods": {},
    }
    public = {(s, w, h, a): p for s, w, h, a, p, _, _ in read("nfelo-asof")}
    espn = {(s, w, h): p for s, w, h, p, *_ in read("espn-pregame-fpi")}
    for name, mask in [
        ("selection", val),
        ("2025", year == 2025),
        ("2026", year == 2026),
    ]:
        mask = mask & (y >= 0)
        period = {
            "counts": [int(sum(mask & b)) for b in [now, ~now]],
            "models": {},
            "raw_brier": {},
        }
        for key, v in adjusted.items():
            period["models"][key] = [
                scores(v[mask & b], y[mask & b]) for b in [now, ~now]
            ]
            if key in raw:
                period["raw_brier"][key] = [
                    scores(raw[key][mask & b], y[mask & b])[0] for b in [now, ~now]
                ]
        idx = np.flatnonzero(mask & now)

        def compare_public(indices):
            ps = np.array(
                [
                    public[rows[i][0], rows[i][2], rows[i][3], rows[i][4]]
                    for i in indices
                ]
            )
            comparisons = {
                k: scores(adjusted[k][indices], y[indices])
                for k in ["elo", "blend", best]
            }
            comparisons["nfelo"] = scores(ps, y[indices])
            return {"games": len(indices), "scores": comparisons}

        matched = [
            i for i in idx if (rows[i][0], rows[i][2], rows[i][3], rows[i][4]) in public
        ]
        period["public"] = compare_public(matched)
        both = [i for i in matched if (rows[i][0], rows[i][2], rows[i][3]) in espn]
        if both:
            matched_scores = compare_public(both)
            matched_scores["scores"]["espn"] = scores(
                np.array([espn[rows[i][0], rows[i][2], rows[i][3]] for i in both]),
                y[both],
            )
            period["public_and_espn"] = matched_scores
        # Pair models on each game and resample whole target weeks, also for forecasts repeated at different horizons.
        for label, b in [("near", now), ("later", ~now)]:
            m = mask & b
            err = (adjusted[best][m] - y[m]) ** 2 - (adjusted["blend"][m] - y[m]) ** 2
            blocks = year[m] * 100 + target[m]
            pairs = np.array(
                [(err[blocks == k].sum(), sum(blocks == k)) for k in np.unique(blocks)]
            )
            rng = np.random.default_rng(31)
            boot = pairs[rng.integers(len(pairs), size=(4000, len(pairs)))].sum(axis=1)
            period[label + "_difference_ci"] = np.quantile(
                boot[:, 0] / boot[:, 1], [0.025, 0.975]
            ).tolist()
        result["periods"][name] = period
    (OUT / "game-scores.json").write_text(json.dumps(result, indent=2))
    output = [
        [*rows[i][:6], {best: round(float(adjusted[best][i]), 7)}]
        for i in np.flatnonzero(year >= 2021)
    ]
    (OUT / "forecasts.json").write_text(json.dumps(output, separators=(",", ":")))
    print("Selected:", best)


if __name__ == "__main__":
    train()
