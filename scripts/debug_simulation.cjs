const withSimulator = require('./with-simulator.cjs');

withSimulator(async load => {
    const { fetchSeason } = await load('services/nflService');
    const { loadSeasonData, loadSeasonInputs } = await load('services/seasonData');
    const { runSimulation } = await load('simulation/monteCarlo');
    const { FORECAST_COUNT } = await load('simulation/marketForecast');
    const legacy = process.argv.includes('--fit-playoff-markets');
    const loadForecast = legacy ? loadSeasonInputs : loadSeasonData;
    const { seasonYear, teams, games, marketOdds, elos, playoffOdds } = await loadForecast(await fetchSeason());
    let ratings = elos;
    if (legacy && playoffOdds.size) {
        const { calibrateRatings } = await load('simulation/calibration');
        const { seededRandom } = await load('utils/seededRandom');
        ratings = calibrateRatings(teams, games, marketOdds, elos, playoffOdds, seededRandom(~seasonYear)).ratings;
        console.log('Running the historical Elo-only playoff fit.');
    }
    const { teamResults } = runSimulation(teams, games, FORECAST_COUNT, marketOdds, ratings, new Map(), {}, seasonYear);
    const rows = teamResults.map(team => {
        const market = playoffOdds.get(team.teamName);
        const remaining = games.filter(g => !g.isFinished && [g.homeTeamId, g.awayTeamId].includes(team.teamId));
        return {
            team: team.teamName, playoff: team.playoffProb, market,
            division: team.divisionProb, wildcard: team.wildcardProb, bye: team.firstSeedProb,
            gap: market === undefined ? undefined : (team.playoffProb - market) * 100,
            unpriced: remaining.filter(g => !marketOdds.has(g.id)).length, remaining: remaining.length,
        };
    });
    rows.sort((a, b) => (b.gap === undefined ? -1 : Math.abs(b.gap)) - (a.gap === undefined ? -1 : Math.abs(a.gap)));
    const gaps = rows.flatMap(r => r.gap === undefined ? [] : [Math.abs(r.gap)]);
    console.log(seasonYear, 'season at', new Date().toISOString(), '| direct game prices', marketOdds.size, '| playoff prices', gaps.length);
    if (gaps.length) {
        console.log('Total absolute gap (pp)', gaps.reduce((sum, g) => sum + g, 0).toFixed(3),
            '| maximum (pp)', Math.max(...gaps).toFixed(3), '| within 1 pp', gaps.filter(g => g <= 1 + 1e-8).length,
            '| within 2 pp', gaps.filter(g => g <= 2 + 1e-8).length);
    }
    console.table(rows.map(r => ({ ...r, gap: r.gap?.toFixed(2) })));
}).catch(error => { console.error(error); process.exitCode = 1; });
