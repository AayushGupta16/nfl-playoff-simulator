"""Aggregate context from completed games. Weekly injury designations are consumed only after that game."""

import csv
import gzip
import json
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import DATA, download

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gameModels"))
from prepare_inputs import ALIASES

COLUMNS = [
    "game_id",
    "posteam",
    "season_type",
    "play_type",
    "yards_gained",
    "down",
    "yardline_100",
    "epa",
    "air_yards",
    "first_down",
    "touchdown",
    "interception",
    "passer_player_id",
    "qb_kneel",
    "qb_spike",
    "field_goal_result",
]


def injuries(year):
    if year < 2009:
        return {}
    path = download(
        f"deep/injuries-{year}.csv",
        f"https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_{year}.csv",
    )
    groups = defaultdict(lambda: [set(), set(), set(), set()])
    for r in csv.DictReader(path.read_text().splitlines()):
        if r.get("game_type") != "REG" and r.get("season_type") != "REG":
            continue
        team = ALIASES.get(r["team"], r["team"])
        pos = r["position"]
        status = r["report_status"].lower()
        group = groups[int(r["week"]), team]
        if status not in ("out", "doubtful", "questionable"):
            continue
        player = r["gsis_id"] or r["full_name"]
        if status in ("out", "doubtful"):
            group[0].add(player)
            if pos == "QB":
                group[1].add(player)
            if pos in ("OL", "T", "OT", "C", "OG", "G"):
                group[2].add(player)
        else:
            group[3].add(player)
    return {key: list(map(len, sets)) for key, sets in groups.items()}


def prepare(year, fixtures):
    path = download(
        f"pbp-{year}.gz",
        f"https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{year}.csv.gz",
    )
    states = {}
    for g in fixtures:
        for side in ["home", "away"]:
            code = g[side + "_team"]
            states[g["game_id"], ALIASES.get(code, code)] = (
                g[side + "_qb_id"],
                [0.0] * 18,
            )
    with gzip.open(path, "rt") as f:
        rows = csv.reader(f)
        header = next(rows)
        cols = [header.index(k) for k in COLUMNS]
        for r in rows:
            (
                gid,
                team,
                phase,
                kind,
                yards,
                down,
                pos,
                epa,
                air,
                first,
                td,
                pick,
                qb,
                kneel,
                spike,
                kick,
            ) = (r[i] for i in cols)
            state = states.get((gid, ALIASES.get(team, team)))
            if state is None or phase != "REG":
                continue
            starter, a = state
            if kind == "field_goal" and kick in ("made", "missed", "blocked"):
                a[14] += int(kick == "made")
                a[15] += 1
            if kind not in ("pass", "run") or kneel == "1" or spike == "1":
                continue
            if epa:
                ix = 0 if kind == "pass" else 2
                a[ix] += float(epa)
                a[ix + 1] += 1
            if down in ("1", "2") and epa:
                a[4] += float(epa) > 0
                a[5] += 1
            if down == "3":
                a[6] += first == "1" or td == "1"
                a[7] += 1
            if pos and float(pos) <= 20:
                a[8] += td == "1"
                a[9] += 1
            if kind == "pass" and air:
                a[10] += float(air)
                a[11] += 1
            if down in ("1", "2"):
                a[12] += kind == "pass"
                a[13] += 1
            if kind == "pass" and starter and starter == qb:
                a[16] += float(yards or 0) + 20 * int(td == "1") - 45 * int(pick == "1")
                a[17] += 1
    med = injuries(year)
    result = []
    for g in fixtures:
        week = int(g["week"])
        for side in ["home", "away"]:
            code = g[side + "_team"]
            team = ALIASES.get(code, code)
            _, stats = states[g["game_id"], team]
            if stats[1] + stats[3] == 0:
                raise ValueError(g["game_id"])
            result.append(
                [
                    year,
                    week,
                    team,
                    [
                        round(v, 4) if i % 2 == 0 else int(v)
                        for i, v in enumerate(stats)
                    ],
                    med.get((week, team)),
                ]
            )
    return result


if __name__ == "__main__":
    schedule = download(
        "games.csv",
        "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv",
    )
    groups = defaultdict(list)
    for g in csv.DictReader(schedule.read_text().splitlines()):
        y = int(g["season"])
        if (
            g["game_type"] == "REG"
            and g["home_score"]
            and 2008 <= y <= 2026
            and (y < 2026 or int(g["week"]) <= 13)
        ):
            groups[y].append(g)
    with ThreadPoolExecutor(4) as ex:
        rows = [
            row
            for chunk in ex.map(lambda y: prepare(y, groups[y]), sorted(groups))
            for row in chunk
        ]
    (DATA / "deep-game-context.json").write_text(
        "[\n"
        + ",\n".join(json.dumps(row, separators=(",", ":")) for row in rows)
        + "\n]\n"
    )
    print("Archived", len(rows), "team-games")
