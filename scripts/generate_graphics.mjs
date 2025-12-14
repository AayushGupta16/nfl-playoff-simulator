#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { mkdir, writeFile } from 'node:fs/promises';

import { createServer } from 'vite';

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
const outDir = String(args.outDir ?? 'graphics');
const headless = String(args.headless ?? 'true') !== 'false';
const concurrency = Math.max(1, Number(args.concurrency ?? args.threads ?? 4));

if (!Number.isFinite(simCount) || simCount <= 0) {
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
    this.teamTimes = [];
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
console.log(`  Output dir:     ${outDir}`);
console.log(`  Concurrency:    ${concurrency} parallel workers`);
console.log(`  Headless:       ${headless}`);
console.log(`${'═'.repeat(60)}\n`);

const server = await createServer({
  logLevel: 'error',
  server: {
    port: Number(args.port ?? 5179),
    strictPort: false,
  }
});

await server.listen();
const address = server.httpServer?.address();
const port =
  typeof address === 'object' && address && 'port' in address ? address.port : 5179;
const baseUrl = `http://localhost:${port}`;

console.log(`[init] Vite server running at ${baseUrl}`);

// ─────────────────────────────────────────────────────────────
// Browser setup
// ─────────────────────────────────────────────────────────────
const browser = await chromium.launch({ headless });

// Create a "scout" page to get the team list and wait for calibration
console.log(`[init] Loading team data and calibrating Elo...`);
const scoutPage = await browser.newPage({
  viewport: { width: 1800, height: 1200 },
  deviceScaleFactor: 2,
});

// Use 'domcontentloaded' instead of 'networkidle' since the page fetches external APIs
await scoutPage.goto(`${baseUrl}/graphics`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
// Wait for data load + calibration (can take 60+ seconds)
await scoutPage.waitForFunction(() => window.__GRAPHICS_READY__ === true, null, { timeout: 5 * 60 * 1000 });

/** @type {{id: string, name: string, logo?: string}[]} */
const teams = await scoutPage.evaluate(() => window.__GRAPHICS_TEAMS__ ?? []);
console.log(`[init] ${teams.length} teams loaded. Starting generation...\n`);

await scoutPage.close();

// ─────────────────────────────────────────────────────────────
// Worker function (processes one team on a dedicated page)
// ─────────────────────────────────────────────────────────────
async function processTeam(team, pagePool, progress) {
  // Get a page from the pool
  const page = pagePool.pop();
  if (!page) throw new Error('No page available');

  try {
    // Ensure page is at /graphics and ready
    const currentUrl = page.url();
    if (!currentUrl.includes('/graphics')) {
      await page.goto(`${baseUrl}/graphics`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.waitForFunction(() => window.__GRAPHICS_READY__ === true, null, { timeout: 5 * 60 * 1000 });
    }

    /** @type {{included: boolean, dirName: string, title: string, team: {id: string, name: string}, week: number | null}} */
    const res = await page.evaluate(async ({ teamId, sims }) => {
      // @ts-ignore - injected by /graphics route
      return await window.__GRAPHICS_GENERATE__(teamId, sims);
    }, { teamId: team.id, sims: simCount });

    if (!res.included) {
      progress.tick(team.name, true);
      pagePool.push(page);
      return;
    }

    const teamDir = path.join(outDir, res.dirName);
    await mkdir(teamDir, { recursive: true });
    await writeFile(path.join(teamDir, 'title.txt'), `${res.title}\n`, 'utf8');

    // Ensure the rendered cards are for the current team before screenshotting.
    await page.waitForFunction(
      (teamName) => {
        const el = document.querySelector('[data-testid="graphics-win"]');
        return !!el && (el.textContent ?? '').includes(teamName);
      },
      team.name,
      { timeout: 10 * 60 * 1000 }
    );

    // Wait for logos to load from ESPN CDN
    await page.waitForTimeout(5000);

    const winCard = page.locator('[data-testid="graphics-win"]');
    const lossCard = page.locator('[data-testid="graphics-loss"]');

    await winCard.screenshot({ path: path.join(teamDir, 'win.png') });
    await lossCard.screenshot({ path: path.join(teamDir, 'loss.png') });

    progress.tick(team.name, false);
  } finally {
    // Return page to pool
    pagePool.push(page);
  }
}

// ─────────────────────────────────────────────────────────────
// Pool-based parallel execution
// ─────────────────────────────────────────────────────────────
async function runWithPool(items, poolSize, worker) {
  const results = [];
  const executing = new Set();

  for (const item of items) {
    const p = worker(item).then((result) => {
      executing.delete(p);
      return result;
    });
    results.push(p);
    executing.add(p);

    if (executing.size >= poolSize) {
      await Promise.race(executing);
    }
  }

  return Promise.all(results);
}

// ─────────────────────────────────────────────────────────────
// Main execution
// ─────────────────────────────────────────────────────────────
try {
  // Create page pool
  console.log(`[init] Creating ${concurrency} browser pages...`);
  const pagePool = [];
  for (let i = 0; i < concurrency; i++) {
    const page = await browser.newPage({
      viewport: { width: 1800, height: 1200 },
      deviceScaleFactor: 2,
    });
    await page.goto(`${baseUrl}/graphics`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(() => window.__GRAPHICS_READY__ === true, null, { timeout: 5 * 60 * 1000 });
    pagePool.push(page);
  }
  console.log(`[init] Page pool ready. Starting parallel generation...\n`);

  const progress = new ProgressTracker(teams.length);

  // Process teams in parallel with pool
  await runWithPool(teams, concurrency, async (team) => {
    await processTeam(team, pagePool, progress);
  });

  progress.summary();

} finally {
  await browser.close().catch(() => {});
  await server.close();
}
