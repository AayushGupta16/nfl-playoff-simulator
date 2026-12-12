// Solve a regularized paired-comparison fit relative to each team's score-derived rating.
// A quoted game contributes one matchup. Correlated model forecasts get less weight per matchup.
export function fitMatchupRatings(lib, games, prior, quoted, predicted) {
    const ratings = new Map(prior);
    const opponents = new Map(Array.from(prior.keys(), (id) => [id, []]));
    for (const game of games) {
        if (game.isFinished) continue;
        const price = quoted.get(game.id) ?? predicted.get(game.id);
        if (price === undefined) continue;
        const weight = quoted.has(game.id) ? 1 : 0.12;
        const difference = lib.winProbToEloDiff(price) - (game.neutralSite ? 0 : lib.HOME_FIELD_ADVANTAGE)
            - (game.homeScheduleElo ?? 0);
        opponents.get(game.homeTeamId).push([game.awayTeamId, difference, weight]);
        opponents.get(game.awayTeamId).push([game.homeTeamId, -difference, weight]);
    }
    for (let pass = 0; pass < 100; pass++) {
        let change = 0;
        for (const [id, fixtures] of opponents) {
            let total = prior.get(id),
                weightSum = 1;
            for (const [opponent, difference, weight] of fixtures) {
                total += weight * (ratings.get(opponent) + difference);
                weightSum += weight;
            }
            const next = total / weightSum;
            change = Math.max(change, Math.abs(ratings.get(id) - next));
            ratings.set(id, next);
        }
        if (change < 0.000001) return ratings;
    }
    throw new Error('Matchup ratings did not converge');
}
