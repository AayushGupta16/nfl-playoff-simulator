import type { Game, Team } from '../types';
import { runSimulation } from './monteCarlo';

export interface SimRequest {
    teams: Team[];
    games: Game[];
    count: number;
    odds: [string, number][];
    elos: [string, number][];
    picks: [string, string][];
    seed?: number;
}

export interface SimResponse {
    playoffProbabilities: number[];
    logWeightSum: number;
}

self.onmessage = (event: MessageEvent<SimRequest>) => {
    const { teams, games, count, odds, elos, picks, seed } = event.data;
    const result = runSimulation(teams, games, count, new Map(odds), new Map(elos), new Map(picks), {}, seed);
    const probabilities = new Map(result.teamResults.map(t => [t.teamId, t.playoffProb]));
    self.postMessage({
        playoffProbabilities: teams.map(t => probabilities.get(t.id)!),
        logWeightSum: result.logWeightSum,
    } satisfies SimResponse);
};
