#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';

import { build, preview } from 'vite';

// Playwright is used to render the React UI and screenshot the win/loss cards.
// Install once:
//   npm i -D playwright
//   npx playwright install chromium
import { chromium } from 'playwright';

// ─────────────────────────────────────────────────────────────
// CLI args
// ─────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const [k, v] = a.slice(2).split('=');
    args[k] = v ?? 'true';
  }
  return args;
}

const args = parseArgs(process.argv);
const simCount = Number(args.sims ?? args.simCount ?? 50000);
const headless = String(args.headless ?? 'true') !== 'false';
const concurrency = Number(args.concurrency ?? args.threads ?? 4);
if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error("Invalid graphics concurrency");

if (!Number.isSafeInteger(simCount) || simCount <= 0 || simCount > 0xffffffff) {
  console.error(`Invalid --sims value: ${args.sims}`);
  process.exit(1);
}

// ─────────────────────────────────────────────────────────────
// Progress tracking
// ─────────────────────────────────────────────────────────────
class ProgressTracker {
  constructor(total) {
    this.total = total;
    this.completed = 0;
    this.skipped = 0;
    this.startTime = Date.now();
  }

  tick(teamName, wasSkipped = false) {
    this.completed++;
    if (wasSkipped) this.skipped++;
    
    const elapsed = (Date.now() - this.startTime) / 1000;
    const avgPerTeam = elapsed / this.completed;
    const remaining = this.total - this.completed;
    const eta = remaining * avgPerTeam;
    
    const pct = ((this.completed / this.total) * 100).toFixed(1);
    const etaStr = this.formatTime(eta);
    const elapsedStr = this.formatTime(elapsed);
    
    const status = wasSkipped ? '⏭️  SKIP' : '✅ DONE';
    const bar = this.progressBar(this.completed, this.total, 20);
    
    console.log(`${bar} ${pct}% | ${status}: ${teamName} | ${this.completed}/${this.total} | ⏱️  ${elapsedStr} elapsed | ~${etaStr} remaining`);
  }

  progressBar(current, total, width) {
    const filled = Math.round((current / total) * width);
    const empty = width - filled;
    return `[${'█'.repeat(filled)}${'░'.repeat(empty)}]`;
  }

  formatTime(seconds) {
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    return `${mins}m ${secs}s`;
  }

  summary() {
    const elapsed = (Date.now() - this.startTime) / 1000;
    const generated = this.completed - this.skipped;
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`✨ COMPLETE!`);
    console.log(`   Generated: ${generated} teams`);
    console.log(`   Skipped:   ${this.skipped} teams (no 10-90% odds)`);
    console.log(`   Total time: ${this.formatTime(elapsed)}`);
    console.log(`${'─'.repeat(60)}\n`);
  }
}

// ─────────────────────────────────────────────────────────────
// Vite server
// ─────────────────────────────────────────────────────────────
console.log(`\n${'═'.repeat(60)}`);
console.log(`  NFL Playoff Leverage Tree Graphics Generator`);
console.log(`${'═'.repeat(60)}`);
console.log(`  Sims per node:  ${simCount.toLocaleString()}`);
console.log(`  Concurrency:    ${concurrency} parallel workers`);
console.log(`  Headless:       ${headless}`);
console.log(`${'═'.repeat(60)}\n`);

const bundle = await mkdtemp(path.join(tmpdir(), 'nfl-graphics-build-'));
let server;
let browser;
try {
  // A dev server can reload a page mid-tree when a dependency changes.
  // Build an isolated production renderer once for the entire batch.
  const buildOptions = { outDir: bundle, emptyOutDir: true };
  await build({ logLevel: 'error', build: buildOptions });
  server = await preview({ logLevel: 'error', build: buildOptions,
    preview: { host: '127.0.0.1', port: Number(args.port ?? 5179), strictPort: false } });
  const address = server.httpServer.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ headless });
  await runBatch(browser, baseUrl);
} finally {
  await browser?.close();
  await server?.close();
  await rm(bundle, { recursive: true, force: true });
}

async function runBatch(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1800, height: 1200 }, deviceScaleFactor: 2 });
  const responses = new Map();
  // All pages rendering this batch use the same successful schedule and market responses.
  await context.route('**/api/**', async route => {
    const key = route.request().url();
    let pending = responses.get(key);
    if (!pending) {
      pending = route.fetch().then(async response => {
        const data = { status: response.status(), contentType: 'application/json', body: await response.text() };
        await response.dispose();
        return data;
      });
      responses.set(key, pending);
    }
    try {
      const result = await pending;
      if (result.status !== 200 && responses.get(key) === pending) responses.delete(key);
      await route.fulfill(result);
    } catch {
      if (responses.get(key) === pending) responses.delete(key);
      await route.abort();
    }
  });

  async function openPage() {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/graphics`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(() => window.__GRAPHICS_READY__ || document.querySelector('.text-red-700'), null, { timeout: 60_000 });
    if (!await page.evaluate(() => window.__GRAPHICS_READY__)) throw new Error('The graphics page could not load its season.');
    return page;
  }

  const first = await openPage();
  const { teams, season } = await first.evaluate(() => ({ teams: window.__GRAPHICS_TEAMS__, season: window.__GRAPHICS_SEASON__ }));
  if (teams?.length !== 32 || !season) throw new Error('Incomplete graphics season.');
  const outDir = String(args.outDir ?? path.join('graphics', String(season.year), season.week ? `week-${season.week}` : 'final'));
  await mkdir(outDir, { recursive: true });
  const stage = await mkdtemp(path.join(outDir, '.render-'));
  console.log(`[init] Rendering ${teams.length} teams for ${outDir}`);
  const queue = [...teams];
  const progress = new ProgressTracker(teams.length);
  const included = new Set();
  async function render(page) {
    while (queue.length) {
      const team = queue.shift();
      const result = await renderTeam(team, page, stage);
      if (result.included) included.add(result.dirName);
      progress.tick(team.name, !result.included);
    }
  }
  const pages = [first, ...await Promise.all(Array.from({ length: Math.min(teams.length, concurrency) - 1 }, openPage))];
  const workers = await Promise.allSettled(pages.map(render));
  const failure = workers.find(worker => worker.status === 'rejected');
  if (failure) {
    await rm(stage, { recursive: true, force: true });
    throw failure.reason;
  }

  await publishBatch(outDir, stage, teams, included);
  progress.summary();
}

async function publishBatch(outDir, stage, teams, included) {
  const archive = path.join(outDir, '.previous', path.basename(stage));
  const names = ['win.png', 'loss.png', 'title.txt'];
  const lock = path.join(outDir, '.publishing');
  // Concurrent renders are independent. Only one can replace the visible files.
  await mkdir(lock).catch(error => {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`A batch is already being published to ${outDir}. Rendered files are in ${stage}.`);
  });
  const moves = [];
  async function move(from, to) {
    await mkdir(path.dirname(to), { recursive: true });
    await rename(from, to);
    moves.push({ from, to });
  }
  try {
    for (const team of teams) {
      const dirName = team.name.trim().replace(/\s+/g, '_');
      const target = path.join(outDir, dirName);
      const previous = await readdir(target).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
      for (const file of names.filter(name => previous.includes(name))) {
        await move(path.join(target, file), path.join(archive, dirName, file));
      }
      if (included.has(dirName)) {
        for (const file of names) await move(path.join(stage, dirName, file), path.join(target, file));
      } else if (previous.length && previous.every(file => names.includes(file))) {
        await rmdir(target);
      }
    }
  } catch (error) {
    for (const { from, to } of moves.reverse()) {
      await mkdir(path.dirname(from), { recursive: true });
      await rename(to, from);
    }
    throw error;
  } finally {
    await rmdir(lock);
  }
  await rm(stage, { recursive: true, force: true });
}

async function renderTeam(team, page, stage) {
  const res = await page.evaluate(async ({ teamId, sims }) => {
    // @ts-ignore - injected by /graphics route
    return await window.__GRAPHICS_GENERATE__(teamId, sims);
  }, { teamId: team.id, sims: simCount });

  if (!res.included) return res;

  const teamDir = path.join(stage, res.dirName);
  await mkdir(teamDir, { recursive: true });
  await writeFile(path.join(teamDir, 'title.txt'), `${res.title}\n`, 'utf8');

  // Ensure the rendered cards are for the current team before screenshotting.
  await page.waitForFunction(
    (teamName) => {
      const heading = document.querySelector('[data-testid="graphics-win"] h1');
      return heading?.textContent?.trim() === teamName;
    },
    team.name,
    { timeout: 10 * 60 * 1000 }
  );

  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-testid^="graphics-"] img')].every(img => img.complete)
  );

  const winCard = page.locator('[data-testid="graphics-win"]');
  const lossCard = page.locator('[data-testid="graphics-loss"]');

  await winCard.screenshot({ path: path.join(teamDir, 'win.png') });
  await lossCard.screenshot({ path: path.join(teamDir, 'loss.png') });

  return res;
}
