"""Recover explicitly published FPI percentages from ESPN's dated NFL weekly previews."""

import csv
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from html import unescape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import CODES, DATA, download, iso_kickoff


def collect(group):
    (year, week), games = group
    sunday = next(
        (date.fromisoformat(g["gameday"]) for g in games if g["weekday"] == "Sunday"),
        None,
    )
    if not sunday:
        return []
    # Saturday-only final-week slates and Thanksgiving can bring earlier releases.
    days = [sunday + timedelta(days=d) for d in (-2, -3, -1)]
    result = {}
    for day in days:
        key = day.strftime("%Y%m%d")
        url = (
            "https://now.core.api.espn.com/v1/sports/football/nfl/news?dates="
            + key
            + "&limit=50"
        )
        data = json.loads(download("news/" + key + ".json", url).read_bytes())
        for h in data["headlines"]:
            if not re.search(
                r"Week\s+" + str(week) + r"\b", h["headline"], re.IGNORECASE
            ):
                continue
            text = unescape(re.sub("<[^>]+>", " ", h.get("story", "")))
            rates = re.findall(
                r"FPI\s+(?:prediction|pick)\s*:\s*([A-Z]{2,4}),?\s+([\d.]+)%",
                text,
                re.IGNORECASE,
            )
            posted, modified = h.get("originallyPosted"), h.get("lastModified")
            if not posted or not modified:
                continue
            for code, value in rates:
                code = CODES.get(code.upper(), code.upper())
                match = [
                    g
                    for g in games
                    if code
                    in (
                        CODES.get(g["home_team"], g["home_team"]),
                        CODES.get(g["away_team"], g["away_team"]),
                    )
                ]
                if len(match) != 1:
                    continue
                g = match[0]
                home = CODES.get(g["home_team"], g["home_team"])
                p = float(value) / 100
                if code != home:
                    p = 1 - p
                stamp = max(posted, modified)
                if stamp >= iso_kickoff(g).replace("Z", ":00Z"):
                    continue
                record = [year, week, home, round(p, 5), stamp, h["id"]]
                if home not in result or stamp > result[home][4]:
                    result[home] = record
        if result:
            break
    return list(result.values())


if __name__ == "__main__":
    schedule = download(
        "games.csv",
        "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv",
    )
    groups = {}
    for g in csv.DictReader(schedule.open()):
        year, week = int(g["season"]), int(g["week"])
        if (
            g["game_type"] == "REG"
            and 2021 <= year <= 2026
            and (year < 2026 or week <= 13)
        ):
            groups.setdefault((year, week), []).append(g)
    with ThreadPoolExecutor(4) as workers:
        rows = sorted(
            r for group in workers.map(collect, groups.items()) for r in group
        )
    (DATA / "espn-pregame-fpi.json").write_text(
        "[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n"
    )
    for y in range(2021, 2027):
        print(y, sum(r[0] == y for r in rows))
