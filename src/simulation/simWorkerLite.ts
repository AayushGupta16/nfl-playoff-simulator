/**
 * Lightweight simulation worker for parallel execution.
 * Returns raw counts (not probabilities) for aggregation.
 */
import { runSimulation } from './monteCarlo';

export interface SimRequest {
    teams: unknown[];
    games: unknown[];
    count: number;
    odds: [string, number][];
    elos: [string, number][];
    picks: [string, string][];
}

export interface SimResponse {
    // Raw counts per team (indexed by team position in input array)
    madePlayoffs: number[];
    wonDivision: number[];
    madeWildcard: number[];
    wonFirstSeed: number[];
    totalSims: number;
}

self.onmessage = (e: MessageEvent<SimRequest>) => {
    const { teams, games, count, odds, elos, picks } = e.data;
    
    const oddsMap = new Map<string, number>(odds);
    const eloMap = new Map<string, number>(elos);
    const picksMap = new Map<string, string>(picks);
    
    // Run simulation
    const { teamResults } = runSimulation(
        teams as Parameters<typeof runSimulation>[0],
        games as Parameters<typeof runSimulation>[1],
        count,
        oddsMap,
        eloMap,
        picksMap
    );
    
    // Extract raw counts (teamResults is sorted by playoffProb, we need original order)
    // Create a map for quick lookup
    const resultMap = new Map(teamResults.map(r => [r.teamId, r]));
    
    const response: SimResponse = {
        madePlayoffs: (teams as { id: string }[]).map(t => resultMap.get(t.id)?.madePlayoffs ?? 0),
        wonDivision: (teams as { id: string }[]).map(t => resultMap.get(t.id)?.wonDivision ?? 0),
        madeWildcard: (teams as { id: string }[]).map(t => resultMap.get(t.id)?.madeWildcard ?? 0),
        wonFirstSeed: (teams as { id: string }[]).map(t => resultMap.get(t.id)?.wonFirstSeed ?? 0),
        totalSims: count,
    };
    
    self.postMessage(response);
};

