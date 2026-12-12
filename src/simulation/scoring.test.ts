import { describe, expect, it } from 'vitest';
import { buildScoringTable, sampleScore } from './scoring';
import type { Game, Team } from '../types';

function team(id: string, conference: string, netTouchdowns: number): Team {
    return { id, name: id, abbreviation: id, conference, division: 'East', netTouchdowns,
        wins: 0, losses: 0, ties: 0, divisionWins: 0, divisionLosses: 0, divisionTies: 0,
        conferenceWins: 0, conferenceLosses: 0, conferenceTies: 0 };
}
function final(id: string, home: string, away: string, hp: number, ap: number): Game {
    return { id, homeTeamId: home, awayTeamId: away, homeTeamName: home, awayTeamName: away,
        homeScore: hp, awayScore: ap, winnerId: hp === ap ? 'TIE' : hp > ap ? home : away,
        date: '2025-11-06', week: 10, homeWinProb: 0.5, isFinished: true };
}
describe('season scoring totals', () => {
    const teams = [team('A', 'AFC', 3), team('B', 'AFC', 3), team('C', 'NFC', -4), team('D', 'AFC', -2)];
    const games = [final('1', 'A', 'C', 20, 10), final('2', 'A', 'C', 10, 3), final('3', 'B', 'D', 30, 13)];
    it('ranks the entire conference and league with shared places, counts repeat opponents, and retains final scores', () => {
        const table = buildScoringTable(teams, games, new Map(games.map(g => [g.id, g.winnerId!])), () => { throw Error('redrew final'); });
        expect(table.combinedRank('A', true)).toBe(2);
        expect(table.combinedRank('B', true)).toBe(2);
        expect(table.combinedRank('D', true)).toBe(6);
        expect(table.combinedRank('D', false)).toBe(6);
        expect(table.combinedRank('C', true)).toBe(2);
        expect(table.combinedRank('C', false)).toBe(6);
        expect(table.netCommon('A', new Set(['C']))).toBe(17);
        expect(table.netConference('A')).toBe(0);
        expect(table.netConference('B')).toBe(17);
        expect(table.netAll('A')).toBe(17);
        expect(table.netTouchdowns('A')).toBe(3);
    });
    it('mirrors the score and touchdown margin for the chosen winner, and orients tied scores both ways', () => {
        for (let i = 0; i < 100; i++) {
            const draw = () => (i + 0.1) / 100;
            const h = sampleScore('H', 'H', draw), a = sampleScore('A', 'H', draw);
            expect(h.homePoints).toBeGreaterThan(h.awayPoints);
            expect([a.homePoints, a.awayPoints, a.touchdownMargin + h.touchdownMargin]).toEqual([h.awayPoints, h.homePoints, 0]);
            const tied = sampleScore('TIE', 'H', draw);
            expect(tied.homePoints).toBe(tied.awayPoints);
        }
        const g = { ...games[0], isFinished: false };
        const table = buildScoringTable(teams, [g], new Map([[g.id, 'C']]), () => 0.43);
        expect(table.netAll('C')).toBeGreaterThan(0);
        expect(table.netTouchdowns('C') + table.netTouchdowns('A')).toBe(-1);
    });
});
