import type { IncomingMessage, ServerResponse } from 'node:http';
import { fetchSeason, nflSeasonYear } from '../src/services/nflService.js';

// Concurrent visitors to a warm instance can share the 18 scoreboards and team
// statistics requests. The CDN controls freshness after the request completes.
const pending = new Map<number, ReturnType<typeof fetchSeason>>();
function snapshotFor(year: number) {
    let request = pending.get(year);
    if (!request) {
        request = fetchSeason(year).finally(() => pending.delete(year));
        pending.set(year, request);
    }
    return request;
}

export default async function season(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Content-Type', 'application/json');
    if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET' });
        res.end(JSON.stringify({ error: 'Use GET to load the season.' }));
        return;
    }
    const year = nflSeasonYear();
    try {
        const snapshot = await snapshotFor(year);
        res.setHeader('Cache-Control', 'public, s-maxage=30, max-age=0');
        res.end(JSON.stringify(snapshot));
    } catch (error) {
        console.error('NFL schedule unavailable', error instanceof Error ? error.message : error);
        res.writeHead(502, { 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: `The complete ${year} NFL schedule is unavailable. Please reload to try again.` }));
    }
}
