import withSimulator from './scripts/with-simulator.cjs';

await withSimulator(async load => {
    const { fetchSeason } = await load('services/nflService');
    const { seasonYear, games } = await fetchSeason();
    const week = games.filter(g => g.week === 18);
    console.log(`${seasonYear} Week 18, ${week.length} games`);
    console.table(week, ['date', 'awayTeamName', 'homeTeamName', 'isFinished']);
});
