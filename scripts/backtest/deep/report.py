"""Produce matched accuracy tables and freeze the deeper model's scenarios before kickoff."""

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "scripts/backtest/data"
OUT = ROOT / ".backtest-results/deep"


def load(path):
    return json.loads(path.read_text())


summary = load(OUT / "game-scores.json")
best = summary["selected"]
rows = load(OUT / "forecasts.json")
periods = summary["periods"]
lines = []


def table(headers, rows):
    for row in [headers, ["---"] * len(headers), *rows]:
        lines.append("| " + " | ".join(map(str, row)) + " |")
    lines.append("")


def brier(pairs):
    return sum((p - y) ** 2 for p, y in pairs) / len(pairs)


lines += [
    "### Current-week game winners",
    "",
    "Brier scores for decisive games. Lower is better.",
    "",
]
table(
    ["Model", "2021 to 2024 selection", "2025", "2026 through Week 13"],
    [
        [model, *[f"{p['models'][model][0][0]:.4f}" for p in periods.values()]]
        for model in periods["2025"]["models"]
    ],
)
lines += [
    "### Next slate versus later weeks",
    "",
    "Each cell gives the selected deep model / earlier shallow blend.",
    "",
]
table(
    [
        "Period",
        "Next-slate games",
        "Next-slate Brier",
        "Later game forecasts",
        "Later Brier",
    ],
    [
        [
            name,
            v["counts"][0],
            " / ".join(f"{v['models'][m][0][0]:.4f}" for m in [best, "blend"]),
            v["counts"][1],
            " / ".join(f"{v['models'][m][1][0]:.4f}" for m in [best, "blend"]),
        ]
        for name, v in periods.items()
    ],
)
pub = {(s, w, h, a): p for s, w, h, a, p, _, _ in load(DATA / "nfelo-asof.json")}


def no_vig(h, a):
    def implied(v):
        return -v / (100 - v) if v < 0 else 100 / (v + 100)

    return implied(h) / (implied(h) + implied(a))


books = {
    (s, w, t, h, a): no_vig(hp, ap)
    for s, w, t, h, a, hp, ap, _, _ in load(DATA / "sportsbook-asof.json")
}
lines += [
    "### Dated public forecasts and sportsbook prices",
    "",
    "All three sources are scored on the same decisive games at the weekly cutoff.",
    "",
]
matched = []
for name, years in [
    ("Selection", range(2021, 2025)),
    ("2025", [2025]),
    ("2026", [2026]),
]:
    sample = [
        (y, p[best], pub[s, w, h, a], books[s, w, t, h, a])
        for s, w, t, h, a, y, p in rows
        if s in years
        and w == t
        and y >= 0
        and (s, w, h, a) in pub
        and (s, w, t, h, a) in books
    ]
    matched.append(
        [
            name,
            len(sample),
            *[f"{brier([(r[i], r[0]) for r in sample]):.4f}" for i in [1, 2, 3]],
            f"{brier([(0.75 * r[3] + 0.25 * r[1], r[0]) for r in sample]):.4f}",
        ]
    )
table(
    [
        "Period",
        "Games",
        "Deep model",
        "Published nfelo",
        "No-vig sportsbook",
        "75% book / 25% deep",
    ],
    matched,
)
lines += [
    "### Agreement with the posted price",
    "",
    "Mean absolute gap from the no-vig sportsbook probability, in percentage points, on the same next-slate games. This measures reproduction of prices independently of who won.",
    "",
]
prior = {
    tuple(r[:5]): r[6] for r in load(OUT.parent / "game-models" / "forecasts.json")
}
agreement = []
for name, years in [
    ("Selection", range(2021, 2025)),
    ("2025", [2025]),
    ("2026", [2026]),
]:
    gaps = []
    for s, w, t, h, a, y, p in rows:
        key = (s, w, t, h, a)
        if (
            s not in years
            or w != t
            or y < 0
            or key not in books
            or (s, w, h, a) not in pub
        ):
            continue
        line = books[key]
        gaps.append(
            [
                abs(q - line) * 100
                for q in (
                    prior[key]["elo"],
                    prior[key]["blend"],
                    p[best],
                    pub[s, w, h, a],
                )
            ]
        )
    agreement.append(
        [name, len(gaps), *[f"{sum(col) / len(col):.1f}" for col in zip(*gaps)]]
    )
table(
    [
        "Period",
        "Games",
        "Score-based Elo",
        "Shallow blend",
        "Deep model",
        "Published nfelo",
    ],
    agreement,
)
lines += [
    "### Season simulations",
    "",
    "Each cell gives a Brier score against the eventual outcome. Same-week pick branches score both participants.",
    "",
]
records = [r for year in range(2021, 2026) for r in load(OUT / f"season-{year}.json")]


def aggregate(data, key):
    stats = [r["stats"][key] for r in data if key in r["stats"]]
    return sum(x[0] for x in stats) / sum(x[1] for x in stats), sum(x[1] for x in stats)


scenarios = []
for name, years in [("Selection", range(2021, 2025)), ("2025", [2025])]:
    for method in dict.fromkeys(r["method"] for r in records):
        subset = [r for r in records if r["year"] in years and r["method"] == method]
        scenarios.append(
            [
                name,
                method,
                *[
                    f"{aggregate(subset, k)[0]:.4f}"
                    for k in [
                        "base.playoff",
                        "pick1.playoff",
                        "pick2.playoff",
                        "base.division",
                        "base.bye",
                        "unpriced",
                    ]
                ],
            ]
        )
table(
    [
        "Period",
        "Fallback method",
        "Playoffs",
        "One pick",
        "Two picks",
        "Division",
        "No. 1 seed",
        "Games without Kalshi",
    ],
    scenarios,
)
hold = [r for r in records if r["year"] == 2025 and r["method"] == "Current"]
for label, keys in [
    (
        "2025 overlapping Kalshi and sportsbook observations",
        ["matchedKalshi", "matchedBook"],
    ),
    (
        "2025 sportsbook observations without Kalshi",
        ["simOnBookWithoutQuote", "bookWithoutQuote"],
    ),
]:
    metrics = [aggregate(hold, k) for k in keys]
    lines.append(
        f"{label} ({metrics[0][1]} scored game forecasts), {metrics[0][0]:.4f} and {metrics[1][0]:.4f} respectively."
    )
    lines.append("")
text = "\n".join(lines) + "\n"
(OUT / "report.md").write_text(text)
print(text)
upcoming = {
    (w, h, a): p[best]
    for s, issued, w, h, a, _, p in rows
    if s == 2026 and issued == 14
}
with (OUT / "2026-week14-deep.csv").open("w") as f:
    writer = csv.writer(f, lineterminator="\n")
    writer.writerow(
        [
            "week",
            "game_id",
            "away",
            "home",
            "kalshi_home",
            "sportsbook_home",
            "nfelo_published_home",
            "espn_home",
            "prior_blend_home",
            "deep_home",
        ]
    )
    for r in csv.DictReader(
        (DATA / "2026-week14-forecasts.csv").read_text().splitlines()
    ):
        w, h, a = int(r["week"]), r["home"], r["away"]

        def formatted(p):
            return "" if p is None else f"{p:.5f}"

        writer.writerow(
            [
                w,
                r["game_id"],
                a,
                h,
                r["quoted_home"],
                formatted(books.get((2026, 14, w, h, a))),
                formatted(pub.get((2026, w, h, a))) if w == 14 else "",
                r["espn_home"],
                r["learned_home"],
                formatted(upcoming[w, h, a]),
            ]
        )
