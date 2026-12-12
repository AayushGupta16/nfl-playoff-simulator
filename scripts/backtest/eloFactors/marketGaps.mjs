// Compare market reconciliation rules using only prices available before each weekly kickoff.
import { readFileSync } from 'node:fs';
import withSimulator from '../../with-simulator.cjs';
import { collectPaths, condition, homeOdds, seedOdds } from '../seasonWeights.mjs';
import { fitMatchupRatings } from '../gameModels/ratings.mjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
const year = 2025;
const rows = read('2025');
const archive = read('2025-quotes');
const books = read('sportsbook-asof').filter(r => r[0] === year);
const seeds = read('seeds')[year];
const outcomes = new Map(rows.filter(r => r[4] !== r[5])
    .map(([week, , h, a, hp, ap]) => [week + '-' + a + '-' + h, Number(hp > ap)]));
const runs = 10000;
const weights = new Float64Array(runs).fill(1 / runs);
const totals = new Map();

function score(scope, model, probability, reference) {
    if (!Number.isFinite(probability) || probability < 0 || probability > 1 + 1e-9) throw Error('Invalid forecast');
    const key = scope + ' | ' + model;
    const result = totals.get(key) ?? { count: 0, squaredError: 0 };
    result.count++;
    result.squaredError += (probability - reference) ** 2;
    totals.set(key, result);
}

await withSimulator(async load => {
    const [replay, schedule, elo, markets, sim, calibration, rng] = await Promise.all([
        '../scripts/backtest/replay', 'services/scheduleAdjustment', 'services/eloService',
        'services/kalshiService', 'simulation/monteCarlo', 'simulation/calibration', 'utils/seededRandom',
    ].map(load));
    for (let week = 1; week <= 18; week++) {
        const seed = year * 100 + week;
        const cutoff = replay.weeklyCutoff(rows, week);
        const season = replay.snapshot(year, rows, cutoff);
        const { teams } = season;
        const games = schedule.withScheduleAdjustments(year, teams, season.games);
        const quotes = replay.asOfQuotes(archive, week, cutoff);
        const odds = markets.matchGameOdds(games, quotes);
        const targets = markets.matchPlayoffOdds(year, quotes);
        const ratings = elo.createBaselineEloMap(teams, games);
        const fit = calibration.calibrateRatings(teams, games, odds, ratings, targets, rng.seededRandom(~seed));
        const gameFit = fitMatchupRatings({ ...sim, ...elo }, games, ratings, odds, new Map());
        const partial = new Map(), corroborated = new Map();
        for (const [id, rating] of ratings) {
            const playoffMove = fit.ratings.get(id) - rating;
            const gameMove = gameFit.get(id) - rating;
            partial.set(id, rating + 0.25 * playoffMove);
            const shared = playoffMove * gameMove > 0 ? Math.sign(playoffMove) * Math.min(Math.abs(playoffMove), Math.abs(gameMove)) : 0;
            corroborated.set(id, rating + 0.25 * shared);
        }

        const fixtures = new Map(games.filter(g => g.week === week && outcomes.has(g.id))
            .flatMap(g => [g.homeTeamId, g.awayTeamId].map(id => [id, g.id])));
        const otherPrices = new Set(books.filter(r => r[1] === week && Date.parse(r[7]) <= cutoff)
            .map(r => r[2] + '-' + r[4] + '-' + r[3]));
        const missing = games.filter(g => !g.isFinished && !odds.has(g.id) && !otherPrices.has(g.id) && outcomes.has(g.id));
        const baseGaps = new Map();
        const candidates = [
            ['schedule Elo', ratings], ['quarter playoff move', partial],
            ['quarter shared move', corroborated], ['market-fitted Elo', fit.ratings],
        ];
        for (const [method, startingRatings] of candidates) {
            const paths = collectPaths(sim.runSimulation, teams, games, odds, startingRatings, runs, seed);
            for (const g of missing) {
                score('games without either price', method, homeOdds(paths.gamesById.get(g.id), weights), outcomes.get(g.id));
            }
            for (const team of teams) {
                const market = targets.get(team.name);
                if (market === undefined) continue;
                if (!seeds[team.id]) throw Error('Missing final seed for ' + team.id);
                const y = Number(seeds[team.id] <= 7);
                const teamSeeds = paths.seeds.get(team.id);
                const probability = seedOdds(teamSeeds, weights).playoff;
                if (method === 'schedule Elo') baseGaps.set(team.id, Math.abs(probability - market) * 100);
                const fixture = fixtures.get(team.id);
                let picked;
                if (fixture) {
                    const branch = condition(weights, [[paths.gamesById.get(fixture), outcomes.get(fixture)]]);
                    if (!branch) throw Error('No sampled paths for observed outcome');
                    picked = seedOdds(teamSeeds, branch).playoff;
                }
                for (const threshold of [0, 10, 20]) {
                    if (baseGaps.get(team.id) + 1e-10 < threshold) continue;
                    const scope = 'gap >= ' + threshold + ' pp';
                    score(scope, method, probability, y);
                    score(scope + ' price agreement', method, probability, market);
                    if (method === 'schedule Elo') score(scope, 'playoff market', market, y);
                    if (picked !== undefined) score(scope + ' after one pick', method, picked, y);
                }
            }
        }
    }
});
console.table(Array.from(totals, ([label, r]) => {
    const mse = r.squaredError / r.count;
    const isGap = label.includes('price agreement');
    return { forecast: label, count: r.count, metric: isGap ? 'RMSE (pp)' : 'Brier', value: isGap
        ? Number((100 * Math.sqrt(mse)).toFixed(2)) : Number(mse.toFixed(4)) };
}));
