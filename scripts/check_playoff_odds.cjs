const withSimulator = require('./with-simulator.cjs');

withSimulator(async load => {
    const { nflSeasonYear } = await load('services/nflService');
    const { fetchKalshiPlayoffOdds } = await load('services/kalshiService');
    const odds = await fetchKalshiPlayoffOdds(nflSeasonYear());
    console.table([...odds].sort((a, b) => b[1] - a[1]).map(([team, price]) => ({
        team, probability: (100 * price).toFixed(1) + '%',
    })));
}).catch(error => { console.error(error); process.exitCode = 1; });
