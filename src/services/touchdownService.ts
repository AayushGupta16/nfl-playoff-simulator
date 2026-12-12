import axios from 'axios';
import type { Game, Team } from '../types.js';

const NFL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
interface StatGroup { name: string; stats: { name: string; value: number }[] }
interface TeamStatistics {
    requestedSeason: { year: number; type: number };
    results: { stats: { categories: StatGroup[] }; opponent: StatGroup[] };
}
interface GameSummary {
    scoringPlays?: { scoringType?: { abbreviation?: string }; team?: { id: string }; homeScore: number; awayScore: number }[];
}

export function readTeamTouchdowns(data: TeamStatistics, year: number, finals: Game[], id: string) {
    if (data.requestedSeason.year !== year || data.requestedSeason.type !== 2) return undefined;
    const points = [0, 0];
    for (const game of finals) {
        const home = game.homeTeamId === id;
        points[0] += (home ? game.homeScore : game.awayScore)!;
        points[1] += (home ? game.awayScore : game.homeScore)!;
    }
    const counts = [data.results.stats.categories, data.results.opponent].map((categories, i) => {
        const stat = (group: string, name: string) => categories.find(c => c.name === group)?.stats.find(s => s.name === name)?.value;
        if (stat('general', 'gamesPlayed') !== finals.length || stat('scoring', 'totalPoints') !== points[i]) return undefined;
        // ESPN's scoring group omits some return and recovery touchdowns. The
        // team-wide total repeated in the passing category includes all scoring units.
        const count = stat('passing', 'totalTouchdowns');
        return count !== undefined && Number.isInteger(count) && count >= 0 && count * 6 <= points[i] ? count : undefined;
    });
    return counts[0] !== undefined && counts[1] !== undefined ? counts[0] - counts[1] : undefined;
}

export function touchdownMarginFromPlays(game: Game, data: GameSummary) {
    const plays = data.scoringPlays;
    const last = plays?.[plays.length - 1];
    if (!plays || (last?.homeScore ?? 0) !== game.homeScore || (last?.awayScore ?? 0) !== game.awayScore) {
        throw new Error(`Incomplete scoring plays for game ${game.id}.`);
    }
    let margin = 0, home = 0, away = 0;
    for (const play of plays) {
        const type = play.scoringType?.abbreviation;
        if (!type) throw new Error(`Unclassified scoring play in game ${game.id}.`);
        const isHome = play.team?.id === game.homeTeamId;
        if (!isHome && play.team?.id !== game.awayTeamId) throw new Error(`Unknown scoring team in game ${game.id}.`);
        const points = isHome ? play.homeScore - home : play.awayScore - away;
        const other = isHome ? play.awayScore - away : play.homeScore - home;
        // ESPN usually bundles the conversion with the touchdown. A defensive
        // return on the try can also award points to the other club.
        const touchdown = type === 'TD';
        if (!Number.isInteger(points) || !Number.isInteger(other) || other < 0 || other > (touchdown ? 2 : 0)
            || points < (touchdown ? 6 : 1) || points > (touchdown ? 8 : 3)) {
            throw new Error(`Incomplete scoring sequence in game ${game.id}.`);
        }
        if (touchdown) margin += isHome ? 1 : -1;
        home = play.homeScore;
        away = play.awayScore;
    }
    return margin;
}

// A new final or a corrected score invalidates the team's cached total immediately.
const cache = new Map<string, { signature: string; net: number; expires: number }>();

export async function attachTouchdowns(year: number, teams: Team[], games: Game[]) {
    const finals = games.filter(game => game.isFinished);
    const totals = new Map<string, number>();
    const signatures = new Map<string, string>();
    await Promise.all(teams.map(async team => {
        const played = finals.filter(g => g.homeTeamId === team.id || g.awayTeamId === team.id);
        const signature = year + ':' + played.map(g => `${g.id}/${g.homeScore}/${g.awayScore}`).join(',');
        signatures.set(team.id, signature);
        if (!played.length) { totals.set(team.id, 0); return; }
        const cached = cache.get(team.id);
        if (cached?.signature === signature && cached.expires > Date.now()) {
            totals.set(team.id, cached.net);
            return;
        }
        try {
            const { data } = await axios.get<TeamStatistics>(`${NFL}/teams/${team.id}/statistics`, {
                params: { season: year, seasontype: 2 }, timeout: 5000,
            });
            const net = readTeamTouchdowns(data, year, played, team.id);
            if (net !== undefined) totals.set(team.id, net);
        } catch {
            // A game can be final before the season statistics are available.
        }
    }));
    const summaries = new Map<string, number>();
    async function replay(ids: Set<string>) {
        const missing = finals.filter(g => !summaries.has(g.id) && (ids.has(g.homeTeamId) || ids.has(g.awayTeamId)));
        // Bound requests during an aggregate feed outage. Each game is fetched once.
        for (let offset = 0; offset < missing.length; offset += 12) {
            await Promise.all(missing.slice(offset, offset + 12).map(async game => {
                const { data } = await axios.get<GameSummary>(`${NFL}/summary`, { params: { event: game.id }, timeout: 5000 });
                summaries.set(game.id, touchdownMarginFromPlays(game, data));
            }));
        }
        for (const id of ids) totals.set(id, 0);
        for (const game of finals) {
            const margin = summaries.get(game.id);
            if (margin === undefined) continue;
            if (ids.has(game.homeTeamId)) totals.set(game.homeTeamId, totals.get(game.homeTeamId)! + margin);
            if (ids.has(game.awayTeamId)) totals.set(game.awayTeamId, totals.get(game.awayTeamId)! - margin);
        }
    }
    const unresolved = new Set(teams.filter(t => !totals.has(t.id)).map(t => t.id));
    if (unresolved.size) await replay(unresolved);
    if ([...totals.values()].reduce((sum, net) => sum + net, 0) !== 0) {
        await replay(new Set(teams.map(t => t.id)));
    }
    for (const team of teams) {
        team.netTouchdowns = totals.get(team.id)!;
        cache.set(team.id, { signature: signatures.get(team.id)!, net: team.netTouchdowns, expires: Date.now() + 300000 });
    }
}
