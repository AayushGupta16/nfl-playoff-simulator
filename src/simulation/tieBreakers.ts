import type { ScoringTable } from './scoring';
import type { Team, Game } from '../types';

const EPSILON = 1e-9;

export type SeasonStats = {
    wins: number;
    losses: number;
    ties: number;
    divWins: number;
    divLosses: number;
    divTies: number;
    confWins: number;
    confLosses: number;
    confTies: number;
    sov: number;
    sos: number;
};

export type TeamStatsMap = Map<string, SeasonStats>;

// --- STAT HELPERS ---

const getWinPct = (stats: SeasonStats | undefined): number => {
    if (!stats) return 0;
    const total = stats.wins + stats.losses + stats.ties;
    return total === 0 ? 0 : (stats.wins + 0.5 * stats.ties) / total;
};

const getDivPct = (stats: SeasonStats): number => {
    const total = stats.divWins + stats.divLosses + stats.divTies;
    return total === 0 ? 0 : (stats.divWins + 0.5 * stats.divTies) / total;
};

const getConfPct = (stats: SeasonStats): number => {
    const total = stats.confWins + stats.confLosses + stats.confTies;
    return total === 0 ? 0 : (stats.confWins + 0.5 * stats.confTies) / total;
};

const getH2HRecord = (
    teamId: string,
    opponentIds: Set<string>,
    teamGames: Game[],
    gameResults: Map<string, string>
): { wins: number; losses: number; ties: number; opponentsPlayed: Set<string> } => {
    let wins = 0, losses = 0, ties = 0;
    const opponentsPlayed = new Set<string>();

    for (const g of teamGames) {
        const isHome = g.homeTeamId === teamId;
        const oppId = isHome ? g.awayTeamId : g.homeTeamId;

        if (!opponentIds.has(oppId)) continue;

        const winnerId = gameResults.get(g.id);
        if (!winnerId) continue;

        opponentsPlayed.add(oppId);
        if (winnerId === 'TIE') ties++;
        else if (winnerId === teamId) wins++;
        else losses++;
    }

    return { wins, losses, ties, opponentsPlayed };
};

const getH2HPct = (record: { wins: number; losses: number; ties: number }): number => {
    const total = record.wins + record.losses + record.ties;
    return total === 0 ? 0 : (record.wins + 0.5 * record.ties) / total;
};

function commonOpponentsOf(ids: string[], opponents: Map<string, string[]>): Set<string> {
    const common = new Set(opponents.get(ids[0]) ?? []);
    for (const id of ids.slice(1)) {
        const played = new Set(opponents.get(id) ?? []);
        for (const opp of common) if (!played.has(opp)) common.delete(opp);
    }
    return common;
}

const getCommonGamesRecord = (
    teamId: string,
    groupIds: string[],
    teamGames: Game[],
    gameResults: Map<string, string>,
    opponentsMap: Map<string, string[]>,
    minimumGames: number
): { wins: number; losses: number; ties: number; valid: boolean } => {
    const commonOpponents = commonOpponentsOf(groupIds, opponentsMap);

    let wins = 0, losses = 0, ties = 0;
    for (const g of teamGames) {
        const isHome = g.homeTeamId === teamId;
        const oppId = isHome ? g.awayTeamId : g.homeTeamId;
        if (!commonOpponents.has(oppId)) continue;

        const winner = gameResults.get(g.id);
        if (!winner) continue;
        if (winner === 'TIE') ties++;
        else if (winner === teamId) wins++;
        else losses++;
    }

    return { wins, losses, ties, valid: wins + losses + ties >= minimumGames };
};

// --- TIEBREAKER STEP DEFINITIONS ---

type TiebreakerResult = { survivors: Team[]; eliminated: boolean };

/**
 * For wild-card ties across three or more divisions, head-to-head applies if one club has:
 * - defeated each of the others (clean sweep), OR
 * - lost to each of the others (cleanly swept)
 *
 * If neither condition holds, the head-to-head step is considered "not applicable"
 * and we should proceed to the next tiebreaker without eliminating anyone.
 */
const applyMultiTeamSweepH2H = (
    pool: Team[],
    gameResults: Map<string, string>,
    teamGamesMap: Map<string, Game[]>
): TiebreakerResult => {
    if (pool.length <= 2) return { survivors: pool, eliminated: false };

    const ids = new Set(pool.map(t => t.id));
    const records = pool.map(t => {
        const games = teamGamesMap.get(t.id) ?? [];
        const record = getH2HRecord(t.id, ids, games, gameResults);
        return { team: t, record };
    });

    const otherTeamCount = pool.length - 1;

    // 1) Clean sweep (beat everyone else)
    const sweepers = records.filter(r =>
        r.record.opponentsPlayed.size === otherTeamCount &&
        r.record.losses === 0 &&
        r.record.ties === 0 &&
        r.record.wins > 0
    );
    if (sweepers.length === 1) {
        return { survivors: [sweepers[0].team], eliminated: true };
    }

    // 2) Cleanly swept (lost to everyone else)
    const swept = records.filter(r =>
        r.record.opponentsPlayed.size === otherTeamCount &&
        r.record.wins === 0 &&
        r.record.ties === 0 &&
        r.record.losses > 0
    );
    if (swept.length > 0 && swept.length < pool.length) {
        const sweptIds = new Set(swept.map(s => s.team.id));
        return { survivors: pool.filter(t => !sweptIds.has(t.id)), eliminated: true };
    }

    return { survivors: pool, eliminated: false };
};

const applyBestMetric = (
    pool: Team[],
    getValue: (t: Team) => number
): TiebreakerResult => {
    if (pool.length <= 1) return { survivors: pool, eliminated: false };

    const scored = pool.map(t => ({ team: t, val: getValue(t) }));
    const maxVal = Math.max(...scored.map(s => s.val));
    const best = scored.filter(s => Math.abs(s.val - maxVal) < EPSILON).map(s => s.team);

    return {
        survivors: best,
        eliminated: best.length < pool.length
    };
};

const applyDivisionH2H = (
    pool: Team[],
    gameResults: Map<string, string>,
    teamGamesMap: Map<string, Game[]>
): TiebreakerResult => {
    if (pool.length <= 1) return { survivors: pool, eliminated: false };

    const ids = new Set(pool.map(t => t.id));
    const records = pool.map(t => {
        const games = teamGamesMap.get(t.id) ?? [];
        const record = getH2HRecord(t.id, ids, games, gameResults);
        return { team: t, pct: getH2HPct(record) };
    });

    const maxPct = Math.max(...records.map(r => r.pct));
    const best = records.filter(r => Math.abs(r.pct - maxPct) < EPSILON).map(r => r.team);

    return { survivors: best, eliminated: best.length < pool.length };
};

const applyWildcardH2H = (
    pool: Team[],
    gameResults: Map<string, string>,
    teamGamesMap: Map<string, Game[]>
): TiebreakerResult => {
    if (pool.length <= 1) return { survivors: pool, eliminated: false };

    // 3+ teams: sweep-only applicability (NFL rule)
    if (pool.length >= 3) {
        return applyMultiTeamSweepH2H(pool, gameResults, teamGamesMap);
    }

    return applyDivisionH2H(pool, gameResults, teamGamesMap);
};

const applyCommonGames = (
    pool: Team[],
    gameResults: Map<string, string>,
    opponentsMap: Map<string, string[]>,
    teamGamesMap: Map<string, Game[]>,
    minimumGames: number
): TiebreakerResult => {
    if (pool.length <= 1) return { survivors: pool, eliminated: false };

    const ids = pool.map(t => t.id);
    const records = pool.map(t => {
        const games = teamGamesMap.get(t.id) ?? [];
        const record = getCommonGamesRecord(t.id, ids, games, gameResults, opponentsMap, minimumGames);
        const pct = record.valid
            ? (record.wins + 0.5 * record.ties) / (record.wins + record.losses + record.ties || 1)
            : -1;
        return { team: t, pct, valid: record.valid };
    });

    if (records.some(r => !r.valid)) {
        return { survivors: pool, eliminated: false };
    }

    const maxPct = Math.max(...records.map(r => r.pct));
    const best = records.filter(r => Math.abs(r.pct - maxPct) < EPSILON).map(r => r.team);

    return { survivors: best, eliminated: best.length < pool.length };
};

interface TieOptions {
    scoring: () => ScoringTable;
    random?: () => number;
}

// --- MAIN TIEBREAKER ENGINE ---

export const sortTeams = (
    teams: Team[],
    statsMap: TeamStatsMap,
    allGames: Game[],
    gameResults: Map<string, string>,
    type: 'division' | 'wildcard',
    opponentsMap: Map<string, string[]>,
    teamGamesMap: Map<string, Game[]> | undefined,
    divisionRanks: Map<string, number> | undefined,
    options: TieOptions
): Team[] => {
    const gamesByTeam = teamGamesMap ?? new Map(teams.map(team => [
        team.id, allGames.filter(game => game.homeTeamId === team.id || game.awayTeamId === team.id),
    ]));
    const byWinPct = [...teams].sort((a, b) => {
        return getWinPct(statsMap.get(b.id)) - getWinPct(statsMap.get(a.id));
    });

    const result: Team[] = [];
    let i = 0;

    while (i < byWinPct.length) {
        const currentPct = getWinPct(statsMap.get(byWinPct[i].id));

        const tiedGroup: Team[] = [byWinPct[i]];
        let j = i + 1;
        while (j < byWinPct.length) {
            const nextPct = getWinPct(statsMap.get(byWinPct[j].id));
            if (Math.abs(nextPct - currentPct) < EPSILON) {
                tiedGroup.push(byWinPct[j]);
                j++;
            } else {
                break;
            }
        }

        if (tiedGroup.length === 1) {
            result.push(tiedGroup[0]);
        } else {
            const resolved = resolveTiedGroup(
                tiedGroup, statsMap, gameResults, type, opponentsMap, gamesByTeam, divisionRanks, options
            );
            result.push(...resolved);
        }

        i = j;
    }

    return result;
};

const resolveTiedGroup = (
    group: Team[],
    statsMap: TeamStatsMap,
    gameResults: Map<string, string>,
    type: 'division' | 'wildcard',
    opponentsMap: Map<string, string[]>,
    teamGamesMap: Map<string, Game[]>,
    divisionRanks: Map<string, number> | undefined,
    options: TieOptions
): Team[] => {
    const ranked: Team[] = [];
    let remaining = [...group];

    // Preserve each division's order across all wildcard berths, including coin tosses.
    if (type === 'wildcard') {
        const ranks = divisionRanks ?? new Map<string, number>();
        if (!divisionRanks) {
            for (const division of new Set(group.map(t => t.division))) {
                const peers = group.filter(t => t.division === division);
                resolveTiedGroup(peers, statsMap, gameResults, 'division', opponentsMap, teamGamesMap, undefined, options)
                    .forEach((t, rank) => ranks.set(t.id, rank));
            }
        }
        remaining.sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!);
    }
    while (remaining.length > 0) {
        if (remaining.length === 1) {
            ranked.push(remaining[0]);
            break;
        }

        const seen = new Set<string>();
        const pool = type === 'division' ? remaining : remaining.filter(team => {
            if (seen.has(team.division)) return false;
            seen.add(team.division);
            return true;
        });
        const winner = findTiebreakerWinner(
            pool, statsMap, gameResults, type, opponentsMap, teamGamesMap, options
        );

        ranked.push(...winner);
        const winnerIds = new Set(winner.map(w => w.id));
        remaining = remaining.filter(t => !winnerIds.has(t.id));
    }

    return ranked;
};

const findTiebreakerWinner = (
    candidates: Team[],
    statsMap: TeamStatsMap,
    gameResults: Map<string, string>,
    type: 'division' | 'wildcard',
    opponentsMap: Map<string, string[]>,
    teamGamesMap: Map<string, Game[]>,
    options: TieOptions
): Team[] => {
    let pool = [...candidates];

    if (pool.length === 1) return pool;

    const steps = buildTiebreakerSteps(type, statsMap, gameResults, opponentsMap, teamGamesMap, options.scoring);

    let stepIdx = 0;
    
    while (stepIdx < steps.length) {
        const { survivors, eliminated } = steps[stepIdx](pool);

        if (eliminated) {
            pool = survivors;
            if (pool.length === 1) return pool;
            stepIdx = 0; // NFL rule: restart after elimination
        } else {
            stepIdx++;
        }
    }

    const random = options.random ?? Math.random;
    return [pool[Math.floor(random() * pool.length)]];
};

const buildTiebreakerSteps = (
    type: 'division' | 'wildcard',
    statsMap: TeamStatsMap,
    gameResults: Map<string, string>,
    opponentsMap: Map<string, string[]>,
    teamGamesMap: Map<string, Game[]>,
    scoring: () => ScoringTable
): Array<(pool: Team[]) => TiebreakerResult> => {
    const steps: Array<(pool: Team[]) => TiebreakerResult> = [];

    if (type === 'division') {
        steps.push(pool => applyDivisionH2H(pool, gameResults, teamGamesMap));
        steps.push(pool => applyBestMetric(pool, t => getDivPct(statsMap.get(t.id)!)));
        steps.push(pool => applyCommonGames(pool, gameResults, opponentsMap, teamGamesMap, 1));
        steps.push(pool => applyBestMetric(pool, t => getConfPct(statsMap.get(t.id)!)));
        steps.push(pool => applyBestMetric(pool, t => statsMap.get(t.id)!.sov));
        steps.push(pool => applyBestMetric(pool, t => statsMap.get(t.id)!.sos));
    } else {
        steps.push(pool => applyWildcardH2H(pool, gameResults, teamGamesMap));
        steps.push(pool => applyBestMetric(pool, t => getConfPct(statsMap.get(t.id)!)));
        steps.push(pool => applyCommonGames(pool, gameResults, opponentsMap, teamGamesMap, 4));
        steps.push(pool => applyBestMetric(pool, t => statsMap.get(t.id)!.sov));
        steps.push(pool => applyBestMetric(pool, t => statsMap.get(t.id)!.sos));
    }

    // Smaller ranking sums win. Equal scores share a rank, including first place.
    for (const conferenceOnly of [true, false]) {
        steps.push(pool => applyBestMetric(pool, t => -scoring().combinedRank(t.id, conferenceOnly)));
    }
    if (type === 'division') {
        steps.push(pool => {
            const common = commonOpponentsOf(pool.map(t => t.id), opponentsMap);
            return applyBestMetric(pool, t => scoring().netCommon(t.id, common));
        });
    } else {
        steps.push(pool => applyBestMetric(pool, t => scoring().netConference(t.id)));
    }
    steps.push(pool => applyBestMetric(pool, t => scoring().netAll(t.id)));
    steps.push(pool => applyBestMetric(pool, t => scoring().netTouchdowns(t.id)));
    return steps;
};
