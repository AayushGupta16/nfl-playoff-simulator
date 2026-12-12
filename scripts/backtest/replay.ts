import { marketCodes, marketProbability } from '../../src/services/kalshiService';
import { buildSeason } from '../../src/services/nflService';
import { nflTeams } from '../../src/services/nflTeams';

export type GameRow = [number, string, string, string, number, number, number, number, boolean];
export type QuoteRow = [number, string, number, string | null, string | null, string | null];

export function weeklyCutoff(rows: GameRow[], week: number) {
    const times = rows.filter(row => row[0] === week).map(row => Date.parse(row[1]));
    if (!times.length) throw new Error(`No games for week ${week}`);
    return Math.min(...times) - 60_000;
}

export function snapshot(year: number, rows: GameRow[], cutoff: number) {
    const touchdowns = new Map<string, number>();
    function event(week: number, date: string, home: string, away: string, neutralSite: boolean,
        status: string, homeScore?: number, awayScore?: number) {
        function side(abbreviation: string, homeAway: string, score?: number) {
            return { homeAway, team: { id: abbreviation, abbreviation, displayName: nflTeams[abbreviation].name }, score: score?.toString() };
        }
        return { id: `${week}-${away}-${home}`, date, week: { number: week }, season: { year, type: 2 },
            status: { type: { completed: status === 'STATUS_FINAL', name: status } },
            competitions: [{ neutralSite, competitors: [side(home, 'home', homeScore), side(away, 'away', awayScore)] }] };
    }
    const events = rows.map(([week, date, home, away, homeScore, awayScore, homeTD, awayTD, neutralSite]) => {
        const kickoff = Date.parse(date);
        if (kickoff >= cutoff) return event(week, date, home, away, neutralSite, 'STATUS_SCHEDULED');
        // Weekly cutoffs are between slates. Reject a cutoff for which a final is uncertain.
        if (cutoff - kickoff < 6 * 3600_000) throw new Error('Forecast cutoff overlaps a game.');
        const margin = homeTD - awayTD;
        touchdowns.set(home, (touchdowns.get(home) ?? 0) + margin);
        touchdowns.set(away, (touchdowns.get(away) ?? 0) - margin);
        return event(week, date, home, away, neutralSite, 'STATUS_FINAL', homeScore, awayScore);
    });
    if (year === 2022) {
        // Buffalo at Cincinnati was still on the schedule before Week 17. Its cancellation
        // was public before the next forecast, the first kickoff of Week 18 on January 7.
        const status = cutoff >= Date.parse('2023-01-06T05:00Z') ? 'STATUS_CANCELED' : 'STATUS_SCHEDULED';
        events.push(event(17, '2023-01-03T01:30Z', 'CIN', 'BUF', false, status));
    }
    const season = buildSeason(year, events);
    for (const team of season.teams) team.netTouchdowns = touchdowns.get(team.id) ?? 0;
    return season;
}

export function asOfQuotes(rows: QuoteRow[], week: number, cutoff: number) {
    return rows.filter(r => r[0] === week && r[2] * 1000 <= cutoff).map(([, ticker, , bid, ask, trade]) => ({
        ticker, event_ticker: ticker.slice(0, ticker.lastIndexOf('-')), yes_bid_dollars: bid ?? undefined,
        yes_ask_dollars: ask ?? undefined, last_price_dollars: trade ?? undefined,
    }));
}

// The exchange listed the 2025 division winners under the season start year.
export function divisionTargets2025(quotes: ReturnType<typeof asOfQuotes>) {
    const targets = new Map<string, number>();
    const prices = new Map(quotes.map(quote => [quote.ticker, quote]));
    for (const [id, team] of Object.entries(nflTeams)) {
        const event = 'KXNFL' + team.conference + team.division.toUpperCase() + '-25';
        for (const code of marketCodes(team.marketCode)) {
            const quote = prices.get(event + '-' + code);
            if (quote?.event_ticker !== event) continue;
            const price = marketProbability(quote, false);
            if (price !== undefined) { targets.set(id, price); break; }
        }
    }
    return targets;
}
