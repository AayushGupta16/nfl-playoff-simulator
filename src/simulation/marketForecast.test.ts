import { describe, expect, it } from 'vitest';
import snapshot from '../../scripts/backtest/data/2026-week14-markets.json';
import { createBaselineEloMap } from '../services/eloService';
import { matchGameOdds, matchPlayoffOdds } from '../services/kalshiService';
import { withScheduleAdjustments } from '../services/scheduleAdjustment';
import { fitPlayoffMarkets, attachMarketFit } from './marketForecast';
import { balanceConference } from './marketWeights';
import { seasonDrawSeed } from '../utils/seededRandom';
import { runSimulation } from './monteCarlo';

describe('conference market totals', () => {
    it('spreads an unavoidable gap among the quoted teams that can still move', () => {
        const projected = balanceConference([0.2, 0.6, 0.6], [[0, 0], [0, 1], [0, 1]], 1);
        expect(projected[0]).toBe(0);
        expect(projected[1]).toBeCloseTo(0.5);
        expect(projected[2]).toBeCloseTo(0.5);
    });

    it('uses slack from unquoted teams before adjusting a price', () => {
        expect(balanceConference([0.7, undefined], [[0, 1], [0, 1]], 1)).toEqual([0.7, undefined]);
        expect(balanceConference([0.7, undefined], [[0, 1], [1, 1]], 1)[0]).toBeCloseTo(0);
    });
});

describe('market-fitted seasons', () => {
    const { teams, seasonYear } = snapshot.season;
    const games = withScheduleAdjustments(seasonYear, teams, snapshot.season.games);
    const quotes = snapshot.quotes.map(([ticker, yes_bid_dollars, yes_ask_dollars, last_price_dollars]) => ({
        ticker, event_ticker: ticker.slice(0, ticker.lastIndexOf('-')), yes_bid_dollars, yes_ask_dollars, last_price_dollars,
    }));
    const odds = matchGameOdds(games, quotes);
    const targets = matchPlayoffOdds(seasonYear, quotes);
    const ratings = createBaselineEloMap(teams, games);

    it('keeps the score-based ratings with no playoff prices', () => {
        const fit = fitPlayoffMarkets(teams, games, odds, ratings, new Map(), seasonYear);
        expect(fit.ratings).toEqual(ratings);
        expect(fit.playoff.size + fit.games.size).toBe(0);
    });

    it('fits both markets before picks, conserves berths and conditions on the selected games', () => {
        const count = 3000;
        const fit = fitPlayoffMarkets(teams, games, odds, ratings, targets, seasonYear, count);
        const model = attachMarketFit(teams, games, fit);
        const forecast = (picks = new Map<string, string>(), n = count, seed = seasonYear) =>
            runSimulation(model.teams, model.games, n, odds, model.elos, picks, {}, seed);
        const baseline = forecast();
        for (const t of baseline.teamResults) {
            const quote = targets.get(t.teamName);
            if (quote !== undefined) expect(Math.abs(t.playoffProb - quote)).toBeLessThan(0.02);
            expect(t.divisionProb + t.wildcardProb).toBeCloseTo(t.playoffProb, 10);
        }
        for (const [id, quote] of odds) expect(Math.abs(baseline.simulatedOdds.get(id)! - quote)).toBeLessThan(0.001);
        for (const conference of ['AFC', 'NFC']) {
            const ids = new Set(teams.filter(t => t.conference === conference).map(t => t.id));
            const field = baseline.teamResults.filter(t => ids.has(t.teamId));
            expect(field.reduce((a, t) => a + t.playoffProb, 0)).toBeCloseTo(7);
            expect(field.reduce((a, t) => a + t.firstSeedProb, 0)).toBeCloseTo(1);
        }

        const cleveland = teams.find(t => t.name === 'Cleveland Browns')!.id;
        const atlanta = teams.find(t => t.name === 'Atlanta Falcons')!.id;
        const game = games.find(g => [g.homeTeamId, g.awayTeamId].includes(cleveland) &&
            [g.homeTeamId, g.awayTeamId].includes(atlanta) && !g.isFinished)!;
        const browns = (r: typeof baseline) => r.teamResults.find(t => t.teamId === cleveland)!.playoffProb;
        const win = forecast(new Map([[game.id, cleveland]]));
        const loss = forecast(new Map([[game.id, atlanta]]));
        expect(browns(win)).toBeGreaterThan(browns(baseline) + 0.05);
        expect(browns(loss)).toBeLessThan(browns(baseline) - 0.05);

        // Aggregating split workers must reproduce a single worker, including when a
        // pick's likelihood depends on previous simulated games.
        const unpriced = games.find(g => !g.isFinished && !odds.has(g.id) && g.week >= 17)!;
        const picks = new Map([[unpriced.id, unpriced.awayTeamId]]);
        const full = forecast(picks, 600);
        const chunks = [forecast(picks, 301), forecast(picks, 299, seasonDrawSeed(seasonYear, 301))];
        const combined = chunks.reduce((sum, r) => sum + Math.exp(r.logWeightSum - full.logWeightSum) * browns(r), 0);
        expect(combined).toBeCloseTo(browns(full), 12);
    });
});
