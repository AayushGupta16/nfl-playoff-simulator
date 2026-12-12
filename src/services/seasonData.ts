import axios from 'axios';
import type { fetchSeason } from './nflService';
import { fetchKalshiOdds, fetchKalshiPlayoffOdds } from './kalshiService';
import { createBaselineEloMap } from './eloService';
import { withScheduleAdjustments } from './scheduleAdjustment';
import { attachMarketFit, fitPlayoffMarkets } from '../simulation/marketForecast';
import type { MarketFit } from '../simulation/marketWeights';

function fitSeason(...args: Parameters<typeof fitPlayoffMarkets>): Promise<MarketFit> {
    if (typeof Worker === 'undefined') return Promise.resolve(fitPlayoffMarkets(...args));
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('../simulation/marketFitWorker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<MarketFit>) => { worker.terminate(); resolve(event.data); };
        worker.onerror = event => { worker.terminate(); reject(new Error(event.message || 'Market fit failed.')); };
        worker.postMessage(args);
    });
}

type Season = Awaited<ReturnType<typeof fetchSeason>>;

export async function loadSeasonInputs(season?: Season) {
    if (!season) {
        try {
            const response = await axios.get<Season>('/api/season', { timeout: 22000 });
            season = response.data;
        } catch (error) {
            if (axios.isAxiosError(error) && typeof error.response?.data?.error === 'string') {
                throw new Error(error.response.data.error);
            }
            throw error;
        }
    }
    const upcoming = season.games.some(game => !game.isFinished);
    const [marketOdds, playoffOdds] = upcoming
        ? await Promise.all([fetchKalshiOdds(season.games), fetchKalshiPlayoffOdds(season.seasonYear)])
        : [new Map<string, number>(), new Map<string, number>()];
    const games = withScheduleAdjustments(season.seasonYear, season.teams, season.games);
    const elos = createBaselineEloMap(season.teams, games);
    return { ...season, games, marketOdds, playoffOdds, elos };
}

export async function loadSeasonData(season?: Season) {
    const base = await loadSeasonInputs(season);
    const { teams, games, marketOdds, elos, playoffOdds, seasonYear } = base;
    if (!playoffOdds.size) return base;
    const fit = await fitSeason(teams, games, marketOdds, elos, playoffOdds, seasonYear);
    return { ...base, ...attachMarketFit(teams, games, fit) };
}
