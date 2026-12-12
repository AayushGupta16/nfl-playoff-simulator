import type { Game, Team } from '../types';
import samples from './data/score-samples.json';

// Each historical observation has equal weight. Each row stores winner/loser
// points, winner/loser touchdowns, and the number of matching 2016-20 finals.
const decisive: number[][] = [];
const ties: number[][] = [];
for (const row of samples) {
    const pool = row[0] === row[1] ? ties : decisive;
    for (let i = 0; i < row[4]; i++) pool.push(row);
}

export function sampleScore(winner: string, home: string, random: () => number) {
    const tied = winner === 'TIE';
    const pool = tied ? ties : decisive;
    const [wp, lp, wt, lt] = pool[Math.floor(random() * pool.length)];
    const homeFirst = tied ? random() < 0.5 : winner === home;
    return homeFirst ? { homePoints: wp, awayPoints: lp, touchdownMargin: wt - lt }
        : { homePoints: lp, awayPoints: wp, touchdownMargin: lt - wt };
}

interface ScoringRecord {
    conference: string;
    scored: number;
    allowed: number;
    netConference: number;
    netTouchdowns: number | undefined;
    netByOpponent: Map<string, number>;
}

export function buildScoringTable(teams: Team[], games: Game[], winners: Map<string, string>, random = Math.random) {
    const records = new Map<string, ScoringRecord>(teams.map(t => [t.id, {
        conference: t.conference, scored: 0, allowed: 0, netConference: 0, netByOpponent: new Map(),
        netTouchdowns: t.netTouchdowns ?? (t.wins + t.losses + t.ties === 0 ? 0 : undefined),
    }]));
    function add(id: string, opponent: string, scored: number, allowed: number, touchdownMargin: number) {
        const team = records.get(id)!;
        team.scored += scored;
        team.allowed += allowed;
        const margin = scored - allowed;
        if (team.conference === records.get(opponent)!.conference) team.netConference += margin;
        if (team.netTouchdowns !== undefined) team.netTouchdowns += touchdownMargin;
        team.netByOpponent.set(opponent, (team.netByOpponent.get(opponent) ?? 0) + margin);
    }
    for (const game of games) {
        const winner = winners.get(game.id);
        if (!winner) throw new Error(`Missing outcome for game ${game.id}`);
        // Real touchdown margins are already in each team's starting season total.
        const score = game.isFinished
            ? { homePoints: game.homeScore, awayPoints: game.awayScore, touchdownMargin: 0 }
            : sampleScore(winner, game.homeTeamId, random);
        if (score.homePoints === undefined || score.awayPoints === undefined) throw new Error(`Missing score for ${game.id}`);
        add(game.homeTeamId, game.awayTeamId, score.homePoints, score.awayPoints, score.touchdownMargin);
        add(game.awayTeamId, game.homeTeamId, score.awayPoints, score.homePoints, -score.touchdownMargin);
    }

    return {
        combinedRank(id: string, conferenceOnly: boolean) {
            const team = records.get(id)!;
            let sum = 2;
            for (const other of records.values()) {
                if (conferenceOnly && other.conference !== team.conference) continue;
                if (other.scored > team.scored) sum++;
                if (other.allowed < team.allowed) sum++;
            }
            return sum;
        },
        netCommon(id: string, common: Set<string>) {
            const margins = records.get(id)!.netByOpponent;
            let sum = 0;
            for (const opp of common) sum += margins.get(opp) ?? 0;
            return sum;
        },
        netConference: (id: string) => records.get(id)!.netConference,
        netAll(id: string) {
            const team = records.get(id)!;
            return team.scored - team.allowed;
        },
        netTouchdowns(id: string) {
            const value = records.get(id)!.netTouchdowns;
            if (value === undefined) throw new Error(`Missing completed-game touchdown totals for team ${id}`);
            return value;
        },
    };
}

export type ScoringTable = ReturnType<typeof buildScoringTable>;
