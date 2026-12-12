import { describe, expect, it } from 'vitest';
import scores from './fixtures/2025-regular-season.json';
import { buildSeason, nflSeasonYear } from '../services/nflService';
import { createBaselineEloMap } from '../services/eloService';
import { runSimulation } from './monteCarlo';

// ESPN's 2025 regular-season scoreboards, grouped by week. Each row contains
// kickoff, home team, home score, away team and away score.
const events = scores.flatMap((week, index) => week.map(row => {
    const [date, home, homeScore, away, awayScore] = row;
    const side = (abbr: string, score: string | number, homeAway: string) => ({
        homeAway, team: { id: abbr, abbreviation: abbr, displayName: abbr }, score: String(score),
    });
    return {
        id: `${index}-${away}-${home}`, week: { number: index + 1 }, season: { year: 2025, type: 2 },
        date: String(date), status: { type: { completed: true, name: 'STATUS_FINAL' } },
        competitions: [{ competitors: [side(String(home), homeScore, 'home'), side(String(away), awayScore, 'away')] }],
    };
}));

describe('NFL season and full-field replay', () => {
    it('keeps January games and the Super Bowl with the preceding fall', () => {
        for (const date of ['2026-12-08', '2027-01-10', '2027-02-15']) {
            expect(nflSeasonYear(new Date(date))).toBe(2026);
        }
        expect(nflSeasonYear(new Date('2027-03-01T05:00:00Z'))).toBe(2027);
    });

    it('reproduces the published 2025 qualifiers, division champions and byes', () => {
        const extra = [1, 3].map(type => ({ ...events[0], season: { year: 2025, type } }));
        const { teams, games, currentWeek } = buildSeason(2025, [
            ...extra, ...events, { ...events[0], season: { year: 2026, type: 2 } },
        ]);
        expect(games).toHaveLength(272);
        expect(currentWeek).toBeNull();
        expect(teams.every(t => t.wins + t.losses + t.ties === 17)).toBe(true);
        const greenBay = teams.find(t => t.id === 'GB')!;
        expect([greenBay.wins, greenBay.losses, greenBay.ties]).toEqual([9, 7, 1]);
        const { teamResults } = runSimulation(teams, games, 3, new Map(), createBaselineEloMap(teams, games));
        const selected = (key: 'madeWildcard' | 'wonDivision' | 'wonFirstSeed') =>
            teamResults.filter(t => t[key] === 3).map(t => t.teamId).sort();
        expect(selected('madeWildcard')).toEqual(['BUF', 'GB', 'HOU', 'LAC', 'LAR', 'SF']);
        expect(selected('wonDivision')).toEqual(['CAR', 'CHI', 'DEN', 'JAX', 'NE', 'PHI', 'PIT', 'SEA']);
        expect(selected('wonFirstSeed')).toEqual(['DEN', 'SEA']);
    });

    it('rejects missing games, duplicate finals and missing final scores', () => {
        expect(() => buildSeason(2025, events.slice(1))).toThrow(/complete/);
        expect(() => buildSeason(2025, [...events, events[0]])).toThrow(/Invalid game/);
        const invalid = structuredClone(events);
        invalid[0].competitions[0].competitors[0].score = '';
        expect(() => buildSeason(2025, invalid)).toThrow(/final score/);
    });

    it('counts only finals and awards seven berths per conference in every run', () => {
        const incomplete = events.map(e => e.week.number < 14 ? e : {
            ...e, status: { type: { name: 'STATUS_SCHEDULED', completed: false } },
        });
        const { teams, games, currentWeek } = buildSeason(2025, incomplete);
        expect(currentWeek).toBe(14);
        expect(teams.reduce((sum, t) => sum + t.wins + t.losses + t.ties, 0)).toBe(2 * games.filter(g => g.isFinished).length);
        const { teamResults } = runSimulation(teams, games, 100, new Map(), createBaselineEloMap(teams, games));
        for (const conference of ['AFC', 'NFC']) {
            const ids = new Set(teams.filter(t => t.conference === conference).map(t => t.id));
            const results = teamResults.filter(t => ids.has(t.teamId));
            for (const [key, total] of [['madePlayoffs', 7], ['wonDivision', 4], ['madeWildcard', 3], ['wonFirstSeed', 1]] as const) {
                expect(results.reduce((sum, t) => sum + t[key], 0)).toBe(100 * total);
            }
        }
    });
});
