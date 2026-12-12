/** Each feature is a column of outcomes from the same sample of valid NFL seasons. */
export interface MarketColumn {
    values: Uint8Array;
    target: number;
    tieValue: number;
}

export interface MarketFit {
    ratings: Map<string, number>;
    playoff: Map<string, number>;
    games: Map<string, number>;
}

// Project quoted playoff probabilities onto the number of available berths. Unquoted
// teams absorb any feasible slack. An equal shift minimizes the largest correction
// among solutions with the smallest total absolute change.
export function balanceConference(prices: (number | undefined)[], bounds: [number, number][], berths: number) {
    const clamp = (x: number, i: number) => Math.min(bounds[i][1], Math.max(bounds[i][0], x));
    const bounded = prices.map((p, i) => p === undefined ? undefined : clamp(p, i));
    const free = bounds.filter((_, i) => bounded[i] === undefined);
    const sum = (shift: number) => bounded.reduce<number>((s, p, i) => s + (p === undefined ? 0 : clamp(p + shift, i)), 0);
    const quotedTotal = sum(0);
    const minQuoted = berths - free.reduce((s, [, hi]) => s + hi, 0);
    const maxQuoted = berths - free.reduce((s, [lo]) => s + lo, 0);
    const target = Math.min(maxQuoted, Math.max(minQuoted, quotedTotal));
    if (Math.abs(target - quotedTotal) < 1e-10) return bounded;
    let low = -1, high = 1;
    for (let round = 0; round < 40; round++) {
        const mid = (low + high) / 2;
        if (sum(mid) < target) low = mid;
        else high = mid;
    }
    return bounded.map((p, i) => p === undefined ? undefined : clamp(p + (low + high) / 2, i));
}

// Shrink and bound each log multiplier to limit the influence of thinly sampled outcomes.
const RIDGE = 0.0003;
const MAX_LOG_WEIGHT = 2.5;

export function fitColumns(columns: MarketColumn[], count: number) {
    const coefficients = new Float64Array(columns.length);
    const weights = new Float64Array(count).fill(1);
    for (let pass = 0; pass < 100; pass++) {
        let total = count;
        let largest = 0;
        for (let j = 0; j < columns.length; j++) {
            const { values, target, tieValue } = columns[j];
            let ones = 0, ties = 0;
            for (let i = 0; i < count; i++) {
                if (values[i] === 1) ones += weights[i];
                if (values[i] === 2) ties += weights[i];
            }
            const mean = (ones + ties * tieValue) / total;
            const variance = Math.max(0, (ones + ties * tieValue ** 2) / total - mean ** 2);
            if (variance < 1e-12) continue;
            const step = Math.max(-1, Math.min(1, (target - mean - RIDGE * coefficients[j]) / (variance + RIDGE)));
            const next = Math.max(-MAX_LOG_WEIGHT, Math.min(MAX_LOG_WEIGHT, coefficients[j] + step));
            const change = next - coefficients[j];
            largest = Math.max(largest, Math.abs(change));
            if (Math.abs(change) < 1e-6) continue;
            coefficients[j] = next;
            const factor = Math.exp(change), tieFactor = Math.exp(change * tieValue);
            for (let i = 0; i < count; i++) {
                if (values[i] === 1) weights[i] *= factor;
                if (values[i] === 2) weights[i] *= tieFactor;
            }
            total += ones * (factor - 1) + ties * (tieFactor - 1);
        }
        if (largest < 0.0001) break;
        for (let i = 0; i < count; i++) weights[i] *= count / total;
    }
    return coefficients;
}
