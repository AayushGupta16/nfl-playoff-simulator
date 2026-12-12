import type { Game, SimulationResult, Team } from '../types';
import { runSimulation } from './monteCarlo';
import { generateLeverageTree, type LeverageNode } from './leverageTree';

type SeasonInput = { teams: Team[]; games: Game[]; odds: Map<string, number>; ratings: Map<string, number> };
type SimulationInput = { count: number; picks: Map<string, string> };
export type WorkerRequest = SeasonInput & (
    ({ action: 'SIMULATE'; seed: number } & SimulationInput) |
    ({ action: 'GENERATE_TREE'; teamId: string; seed: number } & SimulationInput)
);
export type WorkerReply =
    | { type: 'SUCCESS'; results: SimulationResult[]; simulatedOdds: Map<string, number> }
    | { type: 'TREE_COMPLETE'; rootNode: LeverageNode }
    | { type: 'ERROR'; error: string };

function execute(req: WorkerRequest): WorkerReply {
    const { teams, games, odds, ratings } = req;
    switch (req.action) {
        case 'GENERATE_TREE':
            return { type: 'TREE_COMPLETE', rootNode: generateLeverageTree(req.teamId, teams, games, odds, ratings, req.count, req.picks, req.seed) };
        case 'SIMULATE': {
            const result = runSimulation(teams, games, req.count, odds, ratings, req.picks, {}, req.seed);
            return { type: 'SUCCESS', results: result.teamResults, simulatedOdds: result.simulatedOdds };
        }
    }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
    try { self.postMessage(execute(event.data)); }
    catch (error) { self.postMessage({ type: 'ERROR', error: error instanceof Error ? error.message : String(error) } satisfies WorkerReply); }
};
