import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import withSimulator from '../with-simulator.cjs';
import { collectPaths, marketFeatures, fitWeights, applyFit, effectiveSize, condition, seedOdds, homeOdds } from './seasonWeights.mjs';

const json = name => JSON.parse(readFileSync(new URL('data/' + name + '.json', import.meta.url)));
const runs = Number(process.env.NFL_WEIGHT_RUNS ?? 20000);
const seedOffset = Number(process.env.NFL_WEIGHT_SEED ?? 0);
if (!Number.isSafeInteger(runs) || runs < 100 || !Number.isSafeInteger(seedOffset)) throw new Error('Invalid simulation settings');

const output = new URL('../../.backtest-results/season-weights/' + runs + '-' + seedOffset + '/', import.meta.url);
mkdirSync(output, { recursive: true });

function forecasts({ runSimulation, createBaselineEloMap }, season, quoted, targets, seed) {
    const { teams, games } = season;
    const ratings = createBaselineEloMap(teams, games);
    const flatOdds = new Map(games.filter(g => !g.isFinished).map(g => [g.id, quoted.get(g.id) ?? 0.5]));
    const sample = (odds, draw) => collectPaths(runSimulation, teams, games, odds, ratings, runs, draw);
    const unit = new Float64Array(runs).fill(1);
    function fitModel(odds) {
        const training = sample(odds, ~seed);
        const fit = fitWeights(runs, marketFeatures(training, targets));
        const paths = sample(odds, seed);
        const weights = applyFit(runs, marketFeatures(paths, targets), fit);
        return { paths, weights, scale: fit.scale };
    }
    const flat = fitModel(flatOdds);
    const current = fitModel(quoted);
    return { scales: { flat: flat.scale, elo: current.scale }, models: [
        { name: 'Elo only', paths: sample(new Map(), seed), weights: unit },
        { name: 'Current', paths: current.paths, weights: unit },
        { name: 'Market + 50/50', paths: flat.paths, weights: unit },
        { name: 'Market weighted', ...flat },
        { name: 'Weighted Elo', ...current },
    ] };
}

function markets(teams, quoted, playoffs, divisions) {
    const targets = Array.from(quoted, ([id, price]) => ({ kind: 'game', id, price }));
    for (const t of teams) {
        if (playoffs.has(t.name)) targets.push({ kind: 'playoff', id: t.id, price: playoffs.get(t.name) });
        if (divisions.has(t.id)) targets.push({ kind: 'division', id: t.id, price: divisions.get(t.id) });
    }
    return targets;
}

function historicalWeek(lib, week, rows, archive, labels) {
    const cutoff = lib.weeklyCutoff(rows, week);
    const season = lib.snapshot(2025, rows, cutoff);
    const { teams, games } = season;
    const quotes = lib.asOfQuotes(archive, week, cutoff);
    const quoted = lib.matchGameOdds(games, quotes);
    const targets = markets(teams, quoted, lib.matchPlayoffOdds(2025, quotes), lib.divisionTargets2025(quotes));
    const { scales, models } = forecasts(lib, season, quoted, targets, 202500 + week + seedOffset);
    const weekGames = games.filter(g => g.week === week).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const observed = new Map(rows.map(([w, , home, away, hp, ap]) => [w + '-' + away + '-' + home, hp === ap ? 2 : Number(hp > ap)]));
    const scored = [], diagnostics = [];
    for (const { name, paths, weights } of models) {
        const base = condition(weights);
        const prior = new Map(teams.map(t => [t.id, seedOdds(paths.seeds.get(t.id), base)]));
        const sums = {};
        function score(key, prediction, actual) {
            if (!Number.isFinite(prediction) || !Number.isFinite(actual)) throw new Error('Invalid forecast for ' + key);
            const group = sums[key] ??= [0, 0];
            group[0] += (prediction - actual) ** 2;
            group[1]++;
        }
        function teamScores(key, id, odds) {
            const seed = labels[id];
            if (!seed) throw new Error('Missing final seed for ' + id);
            score(key + '.playoff', odds.playoff, Number(seed <= 7));
            score(key + '.division', odds.division, Number(seed <= 4));
            score(key + '.bye', odds.bye, Number(seed === 1));
        }
        for (const [id, odds] of prior) teamScores('base', id, odds);
        for (const g of games.filter(g => !g.isFinished)) {
            const actual = observed.get(g.id);
            if (actual === 2) continue;
            const p = homeOdds(paths.gamesById.get(g.id), base);
            if (!quoted.has(g.id)) score('unquoted.home', p, actual);
            if (g.week === week) score('thisWeek.home', p, actual);
        }
        for (const { kind, id, price } of targets) {
            const p = kind === 'game' ? homeOdds(paths.gamesById.get(id), base) : prior.get(id)[kind];
            score('marketGap.' + kind, p, price);
        }

        const minEss = { one: Infinity, two: Infinity };
        // Pick each scheduled game in turn. A second pick is the next game by kickoff,
        // wrapping around the slate. Pairing uses the schedule alone.
        weekGames.forEach((game, index) => {
            const adjacent = weekGames[(index + 1) % weekGames.length];
            for (const [key, selected] of [['one', [game]], ['two', [game, adjacent]]]) {
                if (selected.some(g => observed.get(g.id) === 2)) continue;
                const picks = selected.map(g => [paths.gamesById.get(g.id), observed.get(g.id)]);
                const conditional = condition(weights, picks);
                if (!conditional) throw new Error('No matching paths for ' + game.id + ' ' + key);
                minEss[key] = Math.min(minEss[key], effectiveSize(conditional));
                for (const id of [game.homeTeamId, game.awayTeamId]) {
                    teamScores(key, id, seedOdds(paths.seeds.get(id), conditional));
                    teamScores(key + 'Before', id, prior.get(id));
                }
            }
        });
        scored.push({ name, sums });
        diagnostics.push({ name, ess: effectiveSize(weights), minEss });
    }
    return { week, runs, seedOffset, scales, scored, diagnostics };
}

await withSimulator(async load => {
    const lib = Object.assign({}, ...await Promise.all(['simulation/monteCarlo', 'services/eloService',
        'services/kalshiService', 'services/nflTeams', '../scripts/backtest/replay'].map(load)));
    if (process.argv[2] === '--snapshot') {
        const input = json(process.argv[3] ?? '2026-week14-markets');
        const { season, stamp } = input;
        const raw = input.quotes.map(([ticker, yes_bid_dollars, yes_ask_dollars, last_price_dollars]) =>
            ({ ticker, event_ticker: ticker.slice(0, ticker.lastIndexOf('-')), yes_bid_dollars, yes_ask_dollars, last_price_dollars }));
        const prices = new Map(raw.map(quote => [quote.ticker, lib.marketProbability(quote, false)]));
        const quoted = lib.matchGameOdds(season.games, raw);
        const targets = markets(season.teams, quoted, lib.matchPlayoffOdds(season.seasonYear, raw), new Map());
        const start = String(season.seasonYear).slice(-2), end = String(season.seasonYear + 1).slice(-2);
        for (const team of season.teams) {
            const conf = team.conference;
            function add(kind, event, seed) {
                for (const code of lib.marketCodes(lib.nflTeams[team.abbreviation].marketCode)) {
                    const price = prices.get(event + '-' + code);
                    if (price !== undefined) { targets.push({ kind, id: team.id, seed, price }); break; }
                }
            }
            add('division', 'KXNFL' + conf + team.division.toUpperCase() + '-' + end);
            add('seed', 'KXNFL1SEED-' + conf + start, 1);
            for (let seed = 2; seed <= 7; seed++) add('seed', 'KXNFLSEED-' + end + conf + seed, seed);
        }
        const { scales, models } = forecasts(lib, season, quoted, targets, 202614 + seedOffset);
        const cle = season.teams.find(t => t.abbreviation === 'CLE');
        const next = season.games.filter(g => !g.isFinished && [g.homeTeamId, g.awayTeamId].includes(cle.id))
            .sort((a, b) => a.date.localeCompare(b.date));
        const game = next[0], second = next[1];
        const results = {}, gameOdds = {};
        for (const { name, paths, weights } of models) {
            const column = g => paths.gamesById.get(g.id);
            const win = g => Number(g.homeTeamId === cle.id);
            const cases = { baseline: [], win: [[column(game), win(game)]], loss: [[column(game), 1 - win(game)]],
                winBoth: [[column(game), win(game)], [column(second), win(second)]] };
            const base = condition(weights);
            gameOdds[name] = next.map(g => {
                const home = homeOdds(column(g), base);
                return win(g) ? home : 1 - home;
            });
            results[name] = {};
            for (const [label, picks] of Object.entries(cases)) {
                const kept = condition(weights, picks);
                results[name][label] = kept && { ...seedOdds(paths.seeds.get(cle.id), kept), ess: effectiveSize(kept) };
            }
        }
        console.log(JSON.stringify({ stamp, runs, seedOffset, scales, games: next.map(g => [g.week, g.awayTeamName, g.homeTeamName, quoted.has(g.id)]), gameOdds,
            coverage: Object.fromEntries(['game', 'playoff', 'division', 'seed'].map(k => [k, targets.filter(t => t.kind === k).length])),
            targets: targets.filter(t => t.id === cle.id && t.kind !== 'game'), results }, null, 2));
        return;
    }
    const rows = json(2025), archive = json('2025-quotes'), labels = json('seeds')[2025];
    const weeks = process.argv.slice(2).map(Number);
    if (weeks.some(w => !Number.isInteger(w) || w < 1 || w > 18)) throw new Error('Weeks must be 1 to 18');
    for (const week of weeks.length ? weeks : Array.from({ length: 18 }, (_, i) => i + 1)) {
        const result = historicalWeek(lib, week, rows, archive, labels);
        writeFileSync(new URL('week-' + week + '.json', output), JSON.stringify(result));
        console.log('Evaluated week', week, 'with', runs, 'paths per sample');
    }
});
