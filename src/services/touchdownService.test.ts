import { afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { attachTouchdowns, readTeamTouchdowns, touchdownMarginFromPlays } from './touchdownService';
import type { Game, Team } from '../types';

function game(id: string): Game {
    return { id, week: 1, homeTeamId: 'H', awayTeamId: 'A', homeTeamName: 'Home', awayTeamName: 'Away',
        isFinished: true, date: '2026-09-20', homeWinProb: 0.5, winnerId: 'H', homeScore: 21, awayScore: 3 };
}
function categories(points: number, touchdowns: number) {
    return [
        { name: 'general', stats: [{ name: 'gamesPlayed', value: 1 }] },
        { name: 'scoring', stats: [{ name: 'totalPoints', value: points }, { name: 'totalTouchdowns', value: 0 }] },
        { name: 'passing', stats: [{ name: 'totalTouchdowns', value: touchdowns }] },
    ];
}
const stats = { requestedSeason: { year: 2026, type: 2 },
    results: { stats: { categories: categories(21, 3) }, opponent: categories(3, 0) } };
const plays = [
    { team: { id: 'H' }, homeScore: 7, awayScore: 0, scoringType: { abbreviation: 'TD' } },
    { team: { id: 'A' }, homeScore: 7, awayScore: 3, scoringType: { abbreviation: 'FG' } },
    { team: { id: 'H' }, homeScore: 14, awayScore: 3, scoringType: { abbreviation: 'TD' } },
    { team: { id: 'H' }, homeScore: 21, awayScore: 3, scoringType: { abbreviation: 'TD' } },
];
afterEach(() => vi.restoreAllMocks());

describe('completed-game touchdown totals', () => {
    it('uses the all-unit total and accepts only statistics for the exact final-score snapshot', () => {
        expect(readTeamTouchdowns(stats, 2026, [game('stats')], 'H')).toBe(3);
        expect(readTeamTouchdowns(stats, 2025, [game('stats')], 'H')).toBeUndefined();
        expect(readTeamTouchdowns(stats, 2026, [], 'H')).toBeUndefined();
        expect(readTeamTouchdowns(stats, 2026, [{ ...game('stats'), homeScore: 24 }], 'H')).toBeUndefined();
        expect(readTeamTouchdowns({ ...stats, requestedSeason: { year: 2026, type: 3 } }, 2026, [game('stats')], 'H')).toBeUndefined();
    });
    it('counts scoring plays including the conversion bundled with a touchdown and diagnoses incomplete feeds', () => {
        const g = game('plays');
        expect(touchdownMarginFromPlays(g, { scoringPlays: plays })).toBe(3);
        expect(() => touchdownMarginFromPlays(g, { scoringPlays: [plays[0], plays[1], plays[3]] })).toThrow(/sequence/);
        expect(() => touchdownMarginFromPlays(g, { scoringPlays: plays.slice(0, 3) })).toThrow(/Incomplete/);
        expect(() => touchdownMarginFromPlays(g, { scoringPlays: plays.map(p => ({ ...p, team: { id: 'UNKNOWN' } })) })).toThrow(/Unknown/);
    });
    it.each(['unavailable', 'inconsistent'])('replays one shared game when aggregates are %s', async cause => {
        const g = game(cause);
        const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
            if (url.endsWith('/summary')) return { data: { scoringPlays: plays } };
            if (cause === 'unavailable') throw new Error('timeout');
            if (url.includes('/H/')) return { data: stats };
            return { data: { ...stats, results: { stats: { categories: categories(3, 0) }, opponent: categories(21, 2) } } };
        });
        const teams = ['H', 'A'].map(id => ({ id } as Team));
        await attachTouchdowns(2026, teams, [g]);
        expect(teams.map(t => t.netTouchdowns)).toEqual([3, -3]);
        expect(get.mock.calls.filter(([url]) => url.endsWith('/summary'))).toHaveLength(1);
        get.mockClear();
        await attachTouchdowns(2026, teams, [g]);
        expect(get).not.toHaveBeenCalled();
    });
});
