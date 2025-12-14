import { runSimulation } from './monteCarlo';
import type { Team, Game } from '../types';

export interface LeverageNode {
    playoffProb: number;
    gameId?: string; // The game DECIDED at this node to reach children (or next game to be decided)
    opponentId?: string; // Opponent in the next game
    opponentName?: string; // Opponent Name
    opponentLogo?: string; // Opponent Logo
    isWin?: boolean; // Whether this node represents a WIN or LOSS outcome from the parent
    week?: number;
    
    // Children
    winBranch?: LeverageNode; // Outcome if team WINS the next game
    lossBranch?: LeverageNode; // Outcome if team LOSES the next game
}

interface TreeContext {
    teamId: string;
    allTeams: Team[];
    allGames: Game[];
    baseOdds: Map<string, number>;
    baseElos: Map<string, number>;
    simCount: number;
}

// Wrapper to setup recursion
export const generateLeverageTree = (
    teamId: string,
    teams: Team[],
    games: Game[],
    odds: Map<string, number>,
    elos: Map<string, number>,
    simCount: number = 500 // Lower sim count for tree nodes for speed
): LeverageNode => {
    // 1. Identify relevant upcoming games for this team
    const teamGames = games
        .filter(g => !g.isFinished && (g.homeTeamId === teamId || g.awayTeamId === teamId))
        .sort((a, b) => a.week - b.week)
        .slice(0, 4); // Max 4 games
        
    const ctx: TreeContext = {
        teamId,
        allTeams: teams,
        allGames: games,
        baseOdds: odds,
        baseElos: elos,
        simCount
    };
    
    return buildTreeRecursive(ctx, teamGames, 0, new Map());
};

const buildTreeRecursive = (
    ctx: TreeContext,
    games: Game[],
    index: number,
    picks: Map<string, string>
): LeverageNode => {
    // Run sim for current state
    const { teamResults } = runSimulation(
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
    winPicks.set(game.id, ctx.teamId); // Force win for team
    node.winBranch = {
        ...buildTreeRecursive(ctx, games, index + 1, winPicks),
        isWin: true
    };
    
    // LOSS Branch
    const lossPicks = new Map(picks);
    lossPicks.set(game.id, opponentId); // Force win for opponent
    node.lossBranch = {
        ...buildTreeRecursive(ctx, games, index + 1, lossPicks),
        isWin: false
    };
    
    return node;
};

