const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const brier = (rows, probability, outcome) => mean(rows.map(row => (row[probability] - outcome(row)) ** 2)).toFixed(4);

export function report(teams, games, coverage, simulations, scenarios) {
    const lines = ['# Historical forecast results', '', `Each forecast uses ${simulations.toLocaleString('en-US')} seeded simulations. Lower Brier scores are better.`, '',
        'The baseline assigns 50% to either side in each decisive remaining game. Elo uses the completed scores. Game-prices adds available game quotes to Elo. Playoff-fit and division-fit independently adjust the starting ratings toward playoff or division-title prices before picks. Division-quarter tests retaining one quarter of the fitted division adjustment as a sensitivity check.', '',
        'The Brier score is the mean squared difference between a probability and its binary outcome. Each club contributes one forecast per week. Each decisive game contributes once, using the probability at the weekly cutoff. Repeated weekly forecasts share a season outcome.', '',
        '| Seasons | Model | Team forecasts | Playoff | Division | Wild card | Bye | Decisive games | Home win |',
        '|---|---|---:|---:|---:|---:|---:|---:|---:|'];
    for (const year of ['2021–25', 2021, 2022, 2023, 2024, 2025]) {
        for (const model of year === 2025 ? ['baseline', 'elo', 'game-prices', 'playoff-fit', 'division-fit', 'division-quarter'] : ['baseline', 'elo']) {
            const include = r => (typeof year === 'string' || r[0] === year) && r[2] === model;
            const t = teams.filter(include), g = games.filter(include);
            const metrics = [brier(t, 5, r => r[4] <= 7), brier(t, 6, r => r[4] <= 4),
                brier(t, 7, r => r[4] >= 5 && r[4] <= 7), brier(t, 8, r => r[4] === 1)];
            lines.push('| ' + [year, model, t.length, ...metrics, g.length, brier(g, 6, r => r[5])].join(' | ') + ' |');
        }
    }
    lines.push('', '## Playoff probability calibration', '', '| Model and seasons | Forecast range | Count | Mean forecast | Qualified |',
        '|---|---|---:|---:|---:|');
    for (const [model, seasons] of [['elo', '2021–25'], ['game-prices', '2025'], ['playoff-fit', '2025']]) {
        const selected = teams.filter(r => r[2] === model);
        for (let band = 0; band < 5; band++) {
            const bin = selected.filter(row => Math.min(4, Math.floor(row[5] * 5)) === band);
            if (!bin.length) continue;
            const pct = n => (n * 100).toFixed(1) + '%';
            lines.push(`| ${model} ${seasons} | ${band * 20}–${(band + 1) * 20}% | ${bin.length} | ${pct(mean(bin.map(r => r[5])))} | ${pct(mean(bin.map(r => r[4] <= 7)))} |`);
        }
    }
    lines.push('', '## Archived 2025 market coverage', '', 'Game counts include all remaining games with a matched price at that cutoff. A contract can contribute at multiple cutoffs.',
        '', '| Week | Game prices | Team playoff prices | Division prices |', '|---:|---:|---:|---:|', ...coverage.map(([, w, g, t, d]) => `| ${w} | ${g} | ${t} | ${d} |`));
    lines.push('', '## Forecasts after a game pick', '',
        'Each week we select the earliest scheduled game (game ID breaks simultaneous kickoff ties). We compare the forecast just before kickoff with a paired run that fixes only the eventual winner or tie. Both runs use the same pregame inputs and random draws. Each of the two participating teams is scored against its final season outcome. This tests the branch that actually happened. Other branches have no observed season outcome.', '',
        '| Model | Seasons | Team forecasts | Playoff before | After pick | Division before | After pick | Bye before | After pick |',
        '|---|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const model of ['elo', 'game-prices', 'division-fit', 'division-quarter']) {
        const rows = scenarios.filter(r => r[2] === model);
        const scores = [7, 8, 9, 10, 11, 12].map(i => brier(rows, i, r => i < 9 ? r[6] <= 7 : i < 11 ? r[6] <= 4 : r[6] === 1));
        lines.push('| ' + [model, model === 'elo' ? '2021–25' : '2025', rows.length, ...scores].join(' | ') + ' |');
    }
    return lines.join('\n') + '\n';
}
