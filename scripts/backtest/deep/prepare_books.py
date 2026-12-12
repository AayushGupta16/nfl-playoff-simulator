"""Recover two-sided sportsbook moneylines actually present in nflverse's schedule at each cutoff."""

import csv
import json
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import CACHE, CODES, DATA, download

HISTORY = CACHE / "deep/nfldata-history.git"
URL = "https://github.com/nflverse/nfldata.git"


def snapshot(entry):
    (year, week), kickoffs = entry
    cutoff = min(kickoffs) - timedelta(minutes=1)
    if (year, week) == (2026, 14):
        cutoff = datetime.fromisoformat(
            json.loads((DATA / "2026-week14-markets.json").read_text())["stamp"]
        )
    result = subprocess.check_output(
        [
            "git",
            "-C",
            str(HISTORY),
            "log",
            "-1",
            "--first-parent",
            "--before=" + cutoff.isoformat(),
            "--format=%H %cI",
            "HEAD",
        ],
        text=True,
    ).strip()
    if not result:
        return []
    sha, stamp = result.split()
    if datetime.fromisoformat(stamp) > cutoff:
        raise ValueError("Commit after cutoff")
    url = f"https://raw.githubusercontent.com/nflverse/nfldata/{sha}/data/games.csv"
    try:
        lines = download(f"deep/schedule-{sha}.csv", url).read_text().splitlines()
    except HTTPError as e:
        if e.code == 404:
            return []
        raise
    rows = []
    for g in csv.DictReader(lines):
        if (
            g["season"] != str(year)
            or g["game_type"] != "REG"
            or int(g["week"]) < week
            or g["home_score"]
            or g["away_score"]
        ):
            continue
        if not g.get("home_moneyline") or not g.get("away_moneyline"):
            continue
        h, a = (CODES.get(g[key], g[key]) for key in ["home_team", "away_team"])
        home, away = int(g["home_moneyline"]), int(g["away_moneyline"])
        if abs(home) < 100 or abs(away) < 100:
            continue
        rows.append([year, week, int(g["week"]), h, a, home, away, stamp, sha])
    return rows


if __name__ == "__main__":
    HISTORY.parent.mkdir(parents=True, exist_ok=True)
    if not HISTORY.exists():
        subprocess.run(
            [
                "git",
                "clone",
                "--bare",
                "--filter=tree:0",
                "--single-branch",
                "--no-tags",
                "--shallow-since=2021-08-01",
                URL,
                str(HISTORY),
            ],
            check=True,
        )
    groups = defaultdict(list)
    for y, w, date, *_ in json.loads((DATA / "game-model-inputs.json").read_text()):
        if y >= 2021:
            groups[y, w].append(datetime.fromisoformat(date))
    live = json.loads((DATA / "2026-week14-markets.json").read_text())["season"]
    groups[2026, 14] = [
        datetime.fromisoformat(g["date"]) for g in live["games"] if g["week"] == 14
    ]
    with ThreadPoolExecutor(4) as ex:
        rows = [
            r for collection in ex.map(snapshot, groups.items()) for r in collection
        ]
    (DATA / "sportsbook-asof.json").write_text(
        "[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n"
    )
    print("Archived two-sided prices", len(rows), flush=True)
