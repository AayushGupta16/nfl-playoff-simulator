import { runBaseSimulation } from './baseSimulation';
import { weightedForecast } from './marketForecast';

export { eloDiffToWinProb, winProbToEloDiff, type EloUpdateConfig } from './baseSimulation';

export function runSimulation(...args: Parameters<typeof runBaseSimulation>) {
    if (args[0].some(t => t.playoffLogWeight) || args[1].some(g => g.marketLogWeight)) {
        return weightedForecast(...args);
    }
    return { ...runBaseSimulation(...args), logWeightSum: Math.log(args[2]) };
}
