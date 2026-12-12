/**
 * Script to verify Strength of Schedule (SOS) and Strength of Victory (SOV) calculations.
 * 
 * Methodology:
 * 1. Creates a mock scenario with known teams and game results.
 * 2. Calculates SOS/SOV manually.
 * 3. Runs the logic used in the app.
 * 4. Compares the results.
 */

const assert = require('assert');

console.log('=== VERIFYING SOS/SOV LOGIC ===\n');

// --- MOCK DATA ---

const teams = ['A', 'B', 'C', 'D', 'E'];

// Mock final records for opponents
// C: 10-0 (1.000)
// D: 5-5  (0.500)
// E: 0-10 (0.000)
const statsMap = new Map([
    ['A', { wins: 2, losses: 0, ties: 0, sos: 0, sov: 0 }],
    ['B', { wins: 1, losses: 1, ties: 0, sos: 0, sov: 0 }],
    ['C', { wins: 10, losses: 0, ties: 0, sos: 0, sov: 0 }],
    ['D', { wins: 5, losses: 5, ties: 0, sos: 0, sov: 0 }],
    ['E', { wins: 0, losses: 10, ties: 0, sos: 0, sov: 0 }]
]);

// Schedule:
// A played C and D. (Opponent wins: 10 + 5 = 15. Opponent games: 10 + 10 = 20. SOS = 0.75)
// A beat C and D. (SOV = 0.75)
// B played D and E. (Opponent wins: 5 + 0 = 5. Opponent games: 10 + 10 = 20. SOS = 0.25)
// B beat E, lost to D. (SOV = E's record = 0/10 = 0.00)

const allGames = [
    { id: 'g1', homeTeamId: 'A', awayTeamId: 'C' },
    { id: 'g2', homeTeamId: 'A', awayTeamId: 'D' },
    { id: 'g3', homeTeamId: 'B', awayTeamId: 'D' },
    { id: 'g4', homeTeamId: 'B', awayTeamId: 'E' }
];

const gameResults = new Map([
    ['g1', 'A'], // A beat C
    ['g2', 'A'], // A beat D
    ['g3', 'D'], // D beat B
    ['g4', 'B']  // B beat E
]);

// Build Schedule Map (logic from monteCarlo.ts)
const scheduleMap = new Map();
teams.forEach(t => scheduleMap.set(t, []));
allGames.forEach(g => {
    scheduleMap.get(g.homeTeamId).push(g.awayTeamId);
    scheduleMap.get(g.awayTeamId).push(g.homeTeamId);
});

const winsAgainst = new Map(teams.map(id => [id, []]));
for (const game of allGames) {
    const winner = gameResults.get(game.id);
    winsAgainst.get(winner).push(winner === game.homeTeamId ? game.awayTeamId : game.homeTeamId);
}

require('./with-simulator.cjs')(async load => {
    const { computeScheduleStrength } = await load('simulation/scheduleStrength');
    computeScheduleStrength({ statsMap, scheduleMap, winsAgainst,
        teamIdToIdx: new Map(teams.map((id, index) => [id, index])), numTeams: teams.length });
    assert.equal(statsMap.get('A').sos, 0.75);
    assert.equal(statsMap.get('A').sov, 0.75);
    assert.equal(statsMap.get('B').sos, 0.25);
    assert.equal(statsMap.get('B').sov, 0);
    console.log('All four schedule-strength checks passed.');
}).catch(error => { console.error(error); process.exitCode = 1; });
