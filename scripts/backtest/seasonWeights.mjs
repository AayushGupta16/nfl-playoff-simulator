// Each column describes the same simulated seasons. Game values are away (0), home (1), tie (2).
// A seed of zero means the team missed the playoffs.
export function collectPaths(runSimulation, teams, games, odds, ratings, count, randomSeed) {
    const seeds = new Map(teams.map(t => [t.id, new Uint8Array(count)]));
    const remaining = games.filter(g => !g.isFinished);
    const gamesById = new Map(remaining.map(g => [g.id, new Uint8Array(count)]));
    const outcomes = remaining.map(g => gamesById.get(g.id));
    let row = 0;
    runSimulation(teams, games, count, odds, ratings, new Map(), {}, randomSeed, (results, afc, nfc) => {
        for (const field of [afc, nfc]) {
            field.winners.forEach((team, index) => { seeds.get(team.id)[row] = 1 + index; });
            field.wildcards.forEach((team, index) => { seeds.get(team.id)[row] = 5 + index; });
        }
        remaining.forEach((game, j) => {
            const winner = results.get(game.id);
            outcomes[j][row] = winner === 'TIE' ? 2 : Number(winner === game.homeTeamId);
        });
        row++;
    });
    return { count, seeds, gamesById };
}

export function marketFeatures(paths, targets) {
    return targets.map(({ kind, id, price, seed }) => {
        if (kind === 'game') {
            // E[X] = price means P(home | decisive) = price, even with ties.
            return { values: paths.gamesById.get(id), tieValue: price, price, penalty: 0.002 };
        }
        const values = paths.seeds.get(id).map(s => Number(kind === 'seed' ? s === seed
            : s > 0 && s <= (kind === 'division' ? 4 : 7)));
        return { values, price, penalty: 0.01, tieValue: 0 };
    });
}

export function effectiveSize(weights) {
    let sum = 0, squares = 0;
    for (const w of weights) { sum += w; squares += w * w; }
    return squares ? sum * sum / squares : 0;
}

function expWeights(logs, scale) {
    let max = -Infinity;
    for (const value of logs) max = Math.max(max, value);
    return logs.map(value => Math.exp((value - max) * scale));
}

function logWeights(count, features, coefficients) {
    const logs = new Float64Array(count);
    features.forEach(({ values, tieValue }, j) => {
        const coefficient = coefficients[j];
        for (let i = 0; i < count; i++) logs[i] += coefficient * (values[i] === 2 ? tieValue : values[i]);
    });
    return logs;
}

export function applyFit(count, features, fit) {
    return expWeights(logWeights(count, features, fit.coefficients), fit.scale);
}

// Minimize log(mean(exp(Xb))) - target*b + sum(penalty*b*b)/2 by coordinate Newton updates.
// Temper using fit paths alone so a few sampled seasons cannot determine the entire forecast.
export function fitWeights(count, features) {
    const coefficients = new Float64Array(features.length);
    let weights = new Float64Array(count).fill(1);
    for (let sweep = 0; sweep < 50; sweep++) {
        let largestStep = 0;
        let sum = weights.reduce((a, b) => a + b, 0);
        features.forEach(({ values, tieValue, price, penalty }, j) => {
            let ones = 0, ties = 0;
            for (let i = 0; i < count; i++) {
                if (values[i] === 1) ones += weights[i];
                else if (values[i] === 2) ties += weights[i];
            }
            const mean = (ones + tieValue * ties) / sum;
            const variance = Math.max(0, (ones + tieValue * tieValue * ties) / sum - mean * mean);
            const step = Math.max(-0.8, Math.min(0.8, (price - mean - penalty * coefficients[j]) / (variance + penalty)));
            const winFactor = Math.exp(step), tieFactor = Math.exp(step * tieValue);
            coefficients[j] += step;
            largestStep = Math.max(largestStep, Math.abs(step));
            for (let i = 0; i < count; i++) {
                if (values[i] === 1) weights[i] *= winFactor;
                else if (values[i] === 2) weights[i] *= tieFactor;
            }
            sum += ones * (winFactor - 1) + ties * (tieFactor - 1);
        });
        if (largestStep < 0.001) break;
        weights = weights.map(w => w * count / sum);
    }
    const logs = logWeights(count, features, coefficients);
    let scale = 1;
    if (effectiveSize(expWeights(logs, scale)) < 0.2 * count) {
        let low = 0, high = 1;
        for (let pass = 0; pass < 24; pass++) {
            const mid = (low + high) / 2;
            if (effectiveSize(expWeights(logs, mid)) < 0.2 * count) high = mid;
            else low = mid;
        }
        scale = low;
    }
    return { coefficients, scale };
}

export function condition(weights, picks = []) {
    const retained = weights.map((w, i) => picks.every(([values, outcome]) => values[i] === outcome) ? w : 0);
    const sum = retained.reduce((a, b) => a + b, 0);
    if (!sum) return null;
    return retained.map(w => w / sum);
}

export function seedOdds(seeds, weights) {
    const odds = { playoff: 0, division: 0, bye: 0 };
    for (let i = 0; i < seeds.length; i++) {
        const seed = seeds[i];
        if (seed > 0) {
            odds.playoff += weights[i];
            if (seed <= 4) odds.division += weights[i];
            if (seed === 1) odds.bye += weights[i];
        }
    }
    return odds;
}

export function homeOdds(values, weights) {
    let home = 0, decisive = 0;
    for (let i = 0; i < values.length; i++) {
        if (values[i] === 2) continue;
        decisive += weights[i];
        if (values[i] === 1) home += weights[i];
    }
    return decisive ? home / decisive : null;
}
