/**
 * Parallel leverage tree generation using a pool of simulation workers.
 * Speeds up tree generation by running simulations across multiple threads.
 */
import type { Team, Game, SimulationResult } from '../types';
import type { SimRequest, SimResponse } from './simWorkerLite';

import { seasonDrawSeed } from '../utils/seededRandom';
import type { LeverageNode } from './leverageTree';

const DEFAULT_POOL_SIZE = 4;

interface Job {
    request: SimRequest;
    resolve: (result: SimResponse) => void;
    reject: (error: unknown) => void;
}

interface WorkerPool {
    workers: Worker[];
    available: Worker[];
    pending: Map<Worker, Job>;
    queue: Job[];
}

let pool: WorkerPool | null = null;

function dispatch(p: WorkerPool) {
    while (p.available.length && p.queue.length) {
        const worker = p.available.pop()!;
        const job = p.queue.shift()!;
        p.pending.set(worker, job);
        worker.postMessage(job.request);
    }
}

function getOrCreatePool(size: number): WorkerPool {
    if (!Number.isSafeInteger(size) || size < 1) throw new Error('Invalid worker count.');
    if (pool?.workers.length === size) return pool;
    terminatePool();
    const p: WorkerPool = { workers: [], available: [], pending: new Map(), queue: [] };
    pool = p;
    for (let i = 0; i < size; i++) {
        const worker = new Worker(new URL('./simWorkerLite.ts', import.meta.url), { type: 'module' });
        p.workers.push(worker);
        p.available.push(worker);
        worker.onmessage = (event: MessageEvent<SimResponse>) => {
            const job = p.pending.get(worker);
            if (!job) return;
            p.pending.delete(worker);
            p.available.push(worker);
            job.resolve(event.data);
            dispatch(p);
        };
        worker.onerror = event => {
            if (pool === p) terminatePool(new Error(event.message || 'Simulation worker failed.'));
        };
    }
    return p;
}

async function runParallelSimulation(
    p: WorkerPool,
    teams: Team[],
    games: Game[],
    simCount: number,
    odds: Map<string, number>,
    elos: Map<string, number>,
    picks: Map<string, string>,
    seed?: number
): Promise<{ teamResults: Pick<SimulationResult, 'teamId' | 'playoffProb'>[] }> {
    if (p !== pool) throw new Error('Simulation worker pool closed.');
    const numWorkers = p.workers.length;
    const chunkSize = Math.ceil(simCount / numWorkers);
    
    // Prepare request data (shared across all workers)
    const baseRequest: Omit<SimRequest, 'count'> = {
        teams, games,
        odds: Array.from(odds.entries()),
        elos: Array.from(elos.entries()),
        picks: Array.from(picks.entries()),
    };
    
    // Dispatch to workers
    const promises: Promise<SimResponse>[] = [];
    let remaining = simCount;
    
    for (let i = 0; i < numWorkers && remaining > 0; i++) {
        const count = Math.min(chunkSize, remaining);
        const chunkSeed = seed === undefined ? undefined : seasonDrawSeed(seed, simCount - remaining);
        remaining -= count;
        
        promises.push(new Promise<SimResponse>((resolve, reject) => {
            p.queue.push({ request: { ...baseRequest, count, seed: chunkSeed }, resolve, reject });
        }));
    }
    dispatch(p);

    // Wait for all and aggregate
    const results = await Promise.all(promises);
    
    const maxLogWeight = Math.max(...results.map(r => r.logWeightSum));
    const masses = results.map(r => Math.exp(r.logWeightSum - maxLogWeight));
    const total = masses.reduce((sum, mass) => sum + mass, 0);
    const teamResults = teams.map((t, i) => ({
        teamId: t.id,
        playoffProb: results.reduce((sum, r, j) => sum + masses[j] * r.playoffProbabilities[i], 0) / total,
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
    seed?: number;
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
        picks, ctx.seed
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
    poolSize: number = DEFAULT_POOL_SIZE,
    seed?: number
): Promise<LeverageNode> {
    if (!Number.isSafeInteger(simCount) || simCount < 1 || simCount > 0xffffffff) throw new Error('Invalid simulation count.');
    const pool = getOrCreatePool(poolSize);
    
    // Identify relevant upcoming games for this team
    const teamGames = games
        .filter(g => !g.isFinished && (g.homeTeamId === teamId || g.awayTeamId === teamId))
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.week - b.week)
        .slice(0, 4); // Max 4 games
    
    const ctx: TreeContext = {
        pool,
        teamId,
        allTeams: teams,
        allGames: games,
        baseOdds: odds,
        baseElos: elos,
        simCount, seed
    };
    
    return buildTreeRecursive(ctx, teamGames, 0, new Map());
}

/**
 * Cleanup worker pool (call when done with tree generation).
 */
export function terminatePool(reason = new Error('Simulation worker pool closed.')): void {
    if (!pool) return;
    pool.workers.forEach(worker => worker.terminate());
    for (const job of [...pool.pending.values(), ...pool.queue]) job.reject(reason);
    pool.pending.clear();
    pool.queue.length = 0;
    pool = null;
}
