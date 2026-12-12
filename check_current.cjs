const withSimulator = require('./scripts/with-simulator.cjs');

withSimulator(async load => {
    const { fetchSeason } = await load('services/nflService');
    const { seasonYear, currentWeek, teams, games } = await fetchSeason();
    console.log({ seasonYear, currentWeek, teams: teams.length, final: games.filter(g => g.isFinished).length,
        remaining: games.filter(g => !g.isFinished).length });
    console.table(teams.filter(t => t.conference === 'NFC' && t.division === 'North'), ['name', 'wins', 'losses', 'ties']);
}).catch(error => { console.error(error); process.exitCode = 1; });
