import type { Game, Team } from '../types';
import fits from './data/schedule-fits.json';

const hourMs = 3_600_000;
const pacific = new Set(['SF', 'SEA', 'LAR', 'LAC', 'LV', 'OAK', 'SD']);
const central = new Set(['GB', 'CHI', 'MIN', 'KC', 'DAL', 'HOU', 'TEN', 'NO', 'STL']);

function teamZone(team: string, season: number) {
    if (central.has(team) || (team === 'LAR' && season <= 2015)) return 'America/Chicago';
    if (pacific.has(team)) return 'America/Los_Angeles';
    if (team === 'DEN') return 'America/Denver';
    if (team === 'ARI') return 'America/Phoenix';
    return 'America/New_York';
}

const clocks = new Map<string, Intl.DateTimeFormat>();
function localHour(time: number, zone: string) {
    let clock = clocks.get(zone);
    if (!clock) {
        clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
        clocks.set(zone, clock);
    }
    const [hour, minute] = clock.format(time).split(':').map(Number);
    return hour + minute / 60;
}

function restDays(previous: number | undefined, kickoff: number) {
    if (previous === undefined) return 7;
    const days = (kickoff - previous) / (24 * hourMs);
    // The training code rounds an exact half day to the nearest even day.
    const whole = Math.floor(days);
    return Math.min(15, days - whole === 0.5 ? whole + whole % 2 : Math.round(days));
}

/** Price schedule effects once per season load, outside the Monte Carlo loop. */
export function withScheduleAdjustments(season: number, teams: Pick<Team, 'id' | 'abbreviation'>[], games: Game[]): Game[] {
    // Each row was fitted only on earlier completed seasons. Carry the latest fit forward.
    const fitYear = Object.keys(fits).map(Number).filter(y => y <= season).sort((a, b) => b - a)[0];
    if (fitYear === undefined) return games;
    const fit = fits[String(fitYear) as keyof typeof fits];
    const zones = new Map(teams.map(t => [t.id, teamZone(t.abbreviation, season)]));
    const previous = new Map<string, number>();
    const adjusted = new Map<string, number>();

    for (const game of [...games].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
        const kick = Date.parse(game.date);
        const east = localHour(kick, 'America/New_York');
        // Older season payloads store ESPN's TBD time as midnight Eastern.
        const known = game.kickoffTimeKnown ?? (game.isFinished || east !== 0);
        const restTime = known ? kick : kick + (12 - east) * hourMs;
        const homeDays = restDays(previous.get(game.homeTeamId), restTime);
        const awayDays = restDays(previous.get(game.awayTeamId), restTime);
        previous.set(game.homeTeamId, restTime);
        previous.set(game.awayTeamId, restTime);

        if (game.isFinished) continue;
        let points = fit.restDay * (homeDays - awayDays);
        if (!game.neutralSite) {
            const home = localHour(kick, zones.get(game.homeTeamId)!);
            const away = localHour(kick, zones.get(game.awayTeamId)!);
            // Wrap the clock difference across midnight. NFL home time zones span three hours.
            const shift = (home - away + 36) % 24 - 12;
            points += fit.zoneHour * shift;
            if (known) points += fit.earlyHour * (Math.max(0, 13 - away) - Math.max(0, 13 - home));
        }
        adjusted.set(game.id, points);
    }
    return games.map(g => g.isFinished ? g : { ...g, homeScheduleElo: adjusted.get(g.id)! });
}
