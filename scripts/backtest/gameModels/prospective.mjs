// Freeze each model separately, including where providers disagree. Future finals can score this ledger.
import { readFileSync, writeFileSync } from 'node:fs';
import withSimulator from '../../with-simulator.cjs';
const data = new URL('../data/', import.meta.url);
const out = new URL('../../../.backtest-results/game-models/', import.meta.url);
const read = (dir, name) => JSON.parse(readFileSync(new URL(name + '.json', dir)));
const { season, quotes, stamp } = read(data, '2026-week14-markets');
const { captured, projections } = read(data, '2026-week14-fpi');
const { selected, espn_weight } = read(out, 'game-scores');
const learned = new Map(
    read(out, 'forecasts')
        .filter((r) => r[0] === 2026 && r[1] === 14)
        .map((r) => [r[2] + '-' + r[3] + '-' + r[4], r[6][selected]])
);
const fpi = new Map(
    projections.map(([id, updated, home, away]) => {
        if (Date.parse(updated) > Date.parse(captured) || !(home + away > 0))
            throw Error('Invalid FPI snapshot');
        return [id, home / (home + away)];
    })
);
await withSimulator(async (load) => {
    const [{ matchGameOdds }, { createBaselineEloMap }, { runSimulation }] = await Promise.all(
        ['services/kalshiService', 'services/eloService', 'simulation/monteCarlo'].map(load)
    );
    const raw = quotes.map(([ticker, yes_bid_dollars, yes_ask_dollars, last_price_dollars]) => ({
        ticker,
        event_ticker: ticker.slice(0, ticker.lastIndexOf('-')),
        yes_bid_dollars,
        yes_ask_dollars,
        last_price_dollars
    }));
    const books = matchGameOdds(season.games, raw);
    const ratings = createBaselineEloMap(season.teams, season.games);
    const current = runSimulation(
        season.teams,
        season.games,
        30000,
        books,
        ratings,
        new Map(),
        {},
        202614
    ).simulatedOdds;
    const names = new Map(season.teams.map((t) => [t.id, t.abbreviation]));
    const ledger = [
        'week,game_id,away,home,kickoff,market_as_of,fpi_captured,quoted_home,current_sim_home,learned_home,espn_home,next_slate_blend_home'
    ];
    for (const g of season.games.filter((g) => !g.isFinished)) {
        const h = names.get(g.homeTeamId),
            a = names.get(g.awayTeamId);
        const p = learned.get(g.week + '-' + h + '-' + a);
        if (!Number.isFinite(p) || !current.has(g.id) || Date.parse(g.date) <= Date.parse(captured))
            throw Error('Invalid prospective fixture ' + g.id);
        const espn = fpi.get(g.id);
        const mix =
            g.week === 14 && espn !== undefined ? (1 - espn_weight) * p + espn_weight * espn : undefined;
        const row = [
            g.week,
            g.id,
            a,
            h,
            g.date,
            stamp,
            captured,
            ...[books.get(g.id), current.get(g.id), p, espn, mix].map((v) => v?.toFixed(5) ?? '')
        ];
        ledger.push(row.join(','));
    }
    writeFileSync(new URL('2026-week14-forecasts.csv', out), ledger.join('\n') + '\n');
});
