import { nflTeams } from './nflTeams';
import { kalshiGet } from './kalshiHttp';
import type { Game } from '../types';

interface Market {
    ticker: string;
    event_ticker: string;
    yes_bid_dollars?: string;
    yes_ask_dollars?: string;
    last_price_dollars?: string;
    yes_bid?: number;
    yes_ask?: number;
    last_price?: number;
}

async function fetchOpenMarkets(series: string): Promise<Market[]> {
    // The local tuner runs in Node. Browser requests go through the project proxy.
    const url = typeof window === 'undefined'
        ? new URL('https://api.elections.kalshi.com/trade-api/v2/markets')
        : new URL('/api/kalshi/markets', window.location.origin);
    url.searchParams.set('series_ticker', series);
    url.searchParams.set('status', 'open');
    url.searchParams.set('limit', '200');
    const markets: Market[] = [];
    const cursors = new Set<string>();
    while (true) {
        const { data } = await kalshiGet<{ markets: Market[]; cursor?: string }>(url.toString());
        markets.push(...data.markets);
        if (!data.cursor) return markets;
        if (cursors.has(data.cursor)) throw new Error('Repeated Kalshi pagination cursor.');
        cursors.add(data.cursor);
        url.searchParams.set('cursor', data.cursor);
    }
}

const NAME_TO_ABBR = Object.fromEntries(Object.values(nflTeams).map(t => [t.name, t.marketCode]));

const aliases: Record<string, string[]> = { LAR: ['LAR', 'LA'], JAC: ['JAC', 'JAX'], WAS: ['WAS', 'WSH'] };
export function marketCodes(primary: string) {
    return aliases[primary] ?? [primary];
}

const ABBR_TO_NAME = Object.fromEntries(Object.values(nflTeams).flatMap(team =>
    marketCodes(team.marketCode).map(code => [code, team.name])));

const tickerDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: '2-digit', month: 'short', day: '2-digit',
});

function marketPrice(dollars?: string, cents?: number) {
    const value = dollars?.trim() ? Number(dollars) : Number(cents) / 100;
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

export function marketProbability(m: Market, preferTrade: boolean) {
    const bid = marketPrice(m.yes_bid_dollars, m.yes_bid);
    const ask = marketPrice(m.yes_ask_dollars, m.yes_ask);
    const last = marketPrice(m.last_price_dollars, m.last_price);
    const trade = last !== undefined && last > 0 ? last : undefined;
    const midpoint = bid !== undefined && bid > 0 && ask !== undefined && ask < 1 && bid <= ask
        ? (bid + ask) / 2 : undefined;
    return preferTrade ? trade ?? midpoint : midpoint ?? trade;
}

export function matchGameOdds(games: Game[], markets: Market[]) {
    const byTicker = new Map(markets.map(m => [m.ticker, m]));
    const odds = new Map<string, number>();
    for (const game of games) {
        if (game.isFinished) continue;
        const parts = tickerDate.formatToParts(new Date(game.date));
        const date = ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('').toUpperCase();
        const home = NAME_TO_ABBR[game.homeTeamName];
        const away = NAME_TO_ABBR[game.awayTeamName];
        if (!home || !away) continue;
        for (const h of marketCodes(home)) {
            for (const a of marketCodes(away)) {
                const market = byTicker.get(`KXNFLGAME-${date}${a}${h}-${h}`);
                const prob = market && marketProbability(market, true);
                if (prob !== undefined) odds.set(game.id, prob);
            }
        }
    }
    return odds;
}

export function matchPlayoffOdds(seasonYear: number, markets: Market[]) {
    const odds = new Map<string, number>();
    const event = `KXNFLPLAYOFF-${String(seasonYear + 1).slice(-2)}`;
    for (const market of markets) {
        if (market.event_ticker !== event || !market.ticker.startsWith(event + '-')) continue;
        const code = market.ticker.slice(event.length + 1);
        const name = ABBR_TO_NAME[code];
        const prob = marketProbability(market, false);
        if (name && prob !== undefined) odds.set(name, prob);
    }
    return odds;
}

async function optionalMarkets(series: string) {
    try {
        return await fetchOpenMarkets(series);
    } catch (error) {
        console.warn(`Unable to load ${series} markets`, error);
        return [];
    }
}

export async function fetchKalshiOdds(games: Game[]) {
    return matchGameOdds(games, await optionalMarkets('KXNFLGAME'));
}

export async function fetchKalshiPlayoffOdds(seasonYear: number) {
    return matchPlayoffOdds(seasonYear, await optionalMarkets('KXNFLPLAYOFF'));
}
