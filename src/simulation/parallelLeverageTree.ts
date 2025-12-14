/**
 * Parallel leverage tree generation using a pool of simulation workers.
 * Speeds up tree generation by running simulations across multiple threads.
 */
import type { Team, Game, SimulationResult } from '../types';
import type { SimRequest, SimResponse } from './simWorkerLite';

export interface LeverageNode {
    playoffProb: number;
    gameId?: string;
    opponentId?: string;
    opponentName?: string;
    opponentLogo?: string;
    isWin?: boolean;
    week?: number;
    winBranch?: LeverageNode;
    lossBranch?: LeverageNode;
}

const DEFAULT_POOL_SIZE = 4;

interface WorkerPool {
    workers: Worker[];
    available: Worker[];
    pending: Map<Worker, { resolve: (r: SimResponse) => void; reject: (e: unknown) => void }>;
}

let pool: WorkerPool | null = null;

function getOrCreatePool(size: number = DEFAULT_POOL_SIZE): WorkerPool {
    if (pool && pool.workers.length === size) return pool;
    
    // Terminate existing pool if size changed
    if (pool) {
        pool.workers.forEach(w => w.terminate());
    }
    
    const workers: Worker[] = [];
    for (let i = 0; i < size; i++) {
        const worker = new Worker(new URL('./simWorkerLite.ts', import.meta.url), { type: 'module' });
        workers.push(worker);
    }
    
    pool = {
        workers,
        available: [...workers],
        pending: new Map(),
    };
    
    // Setup message handlers
    for (const worker of workers) {
        worker.onmessage = (e: MessageEvent<SimResponse>) => {
            const callbacks = pool!.pending.get(worker);
            if (callbacks) {
                pool!.pending.delete(worker);
                pool!.available.push(worker);
                callbacks.resolve(e.data);
            }
        };
        worker.onerror = (err) => {
            const callbacks = pool!.pending.get(worker);
            if (callbacks) {
                pool!.pending.delete(worker);
                pool!.available.push(worker);
                callbacks.reject(err);
            }
        };
    }
    
    return pool;
}

async function getWorker(p: WorkerPool): Promise<Worker> {
    if (p.available.length > 0) {
        return p.available.pop()!;
    }
    // Wait for a worker to become available
    return new Promise((resolve) => {
        const check = () => {
            if (p.available.length > 0) {
                resolve(p.available.pop()!);
            } else {
                setTimeout(check, 5);
            }
        };
        check();
    });
}

async function runParallelSimulation(
    p: WorkerPool,
    teams: Team[],
    games: Game[],
    simCount: number,
    odds: Map<string, number>,
    elos: Map<string, number>,
    picks: Map<string, string>
): Promise<{ teamResults: Pick<SimulationResult, 'teamId' | 'playoffProb'>[] }> {
    const numWorkers = p.workers.length;
    const chunkSize = Math.ceil(simCount / numWorkers);
    
    // Prepare request data (shared across all workers)
    const baseRequest: Omit<SimRequest, 'count'> = {
        teams: teams as unknown[],
        games: games as unknown[],
        odds: Array.from(odds.entries()),
        elos: Array.from(elos.entries()),
        picks: Array.from(picks.entries()),
    };
    
    // Dispatch to workers
    const promises: Promise<SimResponse>[] = [];
    let remaining = simCount;
    
    for (let i = 0; i < numWorkers && remaining > 0; i++) {
        const count = Math.min(chunkSize, remaining);
        remaining -= count;
        
        const worker = await getWorker(p);
        const promise = new Promise<SimResponse>((resolve, reject) => {
            p.pending.set(worker, { resolve, reject });
            worker.postMessage({ ...baseRequest, count } as SimRequest);
        });
        promises.push(promise);
    }
    
    // Wait for all and aggregate
    const results = await Promise.all(promises);
    
    // Sum up counts
    const totalMadePlayoffs = new Array(teams.length).fill(0);
    const totalSims = results.reduce((sum, r) => sum + r.totalSims, 0);
    
    for (const r of results) {
        for (let i = 0; i < teams.length; i++) {
            totalMadePlayoffs[i] += r.madePlayoffs[i];
        }
    }
    
    // Build minimal results (just what we need for leverage tree)
    const teamResults = teams.map((t, i) => ({
        teamId: t.id,
        playoffProb: totalMadePlayoffs[i] / totalSims,
    }));
    
    return { teamResults };
}

interface TreeContext {
    pool: WorkerPool;
    teamId: string;
    allTeams: Team[];
    allGames: Game[];
    baseOdds: Map<string, number>;
    baseElos: Map<string, number>;
    simCount: number;
}

async function buildTreeRecursive(
    ctx: TreeContext,
    games: Game[],
    index: number,
    picks: Map<string, string>
): Promise<LeverageNode> {
    // Run parallel simulation for current state
    const { teamResults } = await runParallelSimulation(
        ctx.pool,
        ctx.allTeams,
        ctx.allGames,
        ctx.simCount,
        ctx.baseOdds,
        ctx.baseElos,
        picks
    );
    
    const prob = teamResults.find(t => t.teamId === ctx.teamId)?.playoffProb ?? 0;
    
    const node: LeverageNode = {
        playoffProb: prob
    };
    
    // If no more games to decide, return leaf
    if (index >= games.length) {
        return node;
    }
    
    const game = games[index];
    const opponentId = game.homeTeamId === ctx.teamId ? game.awayTeamId : game.homeTeamId;
    const opponent = ctx.allTeams.find(t => t.id === opponentId);
    
    node.gameId = game.id;
    node.opponentId = opponentId;
    node.opponentName = opponent?.name ?? opponentId;
    node.opponentLogo = opponent?.logo;
    node.week = game.week;
    
    // WIN Branch
    const winPicks = new Map(picks);
    winPicks.set(game.id, ctx.teamId);
    
    // LOSS Branch
    const lossPicks = new Map(picks);
    lossPicks.set(game.id, opponentId);
    
    // Build branches in parallel (both are independent)
    const [winBranch, lossBranch] = await Promise.all([
        buildTreeRecursive(ctx, games, index + 1, winPicks),
        buildTreeRecursive(ctx, games, index + 1, lossPicks),
    ]);
    
    node.winBranch = { ...winBranch, isWin: true };
    node.lossBranch = { ...lossBranch, isWin: false };
    
    return node;
}

/**
 * Generate a leverage tree using parallel simulation workers.
 * 
 * @param poolSize Number of workers to use (default: 4)
 */
export async function generateParallelLeverageTree(
    teamId: string,
    teams: Team[],
    games: Game[],
    odds: Map<string, number>,
    elos: Map<string, number>,
    simCount: number = 500,
    poolSize: number = DEFAULT_POOL_SIZE
): Promise<LeverageNode> {
    const pool = getOrCreatePool(poolSize);
    
    // Identify relevant upcoming games for this team
    const teamGames = games
        .filter(g => !g.isFinished && (g.homeTeamId === teamId || g.awayTeamId === teamId))
        .sort((a, b) => a.week - b.week)
        .slice(0, 4); // Max 4 games
    
    const ctx: TreeContext = {
        pool,
        teamId,
        allTeams: teams,
        allGames: games,
        baseOdds: odds,
        baseElos: elos,
        simCount
    };
    
    return buildTreeRecursive(ctx, teamGames, 0, new Map());
}

/**
 * Cleanup worker pool (call when done with tree generation).
 */
export function terminatePool(): void {
    if (pool) {
        pool.workers.forEach(w => w.terminate());
        pool = null;
    }
}

