import { expect, it } from 'vitest';
import { formatProbability } from './probability';

it('distinguishes sample endpoints from rounded near-certainties on both screen and export', () => {
    expect([0, 0.00001, 0.534, 0.9999, 1].map(p => formatProbability(p))).toEqual(['0%', '<1%', '53%', '>99%', '100%']);
    expect(formatProbability(0.00001, 2)).toBe('<0.01%');
    expect(formatProbability(0.99999, 2)).toBe('>99.99%');
});
