import { nflTeams } from './nflTeams.js';
import axios from 'axios';
import { attachTouchdowns } from './touchdownService.js';
import type { Team, Game } from '../types.js';

const SCOREBOARD_URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';

export function nflSeasonYear(date = new Date()): number {
    // January and February belong to the season that started the previous fall.
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', year: 'numeric', month: 'numeric',
    }).formatToParts(date);
    const year = Number(parts.find(part => part.type === 'year')!.value);
    const month = Number(parts.find(part => part.type === 'month')!.value);
    return month <= 2 ? year - 1 : year;
}

interface Competitor {
    homeAway: string;
    team: { id: string; displayName: string; abbreviation: string; logo?: string };
    score?: string;
}

interface ScoreboardEvent {
    id: string;
    season: { year: number; type: number };
    week: { number: number };
    date: string;
    status: { type: { completed: boolean; name: string } };
    competitions: { competitors: Competitor[]; neutralSite?: boolean; timeValid?: boolean }[];
}

function recordFinal(team: Team, opponent: Team, winner: string) {
    const outcome = winner === 'TIE' ? 'ties' : winner === team.id ? 'wins' : 'losses';
    team[outcome]++;
    if (team.conference !== opponent.conference) return;
    if (outcome === 'wins') team.conferenceWins++;
    if (outcome === 'losses') team.conferenceLosses++;
    if (outcome === 'ties') team.conferenceTies++;
    if (team.division !== opponent.division) return;
    if (outcome === 'wins') team.divisionWins++;
    if (outcome === 'losses') team.divisionLosses++;
    if (outcome === 'ties') team.divisionTies++;
}

export function buildSeason(seasonYear: number, events: ScoreboardEvent[]) {
    const teams = new Map<string, Team>();
    const games: Game[] = [];
    const scheduled = new Map<string, number>();
    const ids = new Set<string>();

    function register({ team }: Competitor) {
        const mapping = nflTeams[team.abbreviation];
        if (!mapping || !team.id) throw new Error('ESPN returned an unknown NFL team.');
        if (!teams.has(team.id)) {
            teams.set(team.id, {
                id: team.id, abbreviation: team.abbreviation, name: team.displayName, logo: team.logo,
                conference: mapping.conference, division: mapping.division, wins: 0, losses: 0, ties: 0, divisionWins: 0, divisionLosses: 0,
                divisionTies: 0, conferenceWins: 0, conferenceLosses: 0, conferenceTies: 0,
            });
        }
        scheduled.set(team.id, (scheduled.get(team.id) ?? 0) + 1);
        return teams.get(team.id)!;
    }

    for (const event of events) {
        if (event.season.year !== seasonYear || event.season.type !== 2) continue;
        const week = event.week.number;
        const competition = event.competitions[0];
        const home = competition?.competitors.find(c => c.homeAway === 'home');
        const away = competition?.competitors.find(c => c.homeAway === 'away');
        if (!home || !away || home.team.id === away.team.id || !event.id || ids.has(event.id)
            || !Number.isInteger(week) || week < 1 || week > 18 || !Number.isFinite(Date.parse(event.date))) {
            throw new Error(`Invalid game in the ${seasonYear} NFL schedule.`);
        }
        ids.add(event.id);
        const h = register(home);
        const a = register(away);
        if (['STATUS_CANCELED', 'STATUS_CANCELLED'].includes(event.status.type.name)) continue;

        const game: Game = {
            id: event.id, week, date: event.date, homeTeamId: h.id, awayTeamId: a.id,
            homeTeamName: h.name, awayTeamName: a.name, neutralSite: competition.neutralSite === true,
            isFinished: event.status.type.completed, homeWinProb: 0.5, kickoffTimeKnown: competition.timeValid,
        };
        if (game.isFinished) {
            if (!/^\d+$/.test(home.score ?? '') || !/^\d+$/.test(away.score ?? '')) {
                throw new Error(`Missing final score for ${a.name} at ${h.name}.`);
            }
            game.homeScore = Number(home.score);
            game.awayScore = Number(away.score);
            game.winnerId = game.homeScore === game.awayScore ? 'TIE' : game.homeScore > game.awayScore ? h.id : a.id;
            recordFinal(h, a, game.winnerId);
            recordFinal(a, h, game.winnerId);
        }
        games.push(game);
    }
    if (teams.size !== 32 || [...scheduled.values()].some(count => count !== 17)) {
        throw new Error(`ESPN has not supplied a complete ${seasonYear} regular-season schedule.`);
    }
    games.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    return { seasonYear, teams: [...teams.values()], games, currentWeek: games.find(g => !g.isFinished)?.week ?? null };
}

export async function fetchSeason(seasonYear = nflSeasonYear()) {
    const weeks = await Promise.all(Array.from({ length: 18 }, async (_, index) => {
        const week = index + 1;
        const { data } = await axios.get<{ events: ScoreboardEvent[] }>(SCOREBOARD_URL, {
            params: { dates: seasonYear, seasontype: 2, week }, timeout: 15000,
        });
        return data.events.filter(e => e.week?.number === week);
    }));
    const season = buildSeason(seasonYear, weeks.flat());
    await attachTouchdowns(seasonYear, season.teams, season.games);
    return season;
}
