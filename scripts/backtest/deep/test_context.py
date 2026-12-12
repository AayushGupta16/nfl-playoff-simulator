import copy
import json
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gameModels"))
from context import EXTRA, Matchups
from forecast import DATA, FEATURES, build_rows, load_games


class ModelTiming(unittest.TestCase):
    def test_future_form_starters_and_injuries_cannot_enter_forecast(self):
        games = [g for g in load_games() if g[0] == 2025 and g[1] <= 3]
        context = json.loads((DATA / "deep-game-context.json").read_text())
        modified = copy.deepcopy(context)
        for r in modified:
            if r[0] == 2025 and r[1] == 2:
                r[3] = [1000 if i % 2 == 0 else 10 for i in range(18)]
                r[4] = [31, 2, 4, 9]
        altered = copy.deepcopy(games)
        for g in altered:
            if g[1] == 2:
                g[5][4] = "unknown-until-week-two"
                g[5][2] = -400
        before = build_rows(games, Matchups(context))
        after = build_rows(altered, Matchups(modified))
        self.assertEqual(len(before), len(after))
        for left, right in zip(before, after):
            self.assertEqual(len(left[-1]), len(FEATURES) + len(EXTRA))
            if left[1] <= 2:
                np.testing.assert_array_equal(left[-1], right[-1])
        self.assertTrue(
            any(
                not np.array_equal(l[-1], r[-1])
                for l, r in zip(before, after)
                if l[1] == 3
            )
        )

    def test_published_prices_have_matching_fixtures_and_pregame_timestamps(self):
        games = load_games()
        fixtures = {(g[0], g[1], g[5][0], g[6][0]) for g in games}
        weeks = {}
        for g in games:
            key = (g[0], g[1])
            time = datetime.fromisoformat(g[2]) - timedelta(minutes=1)
            weeks[key] = min(weeks.get(key, time), time)
        public = json.loads((DATA / "nfelo-asof.json").read_text())
        books = json.loads((DATA / "sportsbook-asof.json").read_text())
        for year, week, home, away, p, stamp, sha in public:
            self.assertIn((year, week, home, away), fixtures)
            self.assertTrue(0 < p < 1)
            self.assertLessEqual(datetime.fromisoformat(stamp), weeks[year, week])
            self.assertEqual(len(sha), 40)
        for year, week, target, home, away, h, a, stamp, sha in books:
            if (year, target, home, away) != (2022, 17, "CIN", "BUF"):
                self.assertIn((year, target, home, away), fixtures)
            self.assertLessEqual(week, target)
            self.assertTrue(abs(h) >= 100 and abs(a) >= 100)
            self.assertLessEqual(datetime.fromisoformat(stamp), weeks[year, week])
            self.assertEqual(len(sha), 40)
        ratings = json.loads((DATA / "nfelo-ratings-asof.json").read_text())
        clubs = set(json.loads((DATA / "seeds.json").read_text())["2025"])
        for year, week, stamp, _, teams in ratings:
            self.assertEqual(set(teams), clubs)
            self.assertLessEqual(datetime.fromisoformat(stamp), weeks[year, week])


if __name__ == "__main__":
    unittest.main()
