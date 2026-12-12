// Use the app's fixture matching and point-in-time quote rules for the missing-price subset.
import { readFileSync } from 'node:fs';
import withSimulator from '../../with-simulator.cjs';

const read = (name) => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
const rows = read('2025'), quotes = read('2025-quotes');
await withSimulator(async (load) => {
    const { weeklyCutoff, snapshot, asOfQuotes } = await load('../scripts/backtest/replay');
    const { matchGameOdds } = await load('services/kalshiService');
    const result = [];
    for (let week = 1; week <= 18; week++) {
        const cutoff = weeklyCutoff(rows, week);
        const { games } = snapshot(2025, rows, cutoff);
        const odds = matchGameOdds(games, asOfQuotes(quotes, week, cutoff));
        for (const g of games.filter(g => !g.isFinished && odds.has(g.id))) {
            result.push([2025, week, g.week, g.homeTeamId, g.awayTeamId]);
        }
    }
    process.stdout.write(JSON.stringify(result));
});
