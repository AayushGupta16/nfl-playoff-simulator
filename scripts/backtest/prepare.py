"""Refresh the compact, offline backtest inputs from public source data (Python 3.9+)."""
import csv
import gzip
import hashlib
import io
import json
import os
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "scripts/backtest/data"
CACHE = Path(os.environ.get("NFL_ARCHIVE_CACHE", str(ROOT / ".backtest-cache")))
EASTERN = ZoneInfo("America/New_York")
KALSHI = "https://api.elections.kalshi.com/trade-api/v2"
CODES = {"LA": "LAR", "WAS": "WSH", "JAC": "JAX"}


def download(name, url):
    path = CACHE / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        for attempt in range(6):
            try:
                with urlopen(url, timeout=60) as response:
                    content = response.read()
                tmp = path.with_suffix(path.suffix + ".tmp")
                tmp.write_bytes(content)
                tmp.replace(path)
                break
            except HTTPError as error:
                if error.code not in (429, 500, 502, 503, 504) or attempt == 5:
                    raise
                time.sleep(max(2 ** attempt, float(error.headers.get("Retry-After", 0))))
    return path


def json_data(name, url):
    return json.loads(download(name, url).read_bytes())


def iso_kickoff(game):
    local = datetime.fromisoformat(game["gameday"] + "T" + game["gametime"]).replace(tzinfo=EASTERN)
    return local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def touchdowns(year):
    path = download(f"pbp-{year}.gz", f"https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{year}.csv.gz")
    counts = Counter()
    with gzip.open(path, "rt") as stream:
        for play in csv.DictReader(stream):
            if play["season_type"] == "REG" and play["touchdown"] == "1" and play["two_point_attempt"] != "1":
                team = play["td_team"]
                if team in (play["home_team"], play["away_team"]):
                    counts[(play["game_id"], team)] += 1
    return counts


def write_rows(path, rows):
    path.write_text("[\n" + ",\n".join("  " + json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")


def prepare_scores(schedule):
    samples = []
    for year in range(2016, 2026):
        scores = touchdowns(year)
        rows = []
        for game in schedule:
            if game["season"] != str(year) or game["game_type"] != "REG":
                continue
            home, away = game["home_team"], game["away_team"]
            hp, ap = int(game["home_score"]), int(game["away_score"])
            ht, at = scores[(game["game_id"], home)], scores[(game["game_id"], away)]
            assert ht * 6 <= hp and at * 6 <= ap, game["game_id"]
            if year <= 2020:
                samples.append([hp, ap, ht, at] if hp >= ap else [ap, hp, at, ht])
            else:
                rows.append([int(game["week"]), iso_kickoff(game), CODES.get(home, home), CODES.get(away, away),
                             hp, ap, ht, at, game["location"] == "Neutral"])
        if year >= 2021:
            assert len(rows) == (271 if year == 2022 else 272)
            write_rows(DATA / f"{year}.json", rows)
        print("Scores", year, flush=True)
    assert len(samples) == 1280
    counts = Counter(tuple(row) for row in samples)
    write_rows(ROOT / "src/simulation/data/score-samples.json", [[*row, n] for row, n in sorted(counts.items())])


def verify_touchdown_totals(year, rows, team):
    code, team_id = team["abbreviation"], team["id"]
    url = f"https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/{team_id}/statistics?season={year}&seasontype=2"
    data = json_data(f"stats-{year}-{team_id}.json", url)
    assert data["requestedSeason"]["year"] == year and data["requestedSeason"]["type"] == 2

    def all_units(groups):
        return next(s["value"] for g in groups if g["name"] == "passing"
                    for s in g["stats"] if s["name"] == "totalTouchdowns")

    expected = [0, 0]
    for _, _, home, away, _, _, home_td, away_td, _ in rows:
        if code in (home, away):
            expected[0] += home_td if code == home else away_td
            expected[1] += away_td if code == home else home_td
    result = data["results"]
    assert expected == [all_units(result["stats"]["categories"]), all_units(result["opponent"])], (year, code)


def prepare_labels():
    labels = {}
    for year in range(2021, 2026):
        url = f"https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season={year}&type=2"
        standings = json_data(f"standings-{year}.json", url)
        seeds = {}
        teams = []
        rows = json.loads((DATA / f"{year}.json").read_text())
        for conference in standings["children"]:
            for entry in conference["standings"]["entries"]:
                seed = next(s["value"] for s in entry["stats"] if s["name"] == "playoffSeed")
                seeds[entry["team"]["abbreviation"]] = int(seed)
                teams.append(entry["team"])
        assert len(seeds) == 32 and sorted(seeds.values()) == sorted(list(range(1, 17)) * 2)
        with ThreadPoolExecutor(max_workers=6) as executor:
            list(executor.map(lambda team: verify_touchdown_totals(year, rows, team), teams))
        labels[year] = seeds
    (DATA / "seeds.json").write_text(json.dumps(labels, indent=2) + "\n")


def markets(params):
    rows = []
    cursor = None
    while True:
        query = {**params, "limit": 1000}
        if cursor:
            query["cursor"] = cursor
        # Discovery also includes newer seasons. Only matching 2025 contracts are persisted.
        key = hashlib.sha256(urlencode(query).encode()).hexdigest()[:16]
        page = json_data(f"markets-{key}.json", KALSHI + "/historical/markets?" + urlencode(query))
        rows.extend(page["markets"])
        cursor = page.get("cursor")
        if not cursor:
            return rows


def timestamp(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()


def prepare_quotes(schedule):
    reg = [g for g in schedule if g["season"] == "2025" and g["game_type"] == "REG"]
    # Every forecast is issued one minute before the first kickoff of its week.
    cutoffs = [int(min(timestamp(iso_kickoff(g)) for g in reg if int(g["week"]) == week)) - 60 for week in range(1, 19)]
    playoff = markets({"event_ticker": "KXNFLPLAYOFF-26"})
    assert len(playoff) == 32
    home_contracts = set()
    for game in reg:
        date = datetime.fromisoformat(game["gameday"]).strftime("%y%b%d").upper()
        def aliases(team):
            return {"LA": ["LA", "LAR"], "WAS": ["WAS", "WSH"], "JAX": ["JAC", "JAX"]}.get(team, [team])
        for home in aliases(game["home_team"]):
            for away in aliases(game["away_team"]):
                home_contracts.add(f"KXNFLGAME-{date}{away}{home}-{home}")
    selected = playoff + [m for m in markets({"series_ticker": "KXNFLGAME"}) if m["ticker"] in home_contracts]

    # The 2025 division events use the season start year. Verify the contract
    # dates as well: in 2026 the same series switched to the January year.
    divisions = []
    for conference in ("AFC", "NFC"):
        for division in ("EAST", "NORTH", "SOUTH", "WEST"):
            event = f"KXNFL{conference}{division}-25"
            contracts = markets({"event_ticker": event})
            if len(contracts) != 4 or any(m["event_ticker"] != event or
                    not (timestamp(m["open_time"]) < cutoffs[-1] and timestamp(m["close_time"]) > cutoffs[0])
                    for m in contracts):
                raise ValueError(f"Unexpected 2025 division contracts for {event}")
            divisions.extend(contracts)
    selected.extend(divisions)

    def history(m):
        opened, closed = timestamp(m["open_time"]), timestamp(m["close_time"])
        relevant = [t for t in cutoffs if opened < t < closed]
        if not relevant:
            return []
        ticker = m["ticker"]
        start, end = int(opened), max(relevant)
        result = []
        # Small windows also stay below the exchange's per-request candle limit.
        candles = []
        while start <= end:
            stop = min(end, start + 28 * 86400)
            params = urlencode({"start_ts": start, "end_ts": stop, "period_interval": 60})
            url = f"{KALSHI}/historical/markets/{ticker}/candlesticks?{params}"
            candles.extend(json_data(f"candles/{ticker}-{start}-{stop}.json", url)["candlesticks"])
            start = stop + 1
        candles.sort(key=lambda c: c["end_period_ts"])
        for cutoff in relevant:
            c = next((c for c in reversed(candles) if c["end_period_ts"] <= cutoff), None)
            if c:
                price = c["price"]["close"] or c["price"].get("previous")
                result.append([cutoffs.index(cutoff) + 1, ticker, c["end_period_ts"],
                               c["yes_bid"]["close"], c["yes_ask"]["close"], price])
        return result

    with ThreadPoolExecutor(max_workers=3) as executor:
        rows = [row for history_rows in executor.map(history, selected) for row in history_rows]
    write_rows(DATA / "2025-quotes.json", sorted(rows))
    print("Archived", len(rows), "eligible quote observations across", len(selected), "contracts", flush=True)


if __name__ == "__main__":
    DATA.mkdir(parents=True, exist_ok=True)
    path = download("games.csv", "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv")
    games = list(csv.DictReader(io.StringIO(path.read_text())))
    # Quote requests run alongside the independent play-by-play aggregation.
    with ThreadPoolExecutor(max_workers=2) as workers:
        quotes = workers.submit(prepare_quotes, games)
        prepare_scores(games)
        prepare_labels()
        quotes.result()
