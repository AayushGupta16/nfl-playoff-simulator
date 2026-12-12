import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const here = new URL('./', import.meta.url);
const json = name => JSON.parse(readFileSync(new URL('data/' + name + '.json', here), 'utf8'));
const simulations = Number(process.env.NFL_BACKTEST_RUNS ?? 3000);
const years = [2021, 2022, 2023, 2024, 2025];
if (!Number.isSafeInteger(simulations) || simulations < 1) throw new Error('Invalid NFL_BACKTEST_RUNS');

async function evaluate(year) {
    const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
    try {
        const load = path => vite.ssrLoadModule('/' + path + '.ts');
        const [{ snapshot, weeklyCutoff, asOfQuotes, divisionTargets2025 }, { createBaselineEloMap, gameOddsForDisplay },
            { matchGameOdds, matchPlayoffOdds }, { runSimulation }, { calibrateRatings }, { seededRandom }] = await Promise.all([
            'scripts/backtest/replay', 'src/services/eloService', 'src/services/kalshiService',
            'src/simulation/monteCarlo', 'src/simulation/calibration', 'src/utils/seededRandom',
        ].map(load));
        const rows = json(year);
        const labels = json('seeds')[year];
        const quotes = year === 2025 ? json('2025-quotes') : [];
        const teamRows = [], gameRows = [], coverage = [], scenarios = [];
        for (let week = 1; week <= 18; week++) {
            const cutoff = weeklyCutoff(rows, week);
            const { teams, games } = snapshot(year, rows, cutoff);
            const prior = createBaselineEloMap(teams, games);
            const market = asOfQuotes(quotes, week, cutoff);
            const gameMarkets = matchGameOdds(games, market);
            const targets = matchPlayoffOdds(year, market);
            const divisions = divisionTargets2025(market);
            const firstGame = games.filter(g => g.week === week && !g.isFinished)
                .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id))[0];
            const actual = rows.find(([w, , h, a]) => w === week && h === firstGame.homeTeamId && a === firstGame.awayTeamId);
            if (!actual) throw new Error('Missing observed outcome for ' + firstGame.id);
            const [, , home, away, homeScore, awayScore] = actual;
            const winner = homeScore === awayScore ? 'TIE' : homeScore > awayScore ? home : away;
            const seed = year * 100 + week;
            if (year === 2025) coverage.push([year, week, gameMarkets.size, targets.size, divisions.size]);
            const divisionFit = divisions.size ? calibrateRatings(teams, games, gameMarkets, prior, divisions, seededRandom(~seed), 'divisionProb').ratings : prior;
            for (const model of year === 2025 ? ['baseline', 'elo', 'game-prices', 'playoff-fit', 'division-fit', 'division-quarter'] : ['baseline', 'elo']) {
                let ratings = prior;
                let odds = new Map();
                if (model === 'baseline') odds = new Map(games.filter(g => !g.isFinished).map(g => [g.id, 0.5]));
                if (['game-prices', 'playoff-fit', 'division-fit', 'division-quarter'].includes(model)) {
                    odds = gameMarkets;
                    if (model === 'division-fit') ratings = divisionFit;
                    if (model === 'division-quarter') ratings = new Map(teams.map(({ id }) => {
                        const elo = prior.get(id);
                        return [id, elo + (divisionFit.get(id) - elo) * 0.25];
                    }));
                    if (model === 'playoff-fit' && targets.size) ratings = calibrateRatings(teams, games, odds, prior, targets, seededRandom(~seed)).ratings;
                }
                const { teamResults } = runSimulation(teams, games, simulations, odds, ratings, new Map(), {}, seededRandom(seed));
                for (const t of teamResults) {
                    const s = labels[t.teamId];
                    if (!s) throw new Error('Missing seed for ' + t.teamId);
                    teamRows.push([year, week, model, t.teamId, s, t.playoffProb, t.divisionProb, t.wildcardProb, t.firstSeedProb]);
                }
                // Reveal only the outcome of the first scheduled game. Keep the pregame
                // ratings, markets and every other game exactly as of the weekly cutoff.
                if (['elo', 'game-prices', 'division-fit', 'division-quarter'].includes(model)) {
                    const forecast = picks => runSimulation(teams, games, simulations, odds, ratings, picks, {}, seed).teamResults;
                    const before = forecast(new Map());
                    const after = forecast(new Map([[firstGame.id, winner]]));
                    for (const id of [firstGame.homeTeamId, firstGame.awayTeamId]) {
                        const base = before.find(t => t.teamId === id), picked = after.find(t => t.teamId === id);
                        scenarios.push([year, week, model, firstGame.id, id, winner, labels[id],
                            base.playoffProb, picked.playoffProb, base.divisionProb, picked.divisionProb, base.firstSeedProb, picked.firstSeedProb]);
                    }
                }
                const display = gameOddsForDisplay(games, ratings, odds);
                for (const [w, , home, away, hp, ap] of rows) {
                    if (w !== week || hp === ap) continue;
                    const probability = display.get(`${w}-${away}-${home}`);
                    if (!Number.isFinite(probability)) throw new Error('Missing pregame probability');
                    gameRows.push([year, week, model, home, away, Number(hp > ap), probability]);
                }
            }
        }
        return { teamRows, gameRows, coverage, scenarios };
    } finally {
        await vite.close();
    }
}

const results = [];
for (const year of years) {
    results.push(await evaluate(year));
    console.log('Evaluated season', year);
}
const out = new URL('../../.backtest-results/', here);
mkdirSync(out, { recursive: true });
const collect = key => results.flatMap(r => r[key]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const teams = collect('teamRows'), games = collect('gameRows'), coverage = collect('coverage'), scenarios = collect('scenarios');
for (const [file, header, rows] of [
    ['teams', 'year,week,model,team,final_seed,playoff,division,wildcard,bye', teams],
    ['games', 'year,week,model,home,away,home_won,probability', games],
    ['coverage', 'year,week,matched_game_markets,matched_playoff_markets,matched_division_markets', coverage],
    ['scenarios', 'year,week,model,game,team,picked_winner,final_seed,base_playoff,picked_playoff,base_division,picked_division,base_bye,picked_bye', scenarios],
]) writeFileSync(new URL(file + '.csv', out), [header, ...rows.map(row => row.join(','))].join('\n') + '\n');
const { report } = await import('./report.mjs');
const summary = report(teams, games, coverage, simulations, scenarios);
writeFileSync(new URL('report.md', out), summary);
console.log(summary);
