import { describe, expect, it } from 'vitest';
import { matchGameOdds, matchPlayoffOdds } from './kalshiService';
import type { Game } from '../types';

describe('Kalshi season and price matching', () => {
    const game: Game = {
        id: 'g', week: 2, date: '2026-09-21T04:30:00Z', homeTeamId: 'h', awayTeamId: 'a',
        homeTeamName: 'Los Angeles Rams', awayTeamName: 'Jacksonville Jaguars', isFinished: false, homeWinProb: 0.5,
    };

    it('matches by Eastern game date, including daylight saving time and team aliases', () => {
        for (const code of ['LAR', 'LA']) {
            const event = 'KXNFLGAME-26SEP21JAC' + code;
            const market = { ticker: event + '-' + code, event_ticker: event, last_price_dollars: '0.6130' };
            expect(matchGameOdds([game], [market]).get('g')).toBe(0.613);
            expect(matchGameOdds([{ ...game, isFinished: true }], [market]).size).toBe(0);
        }
    });

    it('matches the January playoff year and respects quote units', () => {
        const market = { ticker: 'KXNFLPLAYOFF-27-WAS', event_ticker: 'KXNFLPLAYOFF-27',
            yes_bid_dollars: '0.3370', yes_ask_dollars: '0.3430', last_price: 10 };
        const nextSeason = { ...market, ticker: 'KXNFLPLAYOFF-28-WAS', event_ticker: 'KXNFLPLAYOFF-28', last_price: 90 };
        expect(matchPlayoffOdds(2026, [market, nextSeason]).get('Washington Commanders')).toBeCloseTo(0.34);
        expect(matchPlayoffOdds(2026, [nextSeason]).size).toBe(0);
    });

    it('ignores an empty book and reads a legacy cent-denominated trade', () => {
        const m = { ticker: 'KXNFLPLAYOFF-27-JAX', event_ticker: 'KXNFLPLAYOFF-27', yes_bid_dollars: '0', yes_ask_dollars: '1' };
        expect(matchPlayoffOdds(2026, [m]).size).toBe(0);
        expect(matchPlayoffOdds(2026, [{ ...m, last_price: 18 }]).get('Jacksonville Jaguars')).toBe(0.18);
    });
});
