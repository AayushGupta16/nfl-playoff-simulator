import { describe, expect, it } from 'vitest';
import { applyFit, condition, effectiveSize, fitWeights, homeOdds, marketFeatures, seedOdds } from './seasonWeights.mjs';

describe('whole-season market weights', () => {
    const seeds = Uint8Array.from([1, 1, 3, 6, 0, 0, 0, 0]);
    const games = Uint8Array.from([1, 1, 1, 0, 1, 0, 0, 0]);
    const paths = { seeds: new Map([['CLE', seeds]]), gamesById: new Map([['game', games]]) };
    it('moves the season rate and preserves the two mutually exclusive branches', () => {
        const features = marketFeatures(paths, [{ kind: 'playoff', id: 'CLE', price: 0.72 }]);
        const fit = fitWeights(8, features);
        const weights = applyFit(8, features, fit);
        const base = seedOdds(seeds, condition(weights)).playoff;
        const win = seedOdds(seeds, condition(weights, [[games, 1]])).playoff;
        const loss = seedOdds(seeds, condition(weights, [[games, 0]])).playoff;
        const p = homeOdds(games, condition(weights));
        expect(base).toBeGreaterThan(0.69);
        expect(base).toBeLessThan(0.72);
        expect(win).toBeGreaterThan(base);
        expect(loss).toBeLessThan(base);
        expect(win * p + loss * (1 - p)).toBeCloseTo(base, 10);
        expect(condition(weights, [[games, 0], [games, 1]])).toBeNull();
    });
    it('applies learned coefficients to new paths and treats quoted wins as conditional on a decisive result', () => {
        const targets = [{ kind: 'game', id: 'game', price: 0.75 }];
        const gameFeatures = (values: number[]) => marketFeatures({ gamesById: new Map([['game', Uint8Array.from(values)]]) }, targets);
        const training = gameFeatures([0, 0, 1, 1, 2, 2]);
        const fit = fitWeights(6, training);
        const evaluation = gameFeatures([2, 1, 0]);
        const odds = homeOdds(evaluation[0].values, applyFit(3, evaluation, fit));
        expect(odds).toBeCloseTo(0.75, 2);
    });
    it('limits concentration on its training sample and handles unattainable and empty targets', () => {
        const rare = new Uint8Array(100);
        rare[0] = 1;
        const features = [{ values: rare, price: 0.95, tieValue: 0, penalty: 0.01 },
            { values: new Uint8Array(100), price: 0.6, tieValue: 0, penalty: 0.01 }];
        const fit = fitWeights(100, features);
        expect(fit.scale).toBeLessThan(1);
        expect(effectiveSize(applyFit(100, features, fit))).toBeCloseTo(20, 4);
        expect(Array.from(applyFit(3, [], fitWeights(3, [])))).toEqual([1, 1, 1]);
        expect(homeOdds(Uint8Array.from([2, 2]), [0.5, 0.5])).toBeNull();
    });
});
