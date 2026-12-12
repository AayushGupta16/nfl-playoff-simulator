import type { Game, Team } from '../types';
import { balanceConference, fitColumns, type MarketColumn, type MarketFit } from './marketWeights';
import { runBaseSimulation } from './baseSimulation';

export const FORECAST_COUNT = 10_000;

function sample(...args: Parameters<typeof runBaseSimulation>) {
    const [teams, games, count, odds, ratings, picks, config, random, observer] = args;
    const remaining = games.filter(g => !g.isFinished);
    const outcomes = remaining.map(() => new Uint8Array(count));
    const seeds = new Map(teams.map(t => [t.id, new Uint8Array(count)]));
    const logWeights = new Float64Array(count);
    let row = 0;
    const raw = runBaseSimulation(teams, games, count, odds, ratings, picks, config, random, (results, afc, nfc, logPickProbability) => {
        for (const field of [afc, nfc]) {
            field.winners.forEach((t, i) => { seeds.get(t.id)![row] = 1 + i; });
            field.wildcards.forEach((t, i) => { seeds.get(t.id)![row] = 5 + i; });
        }
        for (let j = 0; j < remaining.length; j++) {
            const outcome = results.get(remaining[j].id);
            outcomes[j][row] = outcome === 'TIE' ? 2 : Number(outcome === remaining[j].homeTeamId);
        }
        logWeights[row++] = logPickProbability;
        observer?.(results, afc, nfc, logPickProbability);
    });
    return { raw, seeds, remaining, outcomes, logWeights };
}

export function fitPlayoffMarkets(teams: Team[], games: Game[], odds: Map<string, number>,
    ratings: Map<string, number>, targets: Map<string, number>, seed: number, count = FORECAST_COUNT): MarketFit {
    const fit: MarketFit = { ratings: new Map(ratings), playoff: new Map(), games: new Map() };
    if (!targets.size || !games.some(g => !g.isFinished)) return fit;
    // Move the sampling distribution closer to the targets so that ordinary paths
    // carry useful weight even early in the season, when score-based Elos are similar.
    const adjustable = new Set(games.filter(g => !g.isFinished && !odds.has(g.id))
        .flatMap(g => [g.homeTeamId, g.awayTeamId]));
    for (let pass = 0; pass < 3 && adjustable.size; pass++) {
        const trial = runBaseSimulation(teams, games, Math.min(count, 1200), odds, fit.ratings, new Map(), {}, ~seed + pass);
        const shifts = trial.teamResults.flatMap(t => {
            const target = targets.get(t.teamName) ?? targets.get(t.teamId);
            return target === undefined || !adjustable.has(t.teamId) ? [] : [{ id: t.teamId, gap: target - t.playoffProb }];
        });
        if (!shifts.length || shifts.reduce((sum, s) => sum + Math.abs(s.gap), 0) / shifts.length < 0.035) break;
        for (const { id, gap } of shifts) {
            fit.ratings.set(id, fit.ratings.get(id)! + Math.max(-75, Math.min(75, 280 * gap)));
        }
    }
    const draws = sample(teams, games, count, odds, fit.ratings, new Map(), {}, seed);
    const columns: MarketColumn[] = [];
    const entries: [Map<string, number>, string][] = [];
    for (const conference of new Set(teams.map(t => t.conference))) {
        const clubs = teams.filter(t => t.conference === conference);
        const qualifiers = clubs.map(t => draws.seeds.get(t.id)!.map(s => Number(s > 0)));
        const prices = clubs.map(t => targets.get(t.name) ?? targets.get(t.id));
        const bounds = qualifiers.map((q): [number, number] => [q.includes(0) ? 0 : 1, q.includes(1) ? 1 : 0]);
        const berths = qualifiers.reduce((n, q) => n + q[0], 0);
        const adjusted = balanceConference(prices, bounds, berths);
        adjusted.forEach((target, i) => {
            if (target === undefined || bounds[i][0] === bounds[i][1]) return;
            columns.push({ values: qualifiers[i], target, tieValue: 0 });
            entries.push([fit.playoff, clubs[i].id]);
        });
    }
    if (!columns.length) return fit;
    draws.remaining.forEach((g, i) => {
        const target = odds.get(g.id);
        if (target === undefined) return;
        // Target E[home win + quote * tie] = quote, which preserves the decisive win price.
        columns.push({ values: draws.outcomes[i], target, tieValue: target });
        entries.push([fit.games, g.id]);
    });
    const coefficients = fitColumns(columns, count);
    entries.forEach(([map, id], i) => map.set(id, coefficients[i]));
    return fit;
}

export function attachMarketFit(teams: Team[], games: Game[], fit: MarketFit) {
    return {
        elos: fit.ratings,
        teams: teams.map(t => ({ ...t, playoffLogWeight: fit.playoff.get(t.id) ?? 0 })),
        games: games.map(g => ({ ...g, marketLogWeight: fit.games.get(g.id) ?? 0 })),
    };
}

export function weightedForecast(...args: Parameters<typeof runBaseSimulation>) {
    const [teams, , count, odds] = args;
    const { raw, seeds, remaining, outcomes, logWeights } = sample(...args);
    for (const t of teams) {
        if (!t.playoffLogWeight) continue;
        const column = seeds.get(t.id)!;
        for (let i = 0; i < count; i++) if (column[i]) logWeights[i] += t.playoffLogWeight;
    }
    remaining.forEach((g, j) => {
        const quote = odds.get(g.id);
        if (!g.marketLogWeight || quote === undefined) return;
        const column = outcomes[j], tie = quote * g.marketLogWeight;
        for (let i = 0; i < count; i++) {
            if (column[i] === 1) logWeights[i] += g.marketLogWeight;
            if (column[i] === 2) logWeights[i] += tie;
        }
    });
    let max = -Infinity;
    for (const w of logWeights) max = Math.max(max, w);
    const weights = logWeights.map(w => Math.exp(w - max));
    const total = weights.reduce((a, b) => a + b, 0);
    for (const result of raw.teamResults) {
        const column = seeds.get(result.teamId)!;
        let playoff = 0, wildcard = 0, division = 0, bye = 0;
        for (let i = 0; i < count; i++) {
            const seed = column[i];
            if (!seed) continue;
            playoff += weights[i];
            if (seed <= 4) division += weights[i];
            else wildcard += weights[i];
            if (seed === 1) bye += weights[i];
        }
        result.playoffProb = playoff / total;
        result.divisionProb = division / total;
        result.wildcardProb = wildcard / total;
        result.firstSeedProb = bye / total;
    }
    raw.teamResults.sort((a, b) => b.playoffProb - a.playoffProb);
    remaining.forEach((g, j) => {
        let home = 0, away = 0;
        const column = outcomes[j];
        for (let i = 0; i < count; i++) {
            if (column[i] === 1) home += weights[i];
            if (column[i] === 0) away += weights[i];
        }
        if (home + away > 0) raw.simulatedOdds.set(g.id, home / (home + away));
    });
    return { ...raw, logWeightSum: max + Math.log(total) };
}
