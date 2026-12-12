"""Matchups as known at the weekly cutoff, using completed-game histories and scheduled kickoff only."""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np

METRICS = (
    "pass_epa",
    "rush_epa",
    "early_success",
    "third_down",
    "red_zone_td",
    "air_yards",
    "early_pass",
    "field_goal",
)
# Modest fixed priors prevent one red-zone snap or one kick determining a team's form.
CENTER = np.array([0.04, -0.05, 0.44, 0.39, 0.10, 8.0, 0.54, 0.82])
PSEUDO = np.array([6.0, 6.0, 8.0, 4.0, 4.0, 5.0, 8.0, 3.0])
WEST = {"SF", "SEA", "LAR", "LAC", "LV"}
CENTRAL = {"GB", "CHI", "MIN", "KC", "DAL", "HOU", "TEN", "NO"}


def zone(team, year):
    if team == "LAR" and year <= 2015:
        return "America/Chicago"
    if team in WEST:
        return "America/Los_Angeles"
    if team in CENTRAL:
        return "America/Chicago"
    if team == "DEN":
        return "America/Denver"
    if team == "ARI":
        return "America/Phoenix"
    return "America/New_York"


EXTRA = [
    f"{speed}_{side}_{metric}"
    for speed in ("recent", "long")
    for side in ("home_attack", "away_attack")
    for metric in METRICS
]
EXTRA += [
    s + "_" + f
    for s in ("home", "away")
    for f in (
        "last_qb_adjusted_yards",
        "last_qb_workload",
        "last_qb_known",
        "last_game_out_or_doubtful",
        "last_game_qb_absences",
        "last_game_ol_absences",
        "last_game_questionable",
        "injury_coverage",
    )
]
EXTRA += [
    "away_clock_shift",
    "away_local_kickoff",
    "home_local_kickoff",
    "road_streak_diff",
    "rest_after_bye_diff",
]


@dataclass
class Profile:
    offense: np.ndarray = field(default_factory=lambda: np.zeros((2, len(METRICS))))
    allowed: np.ndarray = field(default_factory=lambda: np.zeros((2, len(METRICS))))
    injuries: tuple = ()
    starter: str | None = None
    road_streak: int = 0
    last_date: datetime | None = None


class Matchups:
    def __init__(self, records):
        self.records = {
            (s, w, t): (np.array(stats), injuries)
            for s, w, t, stats, injuries in records
        }
        self.clubs = defaultdict(Profile)
        self.passing = defaultdict(lambda: np.zeros(2))

    def begin_season(self):
        for team in self.clubs.values():
            team.offense *= 0.55
            team.allowed *= 0.55
            team.starter = None
            team.injuries = ()
            team.road_streak = 0
            team.last_date = None
        for qb in self.passing.values():
            qb *= 0.6

    def observe(self, game):
        year, week, date, neutral, _, home, away = game
        h, a = self.clubs[home[0]], self.clubs[away[0]]
        # Both observations use ratings from before this game.
        old_h = h.offense.copy(), h.allowed.copy()
        old_a = a.offense.copy(), a.allowed.copy()
        alpha = np.array([[0.24], [0.08]])
        for side, team, opp, opp_before, away_site in [
            (home, h, a, old_a, False),
            (away, a, h, old_h, True),
        ]:
            totals, injuries = self.records[year, week, side[0]]
            rates = (totals[:16:2] - CENTER * totals[1:16:2]) / (
                totals[1:16:2] + PSEUDO
            )
            observation = rates - 0.5 * opp_before[1]
            team.offense += alpha * (observation - team.offense)
            # Adjust the defense for the strength of the offense it just faced.
            previous_attack = old_h[0] if team is h else old_a[0]
            opp.allowed += alpha * (rates - 0.5 * previous_attack - opp.allowed)
            if side[4] and totals[17] > 0:
                self.passing[side[4]] *= 0.86
                self.passing[side[4]] += totals[16:18]
            team.starter = side[4]
            team.injuries = tuple(injuries) if injuries is not None else ()
            team.road_streak = team.road_streak + 1 if away_site and not neutral else 0
            team.last_date = datetime.fromisoformat(date)

    def features(self, game, week):
        season, target, date, neutral, _, home, away = game
        kick = datetime.fromisoformat(date)
        h, a = self.clubs[home[0]], self.clubs[away[0]]
        values = (
            np.stack(
                [(h.offense + a.allowed) * 0.5, (a.offense + h.allowed) * 0.5], axis=1
            )
            .ravel()
            .tolist()
        )
        for t in [h, a]:
            yards, attempts = self.passing.get(t.starter, (0.0, 0.0))
            values.extend(
                [
                    (yards + 6.0 * 80) / (attempts + 80),
                    np.log1p(attempts),
                    int(bool(t.starter)),
                    *(t.injuries or (0, 0, 0, 0)),
                    int(bool(t.injuries)),
                ]
            )
        hc = kick.astimezone(ZoneInfo(zone(home[0], season)))
        ac = kick.astimezone(ZoneInfo(zone(away[0], season)))
        shift = (
            (hc.utcoffset() - ac.utcoffset()).total_seconds() / 3600
            if not neutral
            else 0
        )

        def bye(t):
            return int(
                t.last_date is not None
                and target == week
                and (kick - t.last_date).days >= 12
            )

        return [
            *values,
            shift,
            ac.hour + ac.minute / 60,
            hc.hour + hc.minute / 60,
            h.road_streak - a.road_streak,
            bye(h) - bye(a),
        ]
