import type { Team } from '../types';
import { nflTeams } from '../services/nflTeams';

export function matchesTeamSearch(query: string, ...teams: (Team | undefined)[]) {
    const words = query.toLowerCase().trim().split(/\s+/);
    const names = teams.filter(team => team !== undefined).map(team =>
        [team.name, team.abbreviation, nflTeams[team.abbreviation]?.marketCode].join(' ')
    ).join(' ').toLowerCase();
    return words.every(word => names.includes(word));
}
