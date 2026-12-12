import copy
import json
import unittest
from datetime import datetime

import numpy as np
from forecast import DATA, build_rows, market_price


class ForecastBoundaries(unittest.TestCase):
    def test_only_previous_games_can_change_pregame_features(self):
        def fixture(week, home, away):
            stats = [30, 200, 22, 92, 16, 2, 2, 2]
            return [
                2025,
                week,
                f"2025-09-{week * 7:02}T17:00Z",
                False,
                0,
                [home, 28, -150, stats.copy(), "a"],
                [away, 20, 130, stats.copy(), "b"],
            ]

        original = [fixture(1, "A", "B"), fixture(2, "B", "A"), fixture(3, "A", "B")]
        changed = copy.deepcopy(original)
        changed[1][5][1:] = [3, 500, [20, 40, 20, 60, 8, 4, 8, 0], "c"]
        x, z = build_rows(original), build_rows(changed)
        for old, new in zip(x, z):
            if old[1] <= 2:
                np.testing.assert_array_equal(old[-1], new[-1])
        self.assertFalse(np.array_equal(x[-1][-1], z[-1][-1]))

    def test_espn_archive_matches_unique_games_before_kickoff(self):
        games = json.loads((DATA / "game-model-inputs.json").read_text())
        kickoff = {(g[0], g[1], g[5][0]): datetime.fromisoformat(g[2]) for g in games}
        quotes = json.loads((DATA / "espn-pregame-fpi.json").read_text())
        self.assertEqual(len(quotes), len({tuple(q[:3]) for q in quotes}))
        for year, week, home, p, stamp, _ in quotes:
            self.assertLess(datetime.fromisoformat(stamp), kickoff[year, week, home])
            self.assertTrue(0 <= p <= 1)

    def test_no_vig_and_missing_market(self):
        self.assertAlmostEqual(market_price(-110, -110), 0.5)
        self.assertAlmostEqual(market_price(130, -150), 1 - market_price(-150, 130))
        self.assertIsNone(market_price(None, -150))


if __name__ == "__main__":
    unittest.main()
