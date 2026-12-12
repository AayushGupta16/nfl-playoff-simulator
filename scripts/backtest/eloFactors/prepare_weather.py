"""Freeze pregame MEX forecasts for fixed outdoor venues in the NFL game archive."""

import csv
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare import CODES, DATA, download, iso_kickoff

# Fixed open-air venues only. Use stadium identifiers, including for relocated games.
STATIONS = {
    "BAL00": "KBWI",
    "BUF00": "KBUF",
    "CAR00": "KCLT",
    "CHI98": "KMDW",
    "CIN00": "KLUK",
    "CLE00": "KBKL",
    "DEN00": "KBJC",
    "GNB00": "KGRB",
    "JAX00": "KCRG",
    "KAN00": "KMKC",
    "MIA00": "KOPF",
    "BOS00": "KOWD",
    "NYC01": "KTEB",
    "PHI00": "KPHL",
    "PIT00": "KAGC",
    "SEA00": "KBFI",
    "SFO01": "KSJC",
    "TAM00": "KTPA",
    "NAS00": "KBNA",
    "WAS00": "KADW",
}
HEADER = [
    "season",
    "forecast_week",
    "game_week",
    "home",
    "away",
    "stadium",
    "station",
    "run_utc",
    "valid_utc",
    "kickoff_utc",
    "temp_f",
    "max_wind_kt",
    "precip_pct",
]


def archive_week(entry):
    (year, week), games, following = entry

    def kickoff(g):
        return datetime.fromisoformat(iso_kickoff(g))

    cutoff = min(map(kickoff, games)) - timedelta(minutes=1)
    # MEX cycles start at 00/12 UTC. Allow a full day for issuance and distribution.
    before = cutoff - timedelta(days=1)
    run = before.replace(
        hour=12 if before.hour >= 12 else 0, minute=0, second=0, microsecond=0
    )
    venues = [
        g
        for g in [*games, *following]
        if g["stadium_id"] in STATIONS
        and g["location"] != "Neutral"
        and cutoff < kickoff(g) <= run + timedelta(days=8)
    ]
    if not venues:
        return []
    stations = sorted({STATIONS[g["stadium_id"]] for g in venues})
    records = []
    for i in range(0, len(stations), 6):
        batch = stations[i : i + 6]
        params = urlencode(
            {"station": batch, "model": "MEX", "runtime": run.isoformat()}, doseq=True
        )
        name = f"elo-weather/{year}-{week}-{'-'.join(batch)}.csv"
        path = download(
            name, "https://mesonet.agron.iastate.edu/api/1/mos.txt?" + params
        )
        with path.open() as stream:
            records.extend(csv.DictReader(stream))

    def utc(s):
        return datetime.fromisoformat(s).replace(tzinfo=UTC)

    result = []
    for game in venues:
        time = kickoff(game)
        station = STATIONS[game["stadium_id"]]
        # Wind and precipitation describe the 12-hour interval ending at ftime.
        for r in records:
            if r["station"] != station or utc(r["runtime"]) != run:
                continue
            valid = utc(r["ftime"])
            if not valid - timedelta(hours=12) < time <= valid or not all(
                r[k] for k in ("tmp", "wsp", "p12")
            ):
                continue
            temp, wind, rain = map(float, (r["tmp"], r["wsp"], r["p12"]))
            if not (-70 <= temp <= 130 and 0 <= wind < 100 and 0 <= rain <= 100):
                continue
            home, away = (
                CODES.get(game[k], game[k]) for k in ("home_team", "away_team")
            )
            result.append(
                [
                    year,
                    week,
                    int(game["week"]),
                    home,
                    away,
                    game["stadium_id"],
                    station,
                    run.isoformat(),
                    valid.isoformat(),
                    time.isoformat(),
                    temp,
                    wind,
                    rain,
                ]
            )
            break
    return result


if __name__ == "__main__":
    schedule = download(
        "games.csv",
        "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv",
    )
    groups = defaultdict(list)
    with schedule.open() as f:
        for g in csv.DictReader(f):
            year, week = int(g["season"]), int(g["week"])
            if (
                g["game_type"] == "REG"
                and 2020 <= year <= 2026
                and (year < 2026 or week <= 13)
            ):
                # Include every scheduled kickoff in the cutoff, even a game later canceled.
                groups[year, week].append(g)
    entries = [
        (key, slate, groups.get((key[0], key[1] + 1), []))
        for key, slate in sorted(groups.items())
    ]
    with ThreadPoolExecutor(4) as pool:
        rows = [r for chunk in pool.map(archive_week, entries) for r in chunk]
    if len(rows) < 800 or len({tuple(r[:5]) for r in rows}) != len(rows):
        raise ValueError(f"Unexpected weather archive coverage: {len(rows)} games")
    with (DATA / "pregame-weather.csv").open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(HEADER)
        writer.writerows(rows)
    print(f"Archived {len(rows)} outdoor forecasts")
