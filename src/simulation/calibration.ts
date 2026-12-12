import type { Game, Team } from '../types';
import { runSimulation } from './monteCarlo';

export function calibrateRatings(teams: Team[], games: Game[], marketOdds: Map<string, number>,
    priors: Map<string, number>, targets: Map<string, number>, random = Math.random,
    metric: 'playoffProb' | 'divisionProb' = 'playoffProb') {
    const ratings = new Map(priors);
    const remaining = new Map<string, number>();
    for (const game of games) {
        if (game.isFinished) continue;
        for (const id of [game.homeTeamId, game.awayTeamId]) remaining.set(id, (remaining.get(id) ?? 0) + 1);
    }

    const iterations = 20;
    const threshold = 0.02;
    for (let round = 1; ; round++) {
        const { teamResults } = runSimulation(teams, games, 2000, marketOdds, ratings, new Map(), {}, random);
        const errors = new Map<string, number>();
        for (const team of teamResults) {
            const target = targets.get(team.teamName) ?? targets.get(team.teamId);
            if (target !== undefined) errors.set(team.teamId, target - team[metric]);
        }
        const absolute = Array.from(errors.values(), Math.abs);
        const n = absolute.length || 1;
        const rmse = Math.sqrt(absolute.reduce((sum, e) => sum + e * e, 0) / n);
        if (rmse < threshold || round === iterations) {
            // Report measurements for the ratings actually returned to the simulator.
            return { ratings, calibrationMeta: {
                roundsRun: round, stoppedByThreshold: rmse < threshold, metric: 'rmse',
                finalRmse: rmse, finalMae: absolute.reduce((sum, e) => sum + e, 0) / n,
                finalMaxDiff: Math.max(0, ...absolute), threshold, iterations,
            } };
        }
        for (const [id, error] of errors) {
            if (Math.abs(error) < threshold) continue;
            const scale = Math.min(1, (remaining.get(id) ?? 0) / 8);
            const delta = Math.max(-60, Math.min(60, 400 * error * scale));
            const prior = priors.get(id)!;
            const adjusted = prior + (ratings.get(id)! + delta - prior) * 0.97;
            ratings.set(id, Math.max(1150, Math.min(2050, adjusted)));
        }
    }
}
