"""Match nfelo's published weekly forecasts to the last tracker revision before the first kickoff."""

import csv
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import CODES, DATA, download

repo = "greerreNFL/nfelo"
tracker = "output_data/prediction_tracker.csv"
TEAM_CODES = {**CODES, "OAK": "LV", "STL": "LAR", "SD": "LAC"}


def fetch_year(year, games):
    start = f"{year}-08-01T00:00:00Z"
    end = f"{year + 1}-01-15T00:00:00Z" if year < 2026 else "2026-12-09T10:00:00Z"
    commits = []
    for page in range(1, 25):
        query = urlencode(
            {
                "path": tracker,
                "since": start,
                "until": end,
                "per_page": 100,
                "page": page,
            }
        )
        data = json.loads(
            download(
                f"deep/tracker-{year}-{page}.json",
                f"https://api.github.com/repos/{repo}/commits?{query}",
            ).read_bytes()
        )
        commits.extend(
            (datetime.fromisoformat(c["commit"]["committer"]["date"]), c["sha"])
            for c in data
        )
        if len(data) < 100:
            break
    weeks = sorted({g[1] for g in games})
    output = []
    for week in weeks:
        slate = [g for g in games if g[1] == week]
        cutoff = min(datetime.fromisoformat(g[2]) for g in slate) - timedelta(minutes=1)
        if year == 2026:
            cutoff = min(cutoff, datetime.fromisoformat(end))
        eligible = [c for c in commits if cutoff - timedelta(days=7) <= c[0] <= cutoff]
        if not eligible:
            continue
        date, sha = max(eligible)
        filename = download(
            f"deep/tracker-{sha}.csv",
            f"https://raw.githubusercontent.com/{repo}/{sha}/{tracker}",
        )
        slate_pairs = {(g[5][0], g[6][0]) for g in slate}
        matched = []
        for row in csv.DictReader(filename.read_text().splitlines()):
            home, away = (
                TEAM_CODES.get(row[k], row[k]) for k in ["home_team", "away_team"]
            )
            if (home, away) not in slate_pairs:
                continue
            val = row.get("nfelo_projected_home_win_probability")
            if val and 0 < float(val) < 1:
                matched.append(
                    [year, week, home, away, float(val), date.isoformat(), sha]
                )
        # The file has no season/week column. Require a majority-slate match to rule out stale trackers.
        if len({(r[2], r[3]) for r in matched}) > len(slate) / 2:
            if len(matched) != len({(r[2], r[3]) for r in matched}):
                raise ValueError("Duplicate matchup")
            output.extend(matched)
    print(year, len(output), flush=True)
    return output


def snapshot(args):
    (year, week, date, sha, active) = args
    path = "output_data/elo_snapshot.csv"
    filename = download(
        f"deep/strengths-{sha}.csv",
        f"https://raw.githubusercontent.com/{repo}/{sha}/{path}",
    )
    teams = {}
    for r in csv.DictReader(filename.read_text().splitlines()):
        team = TEAM_CODES.get(r["team"], r["team"])
        if int(r["season"]) != year or not (
            int(r["week"]) == week
            or (team not in active and int(r["week"]) == week - 1)
        ):
            continue
        teams[team] = [round(float(r["nfelo_base"]), 4), round(float(r["nfelo"]), 4)]
    return [year, week, date, sha, teams] if len(teams) == 32 else None


if __name__ == "__main__":
    games = json.loads((DATA / "game-model-inputs.json").read_text())
    live = json.loads((DATA / "2026-week14-markets.json").read_text())["season"]
    teams = {t["id"]: t["abbreviation"] for t in live["teams"]}
    games.extend(
        [
            2026,
            g["week"],
            g["date"],
            None,
            None,
            [teams[g["homeTeamId"]]],
            [teams[g["awayTeamId"]]],
        ]
        for g in live["games"]
        if g["week"] == 14 and not g["isFinished"]
    )
    with ThreadPoolExecutor(2) as pool:
        rows = [
            r
            for chunk in pool.map(
                lambda y: fetch_year(y, [g for g in games if g[0] == y]),
                range(2022, 2027),
            )
            for r in chunk
        ]
    (DATA / "nfelo-asof.json").write_text(
        "[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n"
    )

    dates = sorted({(s, w, stamp, sha) for s, w, h, a, p, stamp, sha in rows})
    with ThreadPoolExecutor(3) as pool:
        ratings = [
            r
            for r in pool.map(
                snapshot,
                [
                    (
                        *d,
                        {
                            side[0]
                            for g in games
                            if g[0] == d[0] and g[1] == d[1]
                            for side in g[5:]
                        },
                    )
                    for d in dates
                ],
            )
            if r is not None
        ]
    (DATA / "nfelo-ratings-asof.json").write_text(
        "[\n"
        + ",\n".join(json.dumps(r, separators=(",", ":")) for r in ratings)
        + "\n]\n"
    )
    print("Archived full-league rating snapshots", len(ratings))
