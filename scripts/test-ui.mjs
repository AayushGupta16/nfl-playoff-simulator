// Exercise the production UI against a frozen season without network dependencies.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';

const read = async (name) =>
  JSON.parse(await readFile(new URL('backtest/data/' + name + '.json', import.meta.url), 'utf8'));
const ssr = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
});
let season, markets;
try {
  const { snapshot, weeklyCutoff, asOfQuotes } = await ssr.ssrLoadModule('/scripts/backtest/replay.ts');
  const rows = await read(2025);
  const cutoff = weeklyCutoff(rows, 14);
  season = snapshot(2025, rows, cutoff);
  markets = asOfQuotes(await read('2025-quotes'), 14, cutoff);
} finally {
  await ssr.close();
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 920 },
  });
  let feedAvailable = true;
  let marketsAvailable = true;
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/season')
      return route.fulfill(
        feedAvailable ? { json: season } : { status: 502, json: { error: 'Feed unavailable' } },
      );
    if (url.pathname.startsWith('/api/kalshi/')) {
      const series = url.searchParams.get('series_ticker');
      return route.fulfill({ json: { markets: marketsAvailable ? markets.filter((m) => m.ticker.startsWith(series + '-')) : [] } });
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Exercise recovery from a failed forecast without restoring manual run settings.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.action === 'SIMULATE' && !sessionStorage.getItem('failed-once')) {
        sessionStorage.setItem('failed-once', '1');
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'ERROR', error: 'Test calculation failure' } })));
        return;
      }
      return post.call(this, message, ...args);
    };
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Retry forecast' }).click();
  const standings = page.getByRole('heading', { name: 'Playoff Chances' });
  await page.getByText(/10,000 SIMS/).waitFor();
  const teams = page.getByRole('button', { name: /^Details for / });
  assert.equal(await teams.count(), 32);
  for (const conference of ['AFC', 'NFC', 'ALL']) {
    await page.getByRole('button', { name: conference, exact: true }).click();
    assert.equal(await teams.count(), conference === 'ALL' ? 32 : 16);
  }

  const schedule = page.getByRole('heading', { name: 'Schedule', exact: true });
  assert.ok((await schedule.boundingBox()).x < (await standings.boundingBox()).x);
  assert.ok(await page.getByRole('columnheader', { name: 'Market', exact: true }).isVisible());
  const firstSeed = page.getByRole('columnheader', { name: '1st Seed' });
  await firstSeed.getByRole('button').press('Enter');
  assert.equal(await firstSeed.getAttribute('aria-sort'), 'descending');
  await firstSeed.getByRole('button').press('Enter');
  assert.equal(await firstSeed.getAttribute('aria-sort'), 'ascending');

  assert.equal(await page.getByRole('textbox', { name: 'Number of simulations' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: /Run Sim/ }).count(), 0);
  assert.equal(await page.getByRole('checkbox', { name: /Adjust team ratings/ }).count(), 0);
  const resultsSearch = page.getByRole('searchbox', { name: 'Search teams in results' });
  const picksSearch = page.getByRole('searchbox', { name: 'Search matchups by team' });
  await resultsSearch.fill('  Was  ');
  assert.equal(await teams.count(), 1);
  assert.ok(await page.getByRole('button', { name: /Details for Washington/ }).isVisible());
  await page.getByRole('button', { name: 'AFC', exact: true }).click();
  assert.ok(await page.getByText('No teams match these filters.').isVisible());
  await page.getByRole('button', { name: 'ALL', exact: true }).click();
  await resultsSearch.fill('');
  const week = page.getByRole('button', { name: 'Week 14', exact: true });
  await week.click();
  assert.equal(await week.getAttribute('aria-expanded'), 'false');
  await week.click();
  const pick = page.getByRole('button', { name: /^Pick / }).first();
  const reset = page.getByRole('button', { name: /^Reset picks/i });
  const undo = page.getByRole('button', { name: 'Undo reset' });
  const settled = () => page.locator('table[aria-busy="false"]').waitFor();
  await picksSearch.fill('Detroit DAL');
  const lionsPick = page.getByRole('button', { name: 'Pick Detroit Lions', exact: true });
  const cowboysPick = page.getByRole('button', { name: 'Pick Dallas Cowboys', exact: true });
  assert.equal(await page.getByRole('button', { name: /^Pick / }).count(), 2);
  const lions = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Details for Detroit Lions' }) });
  const marketCoverage = page.getByText(/Before picks, .* priced teams are within 2 percentage points/);
  const baselineCoverage = await marketCoverage.textContent();
  const baselineOdds = await lions.getByRole('cell').last().innerText();
  await cowboysPick.click();
  await lionsPick.click();
  await settled();
  assert.equal(await marketCoverage.textContent(), baselineCoverage);
  assert.ok(await lions.getByRole('cell').last().locator('[aria-label^="+"]').isVisible());
  assert.equal(await lionsPick.getAttribute('aria-pressed'), 'true');
  await picksSearch.fill('absent');
  assert.ok(await page.getByText('No remaining matchups match your search.').isVisible());
  assert.equal(await page.getByRole('button', { name: /^Pick / }).count(), 0);
  await picksSearch.fill('Detroit DAL');
  assert.equal(await lionsPick.getAttribute('aria-pressed'), 'true');
  const pickedOdds = await lions.getByRole('cell').last().innerText();
  await reset.click();
  assert.equal(await lions.getByRole('cell').last().innerText(), baselineOdds);
  await undo.click();
  await settled();
  assert.equal(await lions.getByRole('cell').last().innerText(), pickedOdds);

  // Make a second pick in a different week from the expanded schedule.
  await picksSearch.fill('');
  await page.getByRole('button', { name: 'Details for Detroit Lions' }).click();
  const details = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Win/Loss Tree' }) });
  const teamPicks = details.getByRole('button', { name: 'Pick Detroit Lions', exact: true });
  const secondPick = teamPicks.nth(1);
  await secondPick.scrollIntoViewIfNeeded();
  const top = () => secondPick.evaluate(el => el.getBoundingClientRect().top);
  const beforeTop = await top();
  const teamOrder = () => teams.evaluateAll(items => items.map(item => item.getAttribute('aria-label')));
  const originalOrder = await teamOrder();
  await page.evaluate(() => {
    window.forecastScrolls = 0;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) { window.forecastScrolls++; return scroll.call(this, options); };
  });
  await secondPick.click();
  await settled();
  assert.equal(await teamPicks.first().getAttribute('aria-pressed'), 'true');
  assert.equal(await secondPick.getAttribute('aria-pressed'), 'true');
  assert.ok(await page.getByRole('button', { name: 'Reset picks (2)', exact: true }).isVisible());
  assert.notEqual(await lions.getByRole('cell').last().innerText(), pickedOdds);
  assert.ok(Math.abs(await top() - beforeTop) <= 2, 'Expanded game moved after calculation');
  assert.deepEqual(await teamOrder(), originalOrder);
  assert.equal(await page.evaluate(() => window.forecastScrolls), 0);
  await reset.click();
  assert.equal(await lions.getByRole('cell').last().innerText(), baselineOdds);
  assert.equal(await teamPicks.first().getAttribute('aria-pressed'), 'false');
  assert.equal(await secondPick.getAttribute('aria-pressed'), 'false');
  await undo.click();
  await settled();
  assert.equal(await teamPicks.first().getAttribute('aria-pressed'), 'true');
  assert.equal(await secondPick.getAttribute('aria-pressed'), 'true');
  await teamPicks.first().click();
  await reset.click(); // Cancel a pending edit and restore the baseline.
  await settled();
  assert.equal(await lions.getByRole('cell').last().innerText(), baselineOdds);
  await page.getByRole('button', { name: 'Details for Detroit Lions' }).click();

  await page.getByRole('button', { name: 'Details for Detroit Lions' }).press('Enter');
  await page.getByRole('button', { name: 'Win/Loss Tree' }).click();
  await page.getByText('Playoff Leverage Tree', { exact: true }).waitFor({ timeout: 90000 });
  const splitCards = async () => Promise.all(['graphics-win', 'graphics-loss'].map(async id => {
    const card = await page.getByTestId(id).textContent();
    return card.match(/[<>]?\d+(?:\.\d+)?%/g);
  }));
  const interactiveCards = await splitCards();
  assert.ok(interactiveCards.every(card => card?.length));
  await page.goto(origin + '/graphics');
  await page.waitForFunction(() => window.__GRAPHICS_READY__);
  const generated = await page.evaluate(() => {
    const team = window.__GRAPHICS_TEAMS__.find(t => t.name === 'Detroit Lions');
    return window.__GRAPHICS_GENERATE__(team.id, 10000);
  });
  assert.ok(generated.included);
  assert.deepEqual(await splitCards(), interactiveCards);
  await page.goto(origin);
  await page.getByText(/10,000 SIMS/).waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Page overflow at ' + width,
    );
    assert.ok(await page.locator('header a').first().evaluate(link =>
      link.getBoundingClientRect().height <= link.closest('header').getBoundingClientRect().height), 'Header overflow at ' + width);
    assert.ok(await page.getByRole('table').evaluate(table => table.parentElement.scrollWidth <= table.parentElement.clientWidth + 1),
      'Results table overflow at ' + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Make Picks', exact: true }).click();
  await picksSearch.fill('BUF');
  await pick.click();
  assert.ok(!await reset.isDisabled());
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  assert.ok(await standings.isVisible());
  assert.ok(await reset.isVisible());
  await reset.click();
  await page.getByRole('button', { name: 'Make Picks', exact: true }).click();
  assert.equal(await pick.getAttribute('aria-pressed'), 'false');
  await undo.click();
  assert.equal(await pick.getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await resultsSearch.fill('Bills');
  assert.equal(await teams.count(), 1);
  await page.getByRole('link', { name: 'Methodology' }).click();
  await page.getByRole('heading', { name: 'How the forecasts performed' }).waitFor();
  await page.getByRole('link', { name: 'Back to Simulator' }).click();
  await page.getByText(/10,000 SIMS/).waitFor();

  feedAvailable = false;
  await page.reload();
  await page.getByRole('alert').getByText('Simulator unavailable', { exact: true }).waitFor();
  assert.equal(await teams.count(), 0);
  feedAvailable = true;
  marketsAvailable = false;
  await page.getByRole('button', { name: 'Retry loading' }).click();
  await page.getByText(/10,000 SIMS/).waitFor();
  assert.equal(await teams.count(), 32);
  assert.equal(await page.getByRole('checkbox', { name: /Adjust team ratings/ }).count(), 0);
  assert.deepEqual(errors, []);
  console.log('Verified desktop and mobile picks across weeks, stable expanded schedules, reset and undo, odds, search, sorting, win/loss tree and feed recovery.');
} finally {
  await browser?.close();
  await server.close();
}
