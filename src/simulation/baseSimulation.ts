/**
 * Monte Carlo simulation for NFL playoff projections.
 *
 * Simulates the remaining season N times to estimate playoff probabilities.
 * Uses available game prices and a path-dependent Elo rating for every club.
 */

import type { Team, Game, SimulationResult } from '../types';
import { seededRandom, seasonDrawSeed } from '../utils/seededRandom';
import { sortTeams, type TeamStatsMap, type SeasonStats } from './tieBreakers';
import { calculateWinProbability, homeGameProbability } from '../services/eloService';
import { buildScoringTable, type ScoringTable } from './scoring';
import { computeScheduleStrength } from './scheduleStrength';

const K_FACTOR = 20;
const TIE_PROB = 0.003; // Approx 1 tie per season (1/272 ≈ 0.0037)

export type EloUpdateConfig = {
    /** Base K-factor used for in-simulation Elo updates (default: 20). */
    baseK?: number;
    /**
     * Upset exponent (gamma) applied to (1 - expected).
     * - 1.0 => standard Elo
     * - >1  => amplify underdog wins, dampen favorite wins
     */
    upsetExponent?: number;
    /**
     * Optional dynamic-K scaling with Elo gap:
     * K_effective = baseK * clamp(1 + kEloGapMultiplier * (|eloDiff| / kEloGapScale), 0, maxKMultiplier)
     */
    kEloGapMultiplier?: number;
    kEloGapScale?: number; // Elo points, default 400
    maxKMultiplier?: number; // default 3
};

type SimulatedConference = { winners: readonly Team[]; wildcards: readonly Team[] };
type SeasonObserver = (
    games: ReadonlyMap<string, string>, afc: SimulatedConference, nfc: SimulatedConference, logPickProbability: number
) => void;

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

// --- HELPERS ---

export const eloDiffToWinProb = (diff: number): number => {
    return 1 / (1 + Math.pow(10, -diff / 400));
};

export const winProbToEloDiff = (prob: number): number => {
    const p = Math.max(0.01, Math.min(0.99, prob));
    return -400 * Math.log10(1 / p - 1);
};

// --- MAIN SIMULATION ---

/**
 * Run Monte Carlo simulation.
 *
 * @param initialTeams - Current team standings
 * @param allGames - All games (completed and remaining)
 * @param numSimulations - Number of simulations to run
 * @param oddsMap - Kalshi game-level odds (gameId -> home win probability)
 * @param startingRatings - Starting Elo ratings (teamId -> Elo)
 * @param userPicks - User-selected game outcomes (gameId -> winnerId)
 */
export const runBaseSimulation = (
    initialTeams: Team[],
    allGames: Game[],
    numSimulations: number,
    oddsMap: Map<string, number>,
    startingRatings: Map<string, number>,
    userPicks: Map<string, string> = new Map(),
    eloUpdateConfig: EloUpdateConfig = {},
    randomSource: (() => number) | number = Math.random,
    observeSeason?: SeasonObserver
): { teamResults: SimulationResult[], simulatedOdds: Map<string, number> } => {
    if (!Number.isSafeInteger(numSimulations) || numSimulations < 1 || numSimulations > 0xffffffff) {
        throw new Error('Simulation count must be a positive integer within the counter range.');
    }
    if (startingRatings.size === 0) {
        throw new Error('Starting Elo ratings are required.');
    }

    // Validate all teams have Elo ratings
    for (const team of initialTeams) {
        if (!Number.isFinite(startingRatings.get(team.id))) {
            throw new Error(`Invalid starting Elo for team: ${team.name} (${team.id})`);
        }
    }

    // Use typed arrays for result tracking (faster than Map for numeric counters)
    const teamIds = initialTeams.map(t => t.id);
    const teamIdToIdx = new Map<string, number>();
    teamIds.forEach((id, idx) => teamIdToIdx.set(id, idx));

    const numTeams = initialTeams.length;
    const madePlayoffs = new Uint32Array(numTeams);
    const wonDivision = new Uint32Array(numTeams);
    const madeWildcard = new Uint32Array(numTeams);
    const wonFirstSeed = new Uint32Array(numTeams);

    // Track home wins for simulated odds
    const remainingGames = allGames.filter(g => !g.isFinished);
    const gameIdToIdx = new Map<string, number>();
    remainingGames.forEach((g, idx) => gameIdToIdx.set(g.id, idx));
    const gameHomeWins = new Uint32Array(remainingGames.length);
    const gameTies = new Uint32Array(remainingGames.length);

    // Pre-build schedule lookups and initial wins
    const scheduleMap = new Map<string, string[]>();
    const teamGamesMap = new Map<string, Game[]>();
    const initialWinsAgainst = new Map<string, string[]>();

    initialTeams.forEach(t => {
        scheduleMap.set(t.id, []);
        teamGamesMap.set(t.id, []);
        initialWinsAgainst.set(t.id, []);
    });

    allGames.forEach(g => {
        scheduleMap.get(g.homeTeamId)?.push(g.awayTeamId);
        scheduleMap.get(g.awayTeamId)?.push(g.homeTeamId);
        teamGamesMap.get(g.homeTeamId)?.push(g);
        teamGamesMap.get(g.awayTeamId)?.push(g);

        if (g.isFinished && g.winnerId) {
            if (g.winnerId === g.homeTeamId) {
                initialWinsAgainst.get(g.homeTeamId)?.push(g.awayTeamId);
            } else if (g.winnerId === g.awayTeamId) {
                initialWinsAgainst.get(g.awayTeamId)?.push(g.homeTeamId);
            }
        }
    });

    // Track finished game results
    const finishedResults = new Map<string, string>();
    allGames.filter(g => g.isFinished && g.winnerId).forEach(g => {
        finishedResults.set(g.id, g.winnerId!);
    });

    // In-sim Elo update params (kept outside hot loops)
    const baseK = eloUpdateConfig.baseK ?? K_FACTOR;
    const upsetExponent = eloUpdateConfig.upsetExponent ?? 1;
    const kEloGapMultiplier = eloUpdateConfig.kEloGapMultiplier ?? 0;
    const kEloGapScale = eloUpdateConfig.kEloGapScale ?? 400;
    const maxKMultiplier = eloUpdateConfig.maxKMultiplier ?? 3;
    const getKEffective = (eloDiff: number): number => {
        const mult = 1 + kEloGapMultiplier * (Math.abs(eloDiff) / kEloGapScale);
        return baseK * clamp(mult, 0, maxKMultiplier);
    };

    // Pre-build team lookup for O(1) access in hot loop
    const teamById = new Map<string, Team>();
    initialTeams.forEach(t => teamById.set(t.id, t));

    // Pre-compute conference/division info for games to avoid repeated property access
    const gameInfo = remainingGames.map(g => {
        const home = teamById.get(g.homeTeamId)!;
        const away = teamById.get(g.awayTeamId)!;
        const probability = oddsMap.get(g.id);
        if (probability !== undefined && (!Number.isFinite(probability) || probability < 0 || probability > 1)) {
            throw new Error(`Invalid game probability for ${g.id}.`);
        }
        const pick = userPicks.get(g.id);
        if (pick !== undefined && pick !== 'TIE' && pick !== home.id && pick !== away.id) {
            throw new Error(`Invalid pick for game ${g.id}.`);
        }
        return {
            game: g,
            home,
            away,
            sameConf: home.conference === away.conference,
            sameDiv: home.division === away.division,
            marketOdds: probability,
            userPick: pick
        };
    });

    gameInfo.sort((a, b) => Date.parse(a.game.date) - Date.parse(b.game.date) || a.game.week - b.game.week);

    // Pre-split teams by conference (done once, not per-sim)
    const afcTeams = initialTeams.filter(t => t.conference === 'AFC');
    const nfcTeams = initialTeams.filter(t => t.conference === 'NFC');

    // Pre-split by division within each conference
    const afcByDiv = new Map<string, Team[]>();
    const nfcByDiv = new Map<string, Team[]>();
    const divisions = ['North', 'South', 'East', 'West'];
    divisions.forEach(div => {
        afcByDiv.set(div, afcTeams.filter(t => t.division === div));
        nfcByDiv.set(div, nfcTeams.filter(t => t.division === div));
    });

    // Pre-allocate base stats template
    const baseStatsTemplate: SeasonStats[] = initialTeams.map(t => ({
        wins: t.wins, losses: t.losses, ties: t.ties,
        divWins: t.divisionWins, divLosses: t.divisionLosses, divTies: t.divisionTies,
        confWins: t.conferenceWins, confLosses: t.conferenceLosses, confTies: t.conferenceTies,
        sov: 0, sos: 0,
    }));

    // Pre-allocate Elo array from the starting ratings
    const baseEloArray = new Float64Array(numTeams);
    initialTeams.forEach((t, idx) => {
        baseEloArray[idx] = startingRatings.get(t.id)!;
    });

    // Run simulations
    for (let sim = 0; sim < numSimulations; sim++) {
        // A numeric seed pairs scenarios by keeping each season and game on the same
        // random draw, even when a pick is locked or a tiebreaker needs extra draws.
        const iterationSeed = typeof randomSource === 'number' ? seasonDrawSeed(randomSource, sim) : 0;
        const random = typeof randomSource === 'number' ? seededRandom(iterationSeed ^ 0x6a09e667) : randomSource;
        const gameRandom = typeof randomSource === 'number' ? seededRandom(iterationSeed) : randomSource;
        const statsMap: TeamStatsMap = new Map();
        const gameResults = new Map<string, string>(finishedResults);

        // Use typed array for Elo (copy from base)
        const simElo = new Float64Array(baseEloArray);
        let logPickProbability = 0;

        // Clone initial wins for this simulation
        const simWinsAgainst = new Map<string, string[]>();
        initialWinsAgainst.forEach((opps, teamId) => {
            simWinsAgainst.set(teamId, [...opps]);
        });

        // Clone stats from template
        initialTeams.forEach((t, idx) => {
            statsMap.set(t.id, { ...baseStatsTemplate[idx] });
        });

        // Simulate remaining games week by week
        for (const gi of gameInfo) {
            const { game, home, away, sameConf, sameDiv, marketOdds, userPick } = gi;
            const homeStats = statsMap.get(home.id)!;
            const awayStats = statsMap.get(away.id)!;
            const homeIdx = teamIdToIdx.get(home.id)!;
            const awayIdx = teamIdToIdx.get(away.id)!;
            const homeElo = simElo[homeIdx];
            const awayElo = simElo[awayIdx];

            let winnerId = userPick;
            let homeWins = false;
            let isTie = false;

            if (winnerId) {
                if (typeof randomSource === 'number') gameRandom();
                if (winnerId === 'TIE') {
                    isTie = true;
                } else {
                    homeWins = winnerId === home.id;
                    // The proposal forces each pick. Restore its path-dependent likelihood
                    // when conditioning complete seasons. Quotes and ties are constant across draws.
                    if (observeSeason && marketOdds === undefined) {
                        const p = homeGameProbability(game, homeElo, awayElo);
                        logPickProbability += Math.log(homeWins ? p : 1 - p);
                    }
                }
            } else {
                const winProb = marketOdds ?? homeGameProbability(game, homeElo, awayElo);

                const rand = gameRandom();
                if (rand < TIE_PROB) {
                    isTie = true;
                    winnerId = 'TIE';
                } else {
                    // Rescale remaining probability to [0, 1]
                    const adjustedRand = (rand - TIE_PROB) / (1 - TIE_PROB);
                    homeWins = adjustedRand < winProb;
                    winnerId = homeWins ? home.id : away.id;
                }
            }

            gameResults.set(game.id, winnerId);

            const gameIdx = gameIdToIdx.get(game.id);
            if (isTie && gameIdx !== undefined) gameTies[gameIdx]++;
            if (homeWins && gameIdx !== undefined) {
                gameHomeWins[gameIdx]++;
            }

            // Update stats (inlined for speed)
            if (isTie) {
                homeStats.ties++;
                awayStats.ties++;

                if (sameConf) {
                    homeStats.confTies++;
                    awayStats.confTies++;
                    if (sameDiv) {
                        homeStats.divTies++;
                        awayStats.divTies++;
                    }
                }

                // Elo update (tie)
                // Use baseK so tie behavior stays consistent if we tune K.
                const homeExpected = calculateWinProbability(homeElo, awayElo, true, game.neutralSite);
                const eloChange = baseK * (0.5 - homeExpected);
                simElo[homeIdx] = homeElo + eloChange;
                simElo[awayIdx] = awayElo - eloChange;
            } else if (homeWins) {
                homeStats.wins++;
                awayStats.losses++;
                simWinsAgainst.get(home.id)!.push(away.id);

                if (sameConf) {
                    homeStats.confWins++;
                    awayStats.confLosses++;
                    if (sameDiv) {
                        homeStats.divWins++;
                        awayStats.divLosses++;
                    }
                }

                // Elo update (home team won)
                const winnerExpected = calculateWinProbability(homeElo, awayElo, true, game.neutralSite);
                const kEff = getKEffective(homeElo - awayElo);
                const eloChange = kEff * Math.pow(1 - winnerExpected, upsetExponent);
                simElo[homeIdx] = homeElo + eloChange;
                simElo[awayIdx] = awayElo - eloChange;
            } else {
                awayStats.wins++;
                homeStats.losses++;
                simWinsAgainst.get(away.id)!.push(home.id);

                if (sameConf) {
                    awayStats.confWins++;
                    homeStats.confLosses++;
                    if (sameDiv) {
                        awayStats.divWins++;
                        homeStats.divLosses++;
                    }
                }

                // Elo update (away team won)
                const winnerExpected = calculateWinProbability(awayElo, homeElo, false, game.neutralSite);
                const kEff = getKEffective(awayElo - homeElo);
                const eloChange = kEff * Math.pow(1 - winnerExpected, upsetExponent);
                simElo[awayIdx] = awayElo + eloChange;
                simElo[homeIdx] = homeElo - eloChange;
            }
        }

        // Calculate SOV and SOS using NFL definition (combined opponent record; weighted by games played)
        computeScheduleStrength({
            statsMap,
            scheduleMap,
            winsAgainst: simWinsAgainst,
            teamIdToIdx,
            numTeams
        });

        // Determine playoff spots (use pre-split conference/division arrays)
        // Most seasons resolve all berths on records alone. Generate one consistent
        // set of scores for the whole iteration only when a scoring criterion is reached.
        let scoringTable: ScoringTable | undefined;
        const tieOptions = { random, scoring: () => scoringTable ??= buildScoringTable(initialTeams, allGames, gameResults, random) };
        const processConference = (divisionMap: Map<string, Team[]>) => {
            const divWinners: Team[] = [];
            const wcPool: Team[] = [];
            const divisionRanks = new Map<string, number>();

            for (const div of divisions) {
                const divTeams = divisionMap.get(div)!;
                const sorted = sortTeams(divTeams, statsMap, allGames, gameResults, 'division', scheduleMap, teamGamesMap, undefined, tieOptions);
                if (sorted.length > 0) {
                    divWinners.push(sorted[0]);
                    divisionRanks.set(sorted[0].id, 0);
                    for (let i = 1; i < sorted.length; i++) {
                        wcPool.push(sorted[i]);
                        divisionRanks.set(sorted[i].id, i);
                    }
                }
            }

            const seededWinners = sortTeams(divWinners, statsMap, allGames, gameResults, 'wildcard', scheduleMap, teamGamesMap, divisionRanks, tieOptions);
            const seededWildcards = sortTeams(wcPool, statsMap, allGames, gameResults, 'wildcard', scheduleMap, teamGamesMap, divisionRanks, tieOptions);

            return {
                winners: seededWinners,
                wildcards: seededWildcards.slice(0, 3),
                firstSeed: seededWinners[0] ?? null
            };
        };

        const afc = processConference(afcByDiv);
        const nfc = processConference(nfcByDiv);
        observeSeason?.(gameResults, afc, nfc, logPickProbability);

        // Update results using typed arrays
        for (const t of afc.winners) {
            const idx = teamIdToIdx.get(t.id)!;
            madePlayoffs[idx]++;
            wonDivision[idx]++;
        }
        for (const t of nfc.winners) {
            const idx = teamIdToIdx.get(t.id)!;
            madePlayoffs[idx]++;
            wonDivision[idx]++;
        }
        for (const t of afc.wildcards) {
            const idx = teamIdToIdx.get(t.id)!;
            madePlayoffs[idx]++;
            madeWildcard[idx]++;
        }
        for (const t of nfc.wildcards) {
            const idx = teamIdToIdx.get(t.id)!;
            madePlayoffs[idx]++;
            madeWildcard[idx]++;
        }

        if (afc.firstSeed) wonFirstSeed[teamIdToIdx.get(afc.firstSeed.id)!]++;
        if (nfc.firstSeed) wonFirstSeed[teamIdToIdx.get(nfc.firstSeed.id)!]++;
    }

    // Calculate simulated odds from typed array
    const simulatedOdds = new Map<string, number>();
    remainingGames.forEach((g, idx) => {
        // The two-team display shows the win split among decisive outcomes.
        const decisive = numSimulations - gameTies[idx];
        if (decisive > 0) simulatedOdds.set(g.id, gameHomeWins[idx] / decisive);
    });

    // Build results from typed arrays
    const teamResults = initialTeams.map((t, idx) => ({
        teamId: t.id,
        teamName: t.name,
        madePlayoffs: madePlayoffs[idx],
        wonDivision: wonDivision[idx],
        madeWildcard: madeWildcard[idx],
        wonFirstSeed: wonFirstSeed[idx],
        totalSimulations: numSimulations,
        playoffProb: madePlayoffs[idx] / numSimulations,
        divisionProb: wonDivision[idx] / numSimulations,
        wildcardProb: madeWildcard[idx] / numSimulations,
        firstSeedProb: wonFirstSeed[idx] / numSimulations
    })).sort((a, b) => b.playoffProb - a.playoffProb);

    return { teamResults, simulatedOdds };
};
