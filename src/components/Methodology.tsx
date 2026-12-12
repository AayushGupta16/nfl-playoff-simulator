import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export const Methodology: React.FC = () => {
  return (
    <div className="max-w-3xl mx-auto pb-12">
      <div className="mb-6">
        <Link to="/" className="text-blue-600 font-medium text-sm flex items-center gap-1 hover:underline">
          <ArrowLeft className="w-4 h-4" />
          Back to Simulator
        </Link>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="px-8 py-10 border-b border-slate-100 bg-slate-50/50 text-center">
            <h1 className="text-3xl font-bold text-slate-900 mb-2">How This Works</h1>
            <p className="text-slate-600">How game prices and picks translate into playoff chances.</p>
          </div>

        <div className="p-8 space-y-10 text-slate-800 leading-relaxed">
          
          <section>
            <h2 className="text-2xl font-bold text-slate-900 mb-4">The Simulation</h2>
            <p className="mb-4">
              The simulator automatically plays out the rest of the NFL season 10,000 times. Your picks fix the winners of those games. All other games are sampled using their estimated probabilities. After all games, the simulator applies tiebreakers to determine playoff seeding.
            </p>
            <p className="text-slate-600">
              Before picks, we give each simulated season a weight to bring the playoff forecasts close to Kalshi’s prices while also fitting the game prices. A team’s playoff chance is its share of the total weight. Every simulated conference still sends exactly seven teams. After a pick, changes of at least one percentage point appear next to each affected forecast. We reuse the same random draws across scenarios so that comparing picks is repeatable.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-slate-900 mb-4">Game Outcomes</h2>
            <p className="mb-6">
              Completed games set the standings and initial team ratings. Upcoming games use prices from <a href="https://kalshi.com" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">Kalshi</a> when a matching market has a usable price.
            </p>

            <div className="space-y-4">
              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h3 className="font-bold text-slate-900 mb-1">1. Direct Market Odds</h3>
                <p className="text-sm text-slate-600">
                  For a matching game market, the simulator uses the latest trade price or the midpoint of a two-sided quote. The initial simulations give unpicked games a 0.3% chance of a tie. The two percentages on a game card show the win split among decisive outcomes.
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h3 className="font-bold text-slate-900 mb-1">2. Team Ratings</h3>
                <p className="text-sm text-slate-600 mb-3">
                  Each team starts the regular season at 1500 Elo. Completed games update those ratings using the opponent, venue, result and margin of victory. Neutral-site games receive zero home-field advantage.
                </p>
                <p className="text-sm text-slate-600">
                  For an unpriced game, we adjust Elo for days of rest, the time difference between the clubs, and how early kickoff is on each team’s home clock. When many playoff forecasts are far from the market, we also adjust the starting ratings of teams with unpriced games before weighting the seasons. The Market column always shows the original playoff quote. After a pick, we keep the fitted model fixed and calculate the odds with that result locked in.
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                <h3 className="font-bold text-slate-900 mb-1">3. Ratings After Each Game</h3>
                <p className="text-sm text-slate-600 mb-3">
                  The simulator runs through the remaining schedule week-by-week. After every simulated game, it updates the winner's Elo rating slightly (and lowers the loser's).
                </p>
                <p className="text-sm text-slate-600">
                  An unexpected Week 14 win raises the team’s rating for subsequent games that use Elo.
                </p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-slate-900 mb-4">Tiebreakers</h2>
            <p className="mb-4 text-slate-600">
              Each conference awards four division titles and three wild cards. Teams with identical winning percentages go through the applicable sequence below. When a step eliminates a team, the remaining clubs restart under the applicable rules.
            </p>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <h3 className="font-bold text-slate-900 border-b border-slate-200 pb-2 mb-2">Division Ties</h3>
                <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1">
                  <li>Head-to-head record</li>
                  <li>Division record</li>
                  <li>Common games</li>
                  <li>Conference record</li>
                  <li>Strength of Victory</li>
                  <li>Strength of Schedule</li>
                  <li>Combined scoring and defense ranks within the conference</li>
                  <li>Combined ranks across the league</li>
                  <li>Point differential in common games</li>
                  <li>Point differential across all games</li>
                  <li>Touchdowns scored minus touchdowns allowed</li>
                  <li>Coin toss</li>
                </ol>
              </div>
              <div>
                <h3 className="font-bold text-slate-900 border-b border-slate-200 pb-2 mb-2">Wildcard Ties</h3>
                <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1">
                  <li>Start with the highest remaining team from each division.</li>
                  <li>Head-to-head (sweep for 3+)</li>
                  <li>Conference record</li>
                  <li>Common games (min 4)</li>
                  <li>Strength of Victory</li>
                  <li>Strength of Schedule</li>
                  <li>Combined scoring and defense ranks within the conference</li>
                  <li>Combined ranks across the league</li>
                  <li>Point differential in conference games</li>
                  <li>Point differential across all games</li>
                  <li>Touchdowns scored minus touchdowns allowed</li>
                  <li>Coin toss</li>
                </ol>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-4">
              Completed games keep their actual points and touchdowns. If a scoring tiebreaker is needed, each projected game receives a score and touchdown margin sampled together from 1,280 regular-season games in 2016 through 2020, consistent with its simulated winner or tie.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-bold text-slate-900 mb-4">What the Numbers Mean</h2>
            <ul className="space-y-3 text-slate-700">
              <li className="flex gap-3">
                <span className="font-bold text-slate-900 whitespace-nowrap w-28 shrink-0">Make Playoffs</span>
                <span>Share of the season weight in which the team earns a playoff spot.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-bold text-slate-900 whitespace-nowrap w-28 shrink-0">Win Div</span>
                <span>Share in which the team wins its division.</span>
              </li>
              <li className="flex gap-3">
                <span className="font-bold text-slate-900 whitespace-nowrap w-28 shrink-0">Wildcard</span>
                <span>Share in which the team earns a wild card (seeds 5 through 7).</span>
              </li>
              <li className="flex gap-3">
                <span className="font-bold text-slate-900 whitespace-nowrap w-28 shrink-0">1st Seed</span>
                <span>Share in which the team earns the conference’s top seed and bye.</span>
              </li>
            </ul>
          </section>

          <section className="border-t border-slate-200 pt-6">
            <h2 className="text-lg font-bold text-slate-900 mb-2">How the forecasts performed</h2>
            <p className="text-sm text-slate-600 mb-3">
              We replayed all 18 weeks of the 2021 through 2025 seasons, forecasting before each week’s first kickoff.
              Across 2,880 team forecasts, Elo’s playoff Brier score was 0.1378. Giving each team a 50% chance
              in every remaining decisive game scored 0.1416. Lower scores mean smaller probability errors.
            </p>
            <p className="text-sm text-slate-600 mb-3">
              Archived prices cover 2025. In the original Elo backtest, game prices improved game forecasts that season. Its
              playoff score was 0.1417, compared with 0.1379 for Elo alone and 0.1343 for the 50% baseline.
              Fitting ratings to playoff prices scored 0.1631. For division winners, the game-price model scored 0.1544,
              a full adjustment to division prices scored 0.1869, and a quarter-strength adjustment scored 0.1607.
              These comparisons cover one completed season.
            </p>
            <p className="text-sm text-slate-600">
              Injuries and lineup changes can affect market prices. Elo itself uses game results.
              We fit the prices once before picks. Unusual combinations of picks can concentrate weight on fewer seasons, increasing sampling uncertainty.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};
