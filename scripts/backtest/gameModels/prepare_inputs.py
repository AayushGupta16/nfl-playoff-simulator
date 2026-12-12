"""Freeze regular-season results and completed-game inputs. No future starters or closing lines in forecasts."""

import csv
import gzip
import json
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import CODES, DATA, download, iso_kickoff

ALIASES = {"STL": "LAR", "SD": "LAC", "OAK": "LV", **CODES}


def play_stats(year):
    path = download(
        f"pbp-{year}.gz",
        f"https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{year}.csv.gz",
    )
    stats = defaultdict(lambda: [0] * 8)
    with gzip.open(path, "rt") as stream:
        rows = csv.reader(stream)
        keys = next(rows)
        cols = [
            keys.index(k)
            for k in [
                "game_id",
                "posteam",
                "season_type",
                "play_type",
                "yards_gained",
                "first_down",
                "interception",
                "fumble_lost",
                "sack",
                "qb_kneel",
                "qb_spike",
            ]
        ]
        for row in rows:
            game, team, phase, kind, gain, first, pick, lost, sack, kneel, spike = (
                row[i] for i in cols
            )
            if (
                phase != "REG"
                or kind not in ("pass", "run")
                or not team
                or kneel == "1"
                or spike == "1"
            ):
                continue
            counter = stats[game, ALIASES.get(team, team)]
            idx = 0 if kind == "pass" else 2
            counter[idx] += 1
            counter[idx + 1] += int(float(gain or 0))
            counter[4] += first == "1"
            counter[5] += pick == "1" or lost == "1"
            counter[6] += sack == "1"
            counter[7] += float(gain or 0) >= 20
    return stats


def team_game(g, k, stats):
    t = g[k + "_team"]
    # Relocated franchises retain their history.
    alias = ALIASES.get(t, t)
    v = stats.get((g["game_id"], alias))
    return [
        alias,
        int(g[k + "_score"]),
        int(g[k + "_moneyline"]) if g[k + "_moneyline"] else None,
        v,
        g[k + "_qb_id"] or None,
    ]


def build():
    schedule = download(
        "games.csv",
        "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv",
    )
    games = list(csv.DictReader(schedule.open()))
    rows = []
    years = range(2008, 2027)
    with ThreadPoolExecutor(4) as pool:
        for year, stats in zip(years, pool.map(play_stats, years)):
            for g in games:
                if (
                    int(g["season"]) != year
                    or g["game_type"] != "REG"
                    or not g["home_score"]
                ):
                    continue
                if year == 2026 and int(g["week"]) > 13:
                    continue

                rows.append(
                    [
                        year,
                        int(g["week"]),
                        iso_kickoff(g),
                        g["location"] == "Neutral",
                        int(g["div_game"]),
                        *[team_game(g, k, stats) for k in ["home", "away"]],
                    ]
                )
            print("Prepared", year, flush=True)
    with (DATA / "game-model-inputs.json").open("w") as f:
        f.write(
            "[\n"
            + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows)
            + "\n]\n"
        )


if __name__ == "__main__":
    build()
