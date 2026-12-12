import { describe, it, expect } from 'vitest';
import type { Game } from '../types';
import { withScheduleAdjustments } from './scheduleAdjustment';
import { gameOddsForDisplay, calculateWinProbability } from './eloService';
import fits from './data/schedule-fits.json';

const teams = ['NYG', 'SEA', 'ARI', 'MIA'].map((abbreviation, i) => ({ id: String(i), abbreviation }));
const weights = fits['2026'];
function game(id: string, date: string, home: number, away: number, extra: Partial<Game> = {}): Game {
    return { id, date, week: 1, homeTeamId: String(home), awayTeamId: String(away),
        homeTeamName: teams[home].abbreviation, awayTeamName: teams[away].abbreviation,
        homeWinProb: 0.5, isFinished: false, ...extra };
}

describe('unpriced game schedule adjustments', () => {
    it('uses scheduled rest in kickoff order, including games still to be played', () => {
        const target = game('target', '2026-09-24T17:00Z', 0, 1, { neutralSite: true });
        const games = [target, game('away-prior', '2026-09-20T17:00Z', 1, 2),
            game('home-prior', '2026-09-03T17:00Z', 0, 3, { isFinished: true })];
        const adjusted = withScheduleAdjustments(2026, teams, games);
        expect(adjusted[0].homeScheduleElo).toBeCloseTo((15 - 4) * weights.restDay);
        expect(adjusted.map(g => g.id)).toEqual(games.map(g => g.id));
        expect(target.homeScheduleElo).toBeUndefined();
    });

    it('uses both home clocks, observed daylight saving time and no travel term at a neutral site', () => {
        const estimate = (date: string, neutralSite = false) =>
            withScheduleAdjustments(2026, teams, [game('g', date, 0, 2, { neutralSite })])[0].homeScheduleElo;
        expect(estimate('2026-09-20T17:00Z')).toBeCloseTo(3 * (weights.zoneHour + weights.earlyHour));
        expect(estimate('2026-12-20T18:00Z')).toBeCloseTo(2 * (weights.zoneHour + weights.earlyHour));
        expect(estimate('2026-12-20T18:00Z', true)).toBe(0);
    });

    it('uses only the time-zone term for a TBD kickoff in current and archived schedules', () => {
        for (const kickoffTimeKnown of [false, undefined]) {
            const games = [game('g', '2027-01-10T05:00Z', 0, 1, { kickoffTimeKnown })];
            expect(withScheduleAdjustments(2026, teams, games)[0].homeScheduleElo).toBeCloseTo(3 * weights.zoneHour);
        }
    });

    it('applies the adjustment to the fallback display and honors an exact market quote', () => {
        const games = withScheduleAdjustments(2026, teams, [game('g', '2026-09-20T17:00Z', 0, 1)]);
        const ratings = new Map(teams.map(t => [t.id, 1500]));
        const expected = calculateWinProbability(1500 + 3 * (weights.zoneHour + weights.earlyHour), 1500, true);
        expect(gameOddsForDisplay(games, ratings, new Map()).get('g')).toBeCloseTo(expected);
        expect(gameOddsForDisplay(games, ratings, new Map([['g', 0.74]])).get('g')).toBe(0.74);
    });
});
