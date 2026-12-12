import { readFileSync } from 'node:fs';

const runs = Number(process.env.NFL_WEIGHT_RUNS ?? 20000);
const seedOffset = Number(process.env.NFL_WEIGHT_SEED ?? 0);
const dir = new URL('../../.backtest-results/season-weights/' + runs + '-' + seedOffset + '/', import.meta.url);
const weeks = Array.from({ length: 18 }, (_, i) => {
    const week = JSON.parse(readFileSync(new URL('week-' + (i + 1) + '.json', dir)));
    if (week.week !== i + 1 || week.runs !== runs || week.seedOffset !== seedOffset) throw new Error('Inconsistent weekly results');
    return week;
});
const names = weeks[0].scored.map(model => model.name);
function value(name, key, sample = weeks) {
    let total = 0, count = 0;
    for (const week of sample) {
        const pair = week.scored.find(m => m.name === name).sums[key];
        if (pair) { total += pair[0]; count += pair[1]; }
    }
    if (!count) throw new Error('Missing scores for ' + key);
    return { mean: total / count, count };
}
function table(headers, rows) {
    for (const row of [headers, headers.map(() => '---'), ...rows]) console.log('| ' + row.join(' | ') + ' |');
    console.log();
}
console.log('### Forecast accuracy\n\nMean Brier scores by forecast. Lower is better.\n');
const metrics = [
    ['Playoffs, before picks', 'base.playoff'], ['Division, before picks', 'base.division'], ['No. 1 seed, before picks', 'base.bye'],
    ['Playoffs, one pick', 'one.playoff'], ['Division, one pick', 'one.division'], ['No. 1 seed, one pick', 'one.bye'],
    ['Playoffs, two picks', 'two.playoff'], ['Division, two picks', 'two.division'], ['No. 1 seed, two picks', 'two.bye'],
    ['Current-week game winner', 'thisWeek.home'], ['Future unpriced game winner', 'unquoted.home'],
];
table(['Forecast', 'Count', ...names], metrics.map(([label, key]) =>
    [label, value(names[0], key).count, ...names.map(name => value(name, key).mean.toFixed(4))]));

console.log('### Improvement from revealing the pick\n\nPregame Brier score minus post-pick Brier score for the same clubs. Positive means the pick improved the forecast.\n');
table(['Forecast', ...names], ['one', 'two'].flatMap(pick => ['playoff', 'division', 'bye'].map(event =>
    [pick + ' / ' + event, ...names.map(name => (value(name, pick + 'Before.' + event).mean - value(name, pick + '.' + event).mean).toFixed(4))])));
console.log('### Agreement with contemporaneous quotes\n\nRoot mean squared gap in percentage points, evaluated on fresh simulation draws.\n');
table(['Market', 'Quotes', ...names], ['game', 'playoff', 'division'].map(kind => {
    const key = 'marketGap.' + kind;
    return [kind, value(names[0], key).count, ...names.map(name => (100 * Math.sqrt(value(name, key).mean)).toFixed(2))];
}));
console.log('### Playoff accuracy by season phase\n');
table(['Weeks', ...names], [0, 6, 12].map(i => [i + 1 + ' to ' + (i + 6),
    ...names.map(name => value(name, 'base.playoff', weeks.slice(i, i + 6)).mean.toFixed(4))]));
console.log('### Effective sample sizes\n\nSmallest effective sample across the 18 held-out weeks or their scored pick scenarios.\n');
table(['Model', 'Baseline', 'One pick', 'Two picks'], ['Market weighted', 'Weighted Elo'].map(name => {
    const rows = weeks.map(w => w.diagnostics.find(m => m.name === name));
    return [name, ...[r => r.ess, r => r.minEss.one, r => r.minEss.two].map(f => Math.round(Math.min(...rows.map(f))))];
}));
