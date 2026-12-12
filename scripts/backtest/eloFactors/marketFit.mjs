// Inspect baseline market agreement and verify the learned weights on independent paths.
import { readFileSync } from 'node:fs';
import withSimulator from '../../with-simulator.cjs';

const read = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
await withSimulator(async load => {
    const [market, schedule, elo, sim, fit, replay] = await Promise.all([
        'services/kalshiService', 'services/scheduleAdjustment', 'services/eloService',
        'simulation/monteCarlo', 'simulation/marketForecast', '../scripts/backtest/replay',
    ].map(load));

    function conferenceLimits(teams, targets) {
        return ['AFC', 'NFC'].map(conference => {
            const clubs = teams.filter(t => t.conference === conference);
            const prices = clubs.map(t => targets.get(t.name)).filter(p => p !== undefined);
            const sum = prices.reduce((a, b) => a + b, 0);
            const missing = clubs.length - prices.length;
            const minimumTotalGap = 100 * Math.max(0, sum - 7, 7 - sum - missing);
            return { conference, quotes: prices.length, sumPP: +(sum * 100).toFixed(3),
                minTotalPP: +minimumTotalGap.toFixed(3), minWorstPP: +(minimumTotalGap / (prices.length || 1)).toFixed(3) };
        });
    }

    // Any reweighting on these draws pays for the discrepancies at sampled endpoints.
    // The remaining quoted and unquoted teams must still fill exactly seven berths.
    function sampleGapFloor(teams, results, targets) {
        const byId = new Map(results.map(t => [t.teamId, t]));
        let gap = 0;
        for (const conference of ['AFC', 'NFC']) {
            let quoted = 0, freeMin = 0, freeMax = 0;
            for (const t of teams.filter(t => t.conference === conference)) {
                const r = byId.get(t.id);
                const low = Number(r.madePlayoffs === r.totalSimulations), high = Number(r.madePlayoffs > 0);
                const p = targets.get(t.name);
                if (p === undefined) {
                    freeMin += low;
                    freeMax += high;
                } else {
                    const feasible = Math.min(high, Math.max(low, p));
                    quoted += feasible;
                    gap += Math.abs(feasible - p);
                }
            }
            gap += Math.max(0, quoted + freeMin - 7, 7 - freeMax - quoted);
        }
        return +(gap * 100).toFixed(3);
    }

    function evaluate(season, quotes, label) {
        const { teams, seasonYear } = season;
        const games = schedule.withScheduleAdjustments(seasonYear, teams, season.games);
        const odds = market.matchGameOdds(games, quotes);
        const targets = market.matchPlayoffOdds(seasonYear, quotes);
        const limits = conferenceLimits(teams, targets);
        if (process.argv.includes('--bounds-only')) {
            console.log(JSON.stringify({ label, limits }));
            return;
        }
        const ratings = elo.createBaselineEloMap(teams, games);
        const weights = fit.fitPlayoffMarkets(teams, games, odds, ratings, targets, seasonYear);
        const calibrated = fit.attachMarketFit(teams, games, weights);
        if (label === '2026-14' && process.argv.includes('--picks')) {
            const browns = teams.find(t => t.name === 'Cleveland Browns').id;
            const atlanta = games.find(g => !g.isFinished && [g.homeTeamId, g.awayTeamId].includes(browns)
                && [g.homeTeamName, g.awayTeamName].includes('Atlanta Falcons'));
            for (const winner of [atlanta.homeTeamId, atlanta.awayTeamId]) {
                const picks = new Map([[atlanta.id, winner]]);
                const result = sim.runSimulation(calibrated.teams, calibrated.games, fit.FORECAST_COUNT, odds, calibrated.elos, picks, {}, seasonYear);
                console.log(JSON.stringify({label, name: 'pick', game: atlanta.id, winner, brownsWin: winner === browns,
                    cleveland: result.teamResults.find(t => t.teamId === browns).playoffProb}));
            }
        }
        for (const [name, data, count, seed] of [
            ['before', { teams, games, elos: ratings }, 10000, seasonYear],
            ['fitted', calibrated, 10000, seasonYear],
            ['independent', calibrated, 30000, seasonYear ^ 0x243f6a88],
        ]) {
            const { teamResults, simulatedOdds } = sim.runSimulation(data.teams, data.games, count, odds, data.elos, new Map(), {}, seed);
            const errors = teamResults.filter(t => targets.has(t.teamName)).map(t => ({
                team: t.teamName, p: t.playoffProb, gap: Math.abs(targets.get(t.teamName) - t.playoffProb) * 100,
            })).sort((a, b) => b.gap - a.gap);
            const sum = errors.reduce((s, t) => s + t.gap, 0);
            const gameGap = Math.max(0, ...Array.from(odds, ([id, p]) => 100 * Math.abs(simulatedOdds.get(id) - p)));
            console.log(JSON.stringify({ label, name, quoted: errors.length, total: +sum.toFixed(3),
                avg: +(sum / errors.length).toFixed(3), max: +errors[0].gap.toFixed(3), worst: errors[0].team,
                within1: errors.filter(t => t.gap <= 1 + 1e-8).length, within2: errors.filter(t => t.gap <= 2 + 1e-8).length,
                limits, sampleGapFloorPP: sampleGapFloor(teams, teamResults, targets), maxGameGap: +gameGap.toFixed(3), cleveland: teamResults.find(t => t.teamName === 'Cleveland Browns').playoffProb }));
        }
    }
    const current = read('2026-week14-markets');
    evaluate(current.season, current.quotes.map(([ticker, yes_bid_dollars, yes_ask_dollars, last_price_dollars]) =>
        ({ ticker, yes_bid_dollars, yes_ask_dollars, last_price_dollars, event_ticker: ticker.slice(0, ticker.lastIndexOf('-')) })), '2026-14');
    if (process.argv.includes('--history')) {
        const rows = read('2025'), archive = read('2025-quotes');
        for (let w = 1; w <= 18; w++) {
            const cutoff = replay.weeklyCutoff(rows, w);
            evaluate(replay.snapshot(2025, rows, cutoff), replay.asOfQuotes(archive, w, cutoff), '2025-' + w);
        }
    }
});
