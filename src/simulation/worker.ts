import { runSimulation } from './monteCarlo';
import { generateLeverageTree } from './leverageTree';

self.onmessage = (e: MessageEvent) => {
    const { action, teams, games, count, odds, userPicks, kalshiElos, targetPlayoffOdds } = e.data;
    
    try {
        const picksMap = new Map<string, string>(userPicks);
        const oddsMap = new Map<string, number>(odds);
        
        if (action === 'CALIBRATE') {
            const eloMap = new Map<string, number>(kalshiElos);
            const targetMap = new Map<string, number>(targetPlayoffOdds);
            
            const iterations = 20;
            const subSims = 2000;
            const learningRate = 400;
            const threshold = 0.02;
            const MIN_ELO = 1150;
            const MAX_ELO = 2050;
            const PRIOR_ELO = 1500;
            const PRIOR_PULL = 0.03; // per-round shrink toward prior to avoid ill-posed extremes
            const MAX_ELO_STEP = 60; // max Elo change per round (before clamping)

            // Late in the season, playoff probability is dominated by current record.
            // Inferring "team strength" from playoff odds becomes ill-conditioned, so scale updates
            // by how many games remain for the team.
            const remainingGamesByTeam = new Map<string, number>();
            for (const g of games) {
                if (g.isFinished) continue;
                remainingGamesByTeam.set(g.homeTeamId, (remainingGamesByTeam.get(g.homeTeamId) ?? 0) + 1);
                remainingGamesByTeam.set(g.awayTeamId, (remainingGamesByTeam.get(g.awayTeamId) ?? 0) + 1);
            }

            let roundsRun = 0;
            let lastMaxDiff = 0;
            let lastRmse = 0;
            let lastMae = 0;
            let stoppedByThreshold = false;
            
            for (let i = 0; i < iterations; i++) {
                console.log(`--- Calibration Round ${i + 1} ---`);
                const { teamResults } = runSimulation(teams, games, subSims, oddsMap, eloMap, picksMap);
                
                let maxDiff = 0;
                let sumAbs = 0;
                let sumSq = 0;
                let n = 0;
                
                for (const res of teamResults) {
                    const target = targetMap.get(res.teamName) ?? targetMap.get(res.teamId);
                    if (target === undefined) continue;
                    
                    const diff = target - res.playoffProb;
                    const currentElo = eloMap.get(res.teamId) || 1500;

                    const abs = Math.abs(diff);
                    maxDiff = Math.max(maxDiff, abs);
                    sumAbs += abs;
                    sumSq += diff * diff;
                    n++;

                    if (abs >= threshold) {
                        console.log(`${res.teamName}: Elo ${Math.round(currentElo)} | Diff ${(diff * 100).toFixed(1)}%`);
                        const remaining = remainingGamesByTeam.get(res.teamId) ?? 0;
                        // 0..1 scaling; if only a couple games remain, Elo updates should be small.
                        const remainingScale = Math.min(1, remaining / 8);

                        let delta = diff * learningRate * remainingScale;
                        if (delta > MAX_ELO_STEP) delta = MAX_ELO_STEP;
                        if (delta < -MAX_ELO_STEP) delta = -MAX_ELO_STEP;

                        let newElo = currentElo + delta;
                        // Regularize toward a reasonable prior; prevents calibration from inventing
                        // absurdly low/high Elos to match late-season playoff probabilities.
                        newElo = PRIOR_ELO + (newElo - PRIOR_ELO) * (1 - PRIOR_PULL);
                        // Clamp Elo to prevent unrealistic ratings for teams with 0% or 100% playoff odds
                        newElo = Math.max(MIN_ELO, Math.min(MAX_ELO, newElo));
                        eloMap.set(res.teamId, newElo);
                    }
                }
                
                const rmse = n > 0 ? Math.sqrt(sumSq / n) : 0;
                const mae = n > 0 ? sumAbs / n : 0;
                console.log(`Round ${i + 1}: rmse ${(rmse * 100).toFixed(2)}% | mae ${(mae * 100).toFixed(2)}% | max ${(maxDiff * 100).toFixed(2)}%`);
                
                roundsRun = i + 1;
                lastMaxDiff = maxDiff;
                lastRmse = rmse;
                lastMae = mae;

                if (rmse < threshold) {
                    stoppedByThreshold = true;
                    break;
                }
            }

            console.log(stoppedByThreshold 
                ? `Calibration done early (${roundsRun} rounds, rmse ${(lastRmse * 100).toFixed(2)}%)`
                : `Calibration done (${iterations} rounds, rmse ${(lastRmse * 100).toFixed(2)}%)`);
            
            self.postMessage({ 
                type: 'CALIBRATION_COMPLETE', 
                calibratedElos: Array.from(eloMap.entries()),
                calibrationMeta: {
                    roundsRun,
                    stoppedByThreshold,
                    metric: 'rmse',
                    finalRmse: lastRmse,
                    finalMae: lastMae,
                    finalMaxDiff: lastMaxDiff,
                    threshold,
                    iterations
                }
            });
            
        } else if (action === 'GENERATE_TREE') {
            const { teamId } = e.data;
            const eloMap = kalshiElos ? new Map<string, number>(kalshiElos) : new Map<string, number>();

            // Use the same simulation count as the main run (passed as `count`) so tree odds don't
            // collapse to 0%/100% due to coarse sampling.
            const treeSimCount = typeof count === 'number' && count > 0 ? count : 500;
            const rootNode = generateLeverageTree(teamId, teams, games, oddsMap, eloMap, treeSimCount);
            
            self.postMessage({ type: 'TREE_COMPLETE', rootNode });
        } else {
            const eloMap = kalshiElos ? new Map<string, number>(kalshiElos) : new Map<string, number>();

            const { teamResults, simulatedOdds } = runSimulation(teams, games, count, oddsMap, eloMap, picksMap);
            
            self.postMessage({ 
                type: 'SUCCESS', 
                results: teamResults,
                simulatedOdds: Array.from(simulatedOdds.entries())
            });
        }
    } catch (error) {
        self.postMessage({ type: 'ERROR', error: String(error) });
    }
};
