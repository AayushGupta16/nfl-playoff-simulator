const withSimulator = require('./with-simulator.cjs');

withSimulator(async load => {
    const { fetchSeason } = await load('services/nflService');
    const { teams, seasonYear } = await fetchSeason();
    console.log(`${seasonYear} NFL standings`);
    console.table(teams.map(t => ({
        team: t.name, division: t.conference + ' ' + t.division, record: [t.wins, t.losses, t.ties].join('-'),
        divisionRecord: [t.divisionWins, t.divisionLosses, t.divisionTies].join('-'),
        conferenceRecord: [t.conferenceWins, t.conferenceLosses, t.conferenceTies].join('-'),
    })));
}).catch(error => { console.error(error); process.exitCode = 1; });
