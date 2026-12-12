import type { Game, Team } from '../types';

const BASE_ELO = 1500;
export const HOME_FIELD_ADVANTAGE = 48; // ~57% home win rate
const K_FACTOR = 20;
// P = 1 / (1 + 10^(-eloDiff/400))
export const calculateWinProbability = (
    teamElo: number,
    opponentElo: number,
    isHome: boolean,
    neutralSite = false
): number => {
    const hfa = neutralSite ? 0 : isHome ? HOME_FIELD_ADVANTAGE : -HOME_FIELD_ADVANTAGE;
    const diff = teamElo - opponentElo + hfa;
    const prob = 1 / (1 + Math.pow(10, -diff / 400));
    return Math.max(0.01, Math.min(0.99, prob));
};

// MOV multiplier: ln(|PD| + 1) * autocorrelation adjustment
export const calculateMOVMultiplier = (
    pointDiff: number,
    winnerEloDiff: number
): number => {
    const movBase = Math.log(Math.abs(pointDiff) + 1);
    const autocorrelation = 2.2 / ((winnerEloDiff * 0.001) + 2.2);
    return movBase * autocorrelation;
};

export const updateEloAfterGame = (
    winnerElo: number,
    loserElo: number,
    pointDiff: number,
    winnerWasHome: boolean,
    neutralSite = false
): { newWinnerElo: number; newLoserElo: number; eloChange: number } => {
    const winnerExpected = calculateWinProbability(winnerElo, loserElo, winnerWasHome, neutralSite);
    const hfa = neutralSite ? 0 : winnerWasHome ? HOME_FIELD_ADVANTAGE : -HOME_FIELD_ADVANTAGE;
    const eloDiffWinner = winnerElo - loserElo + hfa;
    const movMultiplier = calculateMOVMultiplier(pointDiff, eloDiffWinner);
    const eloChange = K_FACTOR * (1 - winnerExpected) * movMultiplier;

    return {
        newWinnerElo: winnerElo + eloChange,
        newLoserElo: loserElo - eloChange,
        eloChange
    };
};

export const updateEloAfterTie = (
    team1Elo: number,
    team2Elo: number,
    team1WasHome: boolean,
    neutralSite = false
): { newTeam1Elo: number; newTeam2Elo: number } => {
    const team1Expected = calculateWinProbability(team1Elo, team2Elo, team1WasHome, neutralSite);
    const eloChange = K_FACTOR * (0.5 - team1Expected);

    return {
        newTeam1Elo: team1Elo + eloChange,
        newTeam2Elo: team2Elo - eloChange
    };
};

// Replay completed games once, in kickoff order, to initialize the current ratings.
export function createBaselineEloMap(teams: Team[], games: Game[]) {
    const ratings = new Map(teams.map(t => [t.id, BASE_ELO]));
    for (const game of games.filter(g => g.isFinished).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
        const { homeTeamId: home, awayTeamId: away, winnerId, neutralSite } = game;
        if (winnerId === 'TIE') {
            const tie = updateEloAfterTie(ratings.get(home)!, ratings.get(away)!, true, neutralSite);
            ratings.set(home, tie.newTeam1Elo);
            ratings.set(away, tie.newTeam2Elo);
        } else if (winnerId && game.homeScore !== undefined && game.awayScore !== undefined) {
            const loser = winnerId === home ? away : home;
            const result = updateEloAfterGame(ratings.get(winnerId)!, ratings.get(loser)!,
                game.homeScore - game.awayScore, winnerId === home, neutralSite);
            ratings.set(winnerId, result.newWinnerElo);
            ratings.set(loser, result.newLoserElo);
        }
    }
    return ratings;
}

export function homeGameProbability(game: Game, homeElo: number, awayElo: number) {
    return calculateWinProbability(homeElo + (game.homeScheduleElo ?? 0), awayElo, true, game.neutralSite);
}

export function gameOddsForDisplay(games: Game[], ratings: Map<string, number>, market: Map<string, number>) {
    const odds = new Map(market);
    for (const game of games) {
        if (game.isFinished || odds.has(game.id)) continue;
        odds.set(game.id, homeGameProbability(game, ratings.get(game.homeTeamId)!, ratings.get(game.awayTeamId)!));
    }
    return odds;
}
