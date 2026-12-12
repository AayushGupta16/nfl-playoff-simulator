import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runSimulation } from '../../src/simulation/monteCarlo';
import { createBaselineEloMap } from '../../src/services/eloService';
import { seededRandom } from '../../src/utils/seededRandom';
import { snapshot, weeklyCutoff, asOfQuotes, divisionTargets2025, type GameRow } from './replay';

const read = (file: string | number) => JSON.parse(readFileSync(new URL(`./data/${file}.json`, import.meta.url), 'utf8'));
const rowsFor = (year: number): GameRow[] => read(year);
const labels: Record<string, Record<string, number>> = read('seeds');

describe('historical forecast boundaries', () => {
    it.each([2021, 2022, 2023, 2024, 2025])('recovers the actual berths, divisions and byes in %i', year => {
        const { teams, games } = snapshot(year, rowsFor(year), Infinity);
        const priors = createBaselineEloMap(teams, games);
        const { teamResults } = runSimulation(teams, games, 1, new Map(), priors, new Map(), {}, seededRandom(year));
        for (const t of teamResults) {
            const seed = labels[year][t.teamId];
            expect([t.madePlayoffs, t.wonDivision, t.madeWildcard, t.wonFirstSeed], t.teamName).toEqual(
                [seed <= 7, seed <= 4, seed >= 5 && seed <= 7, seed === 1].map(Number));
        }
    });
    it('hides later scores, touchdowns and outcomes from every input into a forecast', () => {
        const rows = rowsFor(2025);
        const cutoff = weeklyCutoff(rows, 8);
        const masked = structuredClone(rows);
        for (const row of masked) if (Date.parse(row[1]) >= cutoff) row.splice(4, 4, 99, 98, 14, 14);
        expect(snapshot(2025, masked, cutoff)).toEqual(snapshot(2025, rows, cutoff));
        const { teams, games } = snapshot(2025, masked, cutoff);
        expect(games.filter(g => !g.isFinished).every(g => g.homeScore === undefined && g.winnerId === undefined)).toBe(true);
        const priors = createBaselineEloMap(teams, games);
        const run = () => runSimulation(teams, games, 50, new Map(), priors, new Map(), {}, seededRandom(42));
        expect(run()).toEqual(run());
    });
    it('pairs the same random outcome for every other fixed-price game after a pick', () => {
        const rows = rowsFor(2025);
        const { teams, games } = snapshot(2025, rows, weeklyCutoff(rows, 14));
        const remaining = games.filter(g => !g.isFinished);
        const fixed = new Map(remaining.map(g => [g.id, 0.5]));
        const ratings = createBaselineEloMap(teams, games);
        const forecast = (picks: Map<string, string>) => runSimulation(teams, games, 160, fixed, ratings, picks, {}, 2025);
        const base = forecast(new Map());
        const picked = forecast(new Map([[remaining[0].id, remaining[0].homeTeamId]]));
        expect(picked.simulatedOdds.get(remaining[0].id)).toBe(1);
        for (const game of remaining.slice(1)) expect(picked.simulatedOdds.get(game.id)).toBe(base.simulatedOdds.get(game.id));
    });
    it('matches division quotes only for the verified season, team and division', () => {
        const quotes = asOfQuotes([
            [1, 'KXNFLNFCEAST-25-WAS', 1, '0.2', '0.4', null],
            [1, 'KXNFLNFCWEST-25-LA', 1, '0.1', '0.2', null],
            [1, 'KXNFLAFCNORTH-25-BUF', 1, '0.3', '0.7', null],
            [1, 'KXNFLAFCEAST-27-BUF', 1, '0.3', '0.7', null],
        ], 1, 1000);
        const targets = divisionTargets2025(quotes);
        expect([...targets.keys()].sort()).toEqual(['LAR', 'WSH']);
        expect(targets.get('LAR')).toBeCloseTo(0.15);
        expect(targets.get('WSH')).toBeCloseTo(0.3);
    });
    it('includes the 2022 canceled matchup until its status was known and never records a final', () => {
        const rows = rowsFor(2022);
        for (const week of [1, 17, 18]) {
            const { games } = snapshot(2022, rows, weeklyCutoff(rows, week));
            expect(games.find(g => g.id === '17-BUF-CIN')?.isFinished).toBe(week === 18 ? undefined : false);
        }
    });
    it('rejects cutoffs that could expose a game in progress and ignores post-cutoff quotes', () => {
        const rows = rowsFor(2024);
        expect(() => snapshot(2024, rows, Date.parse(rows[0][1]) + 1)).toThrow(/overlaps/);
        expect(asOfQuotes([[1, 'A-H', 10, null, null, '0.4'], [1, 'B-H', 11, null, null, '0.9'],
            [2, 'C-H', 9, null, null, '0.5']], 1, 10000).map(r => r.ticker)).toEqual(['A-H']);
    });
});
