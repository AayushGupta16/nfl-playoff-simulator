const withSimulator = require('./scripts/with-simulator.cjs');

withSimulator(async load => {
    const { fetchSeason } = await load('services/nflService');
    const { teams, seasonYear, games } = await fetchSeason();
    const nfc = teams.filter(t => t.conference === 'NFC').sort((a, b) => b.wins - a.wins);
    console.log(`${seasonYear} Detroit Lions`, teams.find(t => t.abbreviation === 'DET'));
    console.log('NFC North');
    console.table(nfc.filter(t => t.division === 'North'), ['name', 'wins', 'losses', 'ties']);
    console.log('NFC teams by wins');
    console.table(nfc, ['name', 'division', 'wins', 'losses', 'ties']);
    const { runSimulation } = await load('simulation/monteCarlo');
    const finals = games.filter(game => game.isFinished);
    const ratings = new Map(teams.map(t => [t.id, 1500]));
    const { teamResults } = runSimulation(teams, finals, 1, new Map(), ratings);
    const nfcIds = new Set(nfc.map(t => t.id));
    console.log('NFC playoff field if the season ended today');
    console.table(teamResults.filter(t => nfcIds.has(t.teamId) && t.madePlayoffs),
        ['teamName', 'wonDivision', 'madeWildcard', 'wonFirstSeed']);

}).catch(error => { console.error(error); process.exitCode = 1; });
