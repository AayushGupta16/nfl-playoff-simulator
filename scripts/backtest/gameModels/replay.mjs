// Evaluate the locked game model through the standings engine and actual same-week picks.
import { readFileSync, writeFileSync } from 'node:fs';
import { fitMatchupRatings } from './ratings.mjs';
import withSimulator from '../../with-simulator.cjs';
import { collectPaths, condition, homeOdds, seedOdds } from '../seasonWeights.mjs';

const data = new URL('../data/', import.meta.url);
const original = new URL('../../../.backtest-results/game-models/', import.meta.url);
const deep = process.argv.includes('--deep');
const out = deep ? new URL('../deep/', original) : original;
const read = (dir, name) => JSON.parse(readFileSync(new URL(name + '.json', dir)));
const { selected } = read(out, 'game-scores');
const { espn_weight: espnWeight } = read(original, 'game-scores');
const published = deep ? read(data, 'nfelo-asof') : [];
const publishedRatings = deep ? read(data, 'nfelo-ratings-asof') : [];
const bookArchive = deep ? read(data, 'sportsbook-asof') : [];
function implied(line) {
    return line < 0 ? -line / (100 - line) : 100 / (100 + line);
}

const forecasts = read(out, 'forecasts');
const labels = read(data, 'seeds');
const archive = read(data, '2025-quotes');
const espn = read(data, 'espn-pregame-fpi');
const runs = 6000;
const args = process.argv.slice(2).filter((arg) => arg !== '--deep');
const years = args.length ? args.map(Number) : [2021, 2022, 2023, 2024, 2025];
await withSimulator(async (load) => {
    const lib = Object.assign(
        {},
        ...(await Promise.all(
            [
                'simulation/monteCarlo',
                'services/eloService',
                'services/kalshiService',
                '../scripts/backtest/replay'
            ].map(load)
        ))
    );
    for (const year of years) {
        const rows = read(data, year);
        const outcomes = new Map(
            rows.map(([w, , h, a, hp, ap]) => [w + '-' + a + '-' + h, hp === ap ? 2 : Number(hp > ap)])
        );
        const espnBeforeKickoff = new Map(
            espn.filter((r) => r[0] === year).map((r) => [r[1] + '-' + r[2], r[3]])
        );
        const result = [];
        for (let week = 1; week <= 18; week++) {
            const cutoff = lib.weeklyCutoff(rows, week);
            const { teams, games } = lib.snapshot(year, rows, cutoff);
            const quoted = lib.matchGameOdds(
                games,
                lib.asOfQuotes(year === 2025 ? archive : [], week, cutoff)
            );
            const elos = lib.createBaselineEloMap(teams, games);
            const model = new Map(
                forecasts
                    .filter((r) => r[0] === year && r[1] === week)
                    .map((r) => [r[2] + '-' + r[4] + '-' + r[3], r[6][selected]])
            );
            const datedFpi = new Map(
                espn
                    .filter((r) => r[0] === year && Date.parse(r[4]) <= cutoff)
                    .map((r) => [r[1] + '-' + r[2], r[3]])
            );
            const fixture = games
                .filter((g) => g.week === week && !g.isFinished && outcomes.has(g.id))
                .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
            const moneylines = new Map(
                bookArchive
                    .filter((r) => r[0] === year && r[1] === week && Date.parse(r[7]) <= cutoff)
                    .map((r) => [
                        r[2] + '-' + r[4] + '-' + r[3],
                        implied(r[5]) / (implied(r[5]) + implied(r[6]))
                    ])
            );
            const publicOdds = new Map(
                published
                    .filter((r) => r[0] === year && r[1] === week && Date.parse(r[5]) <= cutoff)
                    .map((r) => [week + '-' + r[3] + '-' + r[2], r[4]])
            );
            const publicTeams = publishedRatings.find(
                (r) => r[0] === year && r[1] === week && Date.parse(r[2]) <= cutoff
            )?.[4];
            const methods = deep
                ? [
                      'Current',
                      'Full schedule',
                      'Adjusted ratings',
                      'nfelo weekly',
                      'nfelo team strengths',
                      'Books then Elo',
                      'Books then deep'
                  ]
                : ['Current', 'Full schedule', 'Next slate', 'Adjusted ratings', 'Quote-adjusted ratings'];
            for (const method of methods) {
                const usesPublic = method === 'nfelo weekly' || method === 'nfelo team strengths';
                const fallback = usesPublic ? publicOdds : method.startsWith('Books then') ? moneylines : [];
                const odds = new Map([...fallback, ...quoted]);
                if (method === 'Full schedule' || method === 'Next slate' || method === 'Books then deep') {
                    for (const g of games.filter((g) => !g.isFinished)) {
                        if (odds.has(g.id) || (method === 'Next slate' && g.week !== week)) continue;
                        const p = model.get(g.id);
                        if (p !== undefined) odds.set(g.id, p);
                        else if (g.id !== '17-BUF-CIN' || year !== 2022)
                            throw Error('Missing forecast ' + g.id);
                    }
                }
                const seed = year * 100 + week;
                const adjust = method === 'Adjusted ratings' || method === 'Quote-adjusted ratings';
                let startingRatings = adjust
                    ? fitMatchupRatings(
                          lib,
                          games,
                          elos,
                          quoted,
                          method === 'Adjusted ratings' ? model : new Map()
                      )
                    : elos;
                if (method === 'nfelo team strengths' && publicTeams) {
                    // The published weekly forecast carries its QB adjustment. For later games, start from base team strength.
                    startingRatings = new Map(teams.map((t) => [t.id, publicTeams[t.id][0]]));
                }
                const paths = collectPaths(
                    lib.runSimulation,
                    teams,
                    games,
                    odds,
                    startingRatings,
                    runs,
                    seed
                );
                const weights = new Float64Array(runs).fill(1);
                const base = condition(weights);
                const stats = {};
                function score(key, p, y) {
                    if (!Number.isFinite(p)) throw Error('Invalid probability');
                    const totals = (stats[key] ??= [0, 0]);
                    totals[0] += (p - y) ** 2;
                    totals[1]++;
                }
                function teamScore(key, id, w) {
                    const p = seedOdds(paths.seeds.get(id), w),
                        s = labels[year][id];
                    if (!s) throw Error('Missing final seed');
                    score(key + '.playoff', p.playoff, Number(s <= 7));
                    score(key + '.division', p.division, Number(s <= 4));
                    score(key + '.bye', p.bye, Number(s === 1));
                }
                for (const t of teams) teamScore('base', t.id, base);
                for (const g of games.filter((g) => !g.isFinished)) {
                    const y = outcomes.get(g.id);
                    if (y === 2 || y === undefined) continue;
                    const p = homeOdds(paths.gamesById.get(g.id), base);
                    if (!quoted.has(g.id)) score('unpriced', p, y);
                    if (moneylines.has(g.id)) {
                        const price = moneylines.get(g.id);
                        score('deepOnBook', model.get(g.id), y);
                        score('book', price, y);
                        if (!quoted.has(g.id)) {
                            score('bookWithoutQuote', price, y);
                            score('simOnBookWithoutQuote', p, y);
                        }
                        if (quoted.has(g.id)) {
                            score('matchedKalshi', quoted.get(g.id), y);
                            score('matchedBook', price, y);
                        }
                        if (g.week === week) {
                            score('bookNext', price, y);
                            score('deepOnBookNext', model.get(g.id), y);
                        }
                    }
                    if (g.week !== week) continue;
                    score('thisWeek', p, y);
                    if (quoted.has(g.id)) {
                        const line = quoted.get(g.id),
                            projected = model.get(g.id);
                        score('quoteOnly', line, y);
                        score('blendQuote', 0.75 * line + 0.25 * projected, y);
                        score('modelOnQuoted', projected, y);
                        if (publicOdds.has(g.id)) {
                            score('matchedPublicQuote', line, y);
                            score('publicOnQuoted', publicOdds.get(g.id), y);
                            score('deepOnQuoted', projected, y);
                        }
                        const fpi = espnBeforeKickoff.get(week + '-' + g.homeTeamId);
                        if (fpi !== undefined) {
                            const fallback = (1 - espnWeight) * projected + espnWeight * fpi;
                            score('both.quote', line, y);
                            score('both.fpi', fpi, y);
                            score('both.learned', projected, y);
                            score('both.fallback', fallback, y);
                            score('both.all', 0.75 * line + 0.25 * fallback, y);
                        }
                    }
                }
                fixture.forEach((g, i) => {
                    for (const picks of [[g], [g, fixture[(i + 1) % fixture.length]]]) {
                        if (picks.some((p) => outcomes.get(p.id) === 2)) continue;
                        const w = condition(
                            weights,
                            picks.map((p) => [paths.gamesById.get(p.id), outcomes.get(p.id)])
                        );
                        if (!w) throw Error('Empty branch');
                        for (const id of [g.homeTeamId, g.awayTeamId]) {
                            teamScore('pick' + picks.length, id, w);
                            if (picks.length === 1) teamScore('beforePick', id, base);
                        }
                    }
                });
                // Clamp two actual results for the same club, exactly as the site's pick handler does.
                // Use the home club from the first scheduled fixture and its next game with an outcome.
                const first = fixture[0];
                const club = first.homeTeamId;
                const next = games
                    .filter(
                        (g) =>
                            g.week > week && outcomes.has(g.id) && [g.homeTeamId, g.awayTeamId].includes(club)
                    )
                    .sort((a, b) => a.date.localeCompare(b.date))[0];
                if (next) {
                    const picks = new Map(
                        [first, next].map((g) => {
                            const y = outcomes.get(g.id);
                            return [g.id, y === 2 ? 'TIE' : y === 1 ? g.homeTeamId : g.awayTeamId];
                        })
                    );
                    const after = lib.runSimulation(
                        teams,
                        games,
                        3000,
                        odds,
                        startingRatings,
                        picks,
                        {},
                        seed
                    );
                    const team = after.teamResults.find((t) => t.teamId === club);
                    const s = labels[year][club];
                    score('clubPair.playoff', team.playoffProb, Number(s <= 7));
                    score('clubPair.division', team.divisionProb, Number(s <= 4));
                }
                result.push({
                    year,
                    week,
                    method,
                    stats,
                    fpiAtCutoff: fixture.filter((g) => datedFpi.has(week + '-' + g.homeTeamId)).length
                });
            }
        }
        writeFileSync(new URL('season-' + year + '.json', out), JSON.stringify(result));
        console.log('Replayed', year);
    }
});
