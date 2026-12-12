import { expect, it } from 'vitest';
import { fitMatchupRatings } from './ratings.mjs';
import { HOME_FIELD_ADVANTAGE } from '../../../src/services/eloService';
import { winProbToEloDiff } from '../../../src/simulation/monteCarlo';

it('shrinks a market-implied difference toward the two prior ratings and gives the quote priority', () => {
    const lib = { HOME_FIELD_ADVANTAGE, winProbToEloDiff };
    const prior = new Map([
        ['A', 1500],
        ['B', 1500],
        ['C', 1500]
    ]);
    const games = [{ id: 'AB', isFinished: false, neutralSite: true, homeTeamId: 'A', awayTeamId: 'B' }];
    const p = 1 / (1 + 10 ** -0.5);
    const fit = fitMatchupRatings(lib, games, prior, new Map([['AB', p]]), new Map([['AB', 0.1]]));
    expect(fit.get('A')).toBeCloseTo(1500 + 200 / 3, 5);
    expect(fit.get('B')).toBeCloseTo(1500 - 200 / 3, 5);
    expect(fit.get('C')).toBe(1500);
    expect(fitMatchupRatings(lib, games, prior, new Map(), new Map())).toEqual(prior);
});

it('removes home field and travel and rest before inferring a transferable team rating', () => {
    const prior = new Map([['A', 1500], ['B', 1500]]);
    const game = { id: 'AB', isFinished: false, neutralSite: false, homeTeamId: 'A', awayTeamId: 'B', homeScheduleElo: -28 };
    const price = 1 / (1 + 10 ** (-(HOME_FIELD_ADVANTAGE - 28) / 400));
    const fit = fitMatchupRatings({ HOME_FIELD_ADVANTAGE, winProbToEloDiff }, [game], prior, new Map([['AB', price]]), new Map());
    expect(fit.get('A')).toBeCloseTo(1500, 8);
    expect(fit.get('B')).toBeCloseTo(1500, 8);
});
