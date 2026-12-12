"""Render the accuracy and coverage tables from the run, without reading live data."""

import json
from collections import defaultdict
from pathlib import Path

out = Path(__file__).resolve().parents[3] / ".backtest-results/game-models"
games = json.loads((out / "game-scores.json").read_text())
seasons = [
    r
    for y in range(2021, 2026)
    for r in json.loads((out / f"season-{y}.json").read_text())
]
lines = []


def table(headers, rows):
    for row in [headers, ["---"] * len(headers), *rows]:
        lines.append("| " + " | ".join(map(str, row)) + " |")
    lines.append("")


lines += [
    "### Decisive game winners",
    "",
    "Each cell gives next-slate / later-slate Brier scores. Lower is better.",
    "",
]
periods = games["periods"]
table(
    ["Method", "2021 to 2024 selection", "2025", "2026 through Week 13"],
    [
        [
            name,
            *[
                " / ".join(f"{s[0]:.4f}" for s in period["models"][key])
                for period in periods.values()
            ],
        ]
        for key, name in [
            ("elo", "Current Elo at cutoff"),
            ("carry_elo", "Elo with prior-season carryover"),
            ("market_history", "Strength from prior game prices"),
            ("scores_only", "Score and schedule regression"),
            ("ridge", "Full regression"),
            ("boost2", "Depth-2 XGBoost"),
            ("boost3", "Depth-3 XGBoost"),
            ("blend", "Equal regression and depth-2 XGBoost"),
        ]
    ],
)
lines += [
    "### ESPN on matched games",
    "",
    "The held-out comparisons use the 25% ESPN weight selected in 2021 to 2024. Columns show Brier score and log loss.",
    "",
]
table(
    ["Period", "Games", "Learned only", "With ESPN", "ESPN only"],
    [
        [
            name,
            period["espn_n"],
            *[" / ".join(f"{x:.4f}" for x in pair) for pair in period["espn"]],
        ]
        for name, period in periods.items()
    ],
)
lines += [
    "### Season simulation",
    "",
    "Columns give Brier scores. Each pick uses the observed winner.",
    "",
]


def aggregate(rows):
    acc = defaultdict(lambda: [0, 0])
    for r in rows:
        for k, (err, n) in r["stats"].items():
            acc[k][0] += err
            acc[k][1] += n
    return {k: total / n for k, (total, n) in acc.items()}


keys = [
    "unpriced",
    "base.playoff",
    "pick1.playoff",
    "pick2.playoff",
    "base.division",
    "base.bye",
]
rows = []
for name, sample in [
    ("2021 to 2024", [r for r in seasons if r["year"] < 2025]),
    ("2025", [r for r in seasons if r["year"] == 2025]),
]:
    for model in [
        "Current",
        "Full schedule",
        "Next slate",
        "Adjusted ratings",
        "Quote-adjusted ratings",
    ]:
        s = aggregate(r for r in sample if r["method"] == model)
        rows.append([name, model, *[f"{s[k]:.4f}" for k in keys]])
table(
    [
        "Seasons",
        "Method",
        "Unpriced game",
        "Playoffs",
        "After 1 pick",
        "After 2 picks",
        "Division",
        "No. 1 seed",
    ],
    rows,
)
lines.extend(
    [
        "### Two successive games for one club",
        "",
        "Playoff Brier score after locking both results. This tests one team per eligible weekly cutoff.",
        "",
    ]
)
club_rows = []
for name, sample in [
    ("2021 to 2024", [r for r in seasons if r["year"] < 2025]),
    ("2025", [r for r in seasons if r["year"] == 2025]),
]:
    values = []
    for model in [
        "Current",
        "Full schedule",
        "Next slate",
        "Adjusted ratings",
        "Quote-adjusted ratings",
    ]:
        val = [
            row["stats"]["clubPair.playoff"]
            for row in sample
            if row["method"] == model and "clubPair.playoff" in row["stats"]
        ]
        count = sum(x[1] for x in val)
        values.append(f"{sum(x[0] for x in val) / count:.4f}")
    club_rows.append([name, count, *values])
table(
    [
        "Period",
        "Cases",
        "Current",
        "Full schedule",
        "Next slate",
        "Adjusted ratings",
        "Quote-adjusted ratings",
    ],
    club_rows,
)
covered = [r for r in seasons if r["year"] == 2025 and r["method"] == "Current"]
summed = aggregate(covered)
lines.extend(
    [
        "### Games with all three sources",
        "",
        "Only 2025 has archived direct game quotes and verified ESPN previews in this comparison.",
        "",
    ]
)
table(
    [
        "Decisive games",
        "Direct quote",
        "ESPN",
        "Learned",
        "Learned plus ESPN",
        "All three",
    ],
    [
        [
            sum(r["stats"].get("both.quote", [0, 0])[1] for r in covered),
            *[
                f"{summed['both.' + key]:.4f}"
                for key in ["quote", "fpi", "learned", "fallback", "all"]
            ],
        ]
    ],
)
text = "\n".join(lines) + "\n"
(out / "report.md").write_text(text)
print(text)
