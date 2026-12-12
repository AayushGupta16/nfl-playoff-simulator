import type { IncomingMessage, ServerResponse } from 'node:http';

export default async function markets(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
        res.end();
        return;
    }
    if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET, OPTIONS' });
        res.end(JSON.stringify({ error: 'Use GET for market data.' }));
        return;
    }

    const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const url = new URL('https://api.elections.kalshi.com/trade-api/v2/markets');
    for (const name of ['series_ticker', 'event_ticker', 'status', 'limit', 'cursor']) {
        const value = query.get(name);
        if (value) url.searchParams.set(name, value);
    }
    try {
        const upstream = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json' } });
        const data = await upstream.json();
        const retry = upstream.headers.get('Retry-After');
        if (retry) res.setHeader('Retry-After', retry);
        res.writeHead(upstream.status, { 'Cache-Control': upstream.ok ? 'public, s-maxage=20, stale-while-revalidate=60' : 'no-store' });
        res.end(JSON.stringify(data));
    } catch {
        res.writeHead(502, { 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Market prices are temporarily unavailable.' }));
    }
}
