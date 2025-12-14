// Elo rating system. All teams start at 1500; calibration adjusts based on Kalshi playoff odds.

const BASE_ELO = 1500;
export const HOME_FIELD_ADVANTAGE = 48; // ~57% home win rate
const K_FACTOR = 20;
const ELO_PER_WIN = 28;

export const winsToElo = (expectedWins: number): number => {
    return BASE_ELO + (expectedWins - 8.5) * ELO_PER_WIN;
};

export const eloToWins = (elo: number): number => {
    return 8.5 + (elo - BASE_ELO) / ELO_PER_WIN;
};

// P = 1 / (1 + 10^(-eloDiff/400))
export const calculateWinProbability = (
    teamElo: number,
    opponentElo: number,
    isHome: boolean
): number => {
    const hfa = isHome ? HOME_FIELD_ADVANTAGE : -HOME_FIELD_ADVANTAGE;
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
    winnerWasHome: boolean
): { newWinnerElo: number; newLoserElo: number; eloChange: number } => {
    const winnerExpected = calculateWinProbability(winnerElo, loserElo, winnerWasHome);
    const hfa = winnerWasHome ? HOME_FIELD_ADVANTAGE : -HOME_FIELD_ADVANTAGE;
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
    team1WasHome: boolean
): { newTeam1Elo: number; newTeam2Elo: number } => {
    const team1Expected = calculateWinProbability(team1Elo, team2Elo, team1WasHome);
    const eloChange = K_FACTOR * (0.5 - team1Expected);

    return {
        newTeam1Elo: team1Elo + eloChange,
        newTeam2Elo: team2Elo - eloChange
    };
};

// Elo fallback for games without Kalshi market data (UI display only)
export const applyEloOdds = (
    games: Array<{ id: string; homeTeamId: string; awayTeamId: string; isFinished: boolean }>,
    teams: Array<{ id: string; name: string; wins: number; losses: number; ties: number }>,
    kalshiOdds: Map<string, number>
): Map<string, number> => {
    const fallbackOdds = new Map<string, number>();

    const eloMap = new Map<string, number>();
    teams.forEach(t => {
        const total = t.wins + t.losses + t.ties;
        const winPct = total > 0 ? (t.wins + 0.5 * t.ties) / total : 0.5;
        eloMap.set(t.id, winsToElo(winPct * 17));
    });

    games.forEach(game => {
        if (game.isFinished || kalshiOdds.has(game.id)) return;
        if (!game.homeTeamId || !game.awayTeamId || game.homeTeamId === '-1') return;

        const homeElo = eloMap.get(game.homeTeamId);
        const awayElo = eloMap.get(game.awayTeamId);

        if (homeElo !== undefined && awayElo !== undefined) {
            fallbackOdds.set(game.id, calculateWinProbability(homeElo, awayElo, true));
        }
    });

    return fallbackOdds;
};

// All teams start at 1500. Calibration adjusts based on Kalshi playoff odds.
export const createBaselineEloMap = (teams: Array<{ id: string }>): Map<string, number> => {
    const eloMap = new Map<string, number>();
    teams.forEach(t => eloMap.set(t.id, BASE_ELO));
    console.log(`Initialized ${eloMap.size} teams at baseline Elo`);
    return eloMap;
};
