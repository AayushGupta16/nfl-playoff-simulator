/**
 * Calibration tuner / convergence tester (Node-only; requires network).
 *
 * This script is executed via: `npm run tune:calibration`
 *
 * Primary uses:
 * - Compare calibration learning rates
 * - Compare calibration stopping metrics (max vs rmse vs mae)
 * - Compare constant vs staged subSims schedules (to minimize sims-to-threshold)
 *
 * Configuration is read from environment variables because vitest rejects unknown CLI flags.
 */

import { seededRandom } from '../src/utils/seededRandom';
import { test } from 'vitest';
import { fetchSeason } from '../src/services/nflService.ts';
import { loadSeasonInputs } from '../src/services/seasonData.ts';
import { runSimulation } from '../src/simulation/monteCarlo.ts';
import type { Game, Team } from '../src/types.ts';

type ThresholdMetric = 'max' | 'rmse' | 'mae';
type ClampMode = 'clamped' | 'unclamped';

type SubSimsSchedule =
  | { kind: 'constant'; subSims: number }
  | { kind: 'staged'; stages: Array<{ rounds: number; subSims: number }> };

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

function parseCsvNums(raw: string | undefined, fallback: number[]): number[] {
  if (!raw) return fallback;
  const xs = raw.split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n));
  return xs.length ? xs : fallback;
}

function parseSubSimsSchedule(raw: string | undefined, fallbackSubSims: number): SubSimsSchedule {
  if (!raw) return { kind: 'constant', subSims: fallbackSubSims };
  const s = raw.trim();
  if (!s) return { kind: 'constant', subSims: fallbackSubSims };
  const parts = s.split(',').map(p => p.trim()).filter(Boolean);
  const stages: Array<{ rounds: number; subSims: number }> = [];
  for (const p of parts) {
    const m = p.match(/^(\d+)\s*x\s*(\d+)$/i);
    if (!m) continue;
    const subSims = Number(m[1]);
    const rounds = Number(m[2]);
    if (!Number.isFinite(subSims) || !Number.isFinite(rounds) || subSims <= 0 || rounds <= 0) continue;
    stages.push({ subSims, rounds });
  }
  if (stages.length) return { kind: 'staged', stages };
  const n = Number(s);
  if (Number.isFinite(n) && n > 0) return { kind: 'constant', subSims: n };
  return { kind: 'constant', subSims: fallbackSubSims };
}

function getSubSimsForRound(schedule: SubSimsSchedule, roundIndex0: number): number {
  if (schedule.kind === 'constant') return schedule.subSims;
  let idx = roundIndex0;
  for (const st of schedule.stages) {
    if (idx < st.rounds) return st.subSims;
    idx -= st.rounds;
  }
  return schedule.stages[schedule.stages.length - 1]!.subSims;
}

function formatHistogram(values: number[]): string {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return Array.from(counts.keys())
    .sort((a, b) => a - b)
    .map(k => `${k}:${counts.get(k)}`)
    .join(' ');
}

function calibrateOnce(params: {
  teams: Team[];
  games: Game[];
  oddsMap: Map<string, number>;
  initialEloMap: Map<string, number>;
  targetPlayoffOdds: Map<string, number>;
  rounds: number;
  schedule: SubSimsSchedule;
  learningRate: number;
  threshold: number;
  thresholdMetric: ThresholdMetric;
  clampMode: ClampMode;
  clampAbsElo: number;
  seed: number;
}): { roundsRun: number; stoppedEarly: boolean; simsUsed: number; finalMaxDiff: number } {
  const {
    teams,
    games,
    oddsMap,
    initialEloMap,
    targetPlayoffOdds,
    rounds,
    schedule,
    learningRate,
    threshold,
    thresholdMetric,
    clampMode,
    clampAbsElo,
    seed
  } = params;

  const picks = new Map<string, string>();
  const eloMap = new Map<string, number>(initialEloMap);

  const random = seededRandom(seed);

  let roundsRun = 0;
  let stoppedEarly = false;
  let simsUsed = 0;
  let finalMaxDiff = 0;

  for (let i = 0; i < rounds; i++) {
    const subSims = getSubSimsForRound(schedule, i);
    simsUsed += subSims;
    const { teamResults } = runSimulation(teams, games, subSims, oddsMap, eloMap, picks, {}, random);

    let maxDiff = 0;
    let sumAbs = 0;
    let sumSq = 0;
    let n = 0;

    for (const res of teamResults) {
      const target = targetPlayoffOdds.get(res.teamName) ?? targetPlayoffOdds.get(res.teamId);
      if (target === undefined) continue;

      const diff = target - res.playoffProb;
      const abs = Math.abs(diff);
      maxDiff = Math.max(maxDiff, abs);
      sumAbs += abs;
      sumSq += diff * diff;
      n++;

      if (abs < threshold) continue;
      let adjustment = diff * learningRate;
      if (clampMode === 'clamped') adjustment = Math.max(-clampAbsElo, Math.min(clampAbsElo, adjustment));
      eloMap.set(res.teamId, (eloMap.get(res.teamId) ?? 1500) + adjustment);
    }

    roundsRun = i + 1;
    finalMaxDiff = maxDiff;

    const rmse = n > 0 ? Math.sqrt(sumSq / n) : 0;
    const mae = n > 0 ? sumAbs / n : 0;
    const stopValue = thresholdMetric === 'rmse' ? rmse : thresholdMetric === 'mae' ? mae : maxDiff;

    if (stopValue < threshold) {
      stoppedEarly = true;
      break;
    }
  }

  return { roundsRun, stoppedEarly, simsUsed, finalMaxDiff };
}

async function main(): Promise<void> {
  const env = (k: string) => process.env[k];

  const runs = Number(env('TUNE_RUNS') ?? 200);
  const rounds = Number(env('TUNE_ROUNDS') ?? 10);
  const threshold = Number(env('TUNE_THRESHOLD') ?? 0.02);
  const thresholdMetric = (String(env('TUNE_THRESHOLD_METRIC') ?? 'rmse').toLowerCase() as ThresholdMetric);

  const learningRates = parseCsvNums(env('TUNE_LEARNING_RATES'), [500]).filter(n => n > 0);
  const clampAbs = Number(parseCsvNums(env('TUNE_CLAMP_ABS_ELOS'), [50])[0] ?? 50);
  const clampModes: ClampMode[] = ['unclamped', 'clamped'];

  const subSims = Number(env('TUNE_SUB_SIMS') ?? 1000);
  const schedule = parseSubSimsSchedule(env('TUNE_SUB_SIMS_SCHEDULE'), subSims);

  console.log('=== Calibration Convergence Tuner ===');
  console.log(`runs=${runs} rounds=${rounds} thresholdMetric=${thresholdMetric} threshold=${(threshold * 100).toFixed(2)}%`);
  console.log(`learningRates=[${learningRates.join(', ')}] clampAbs=${clampAbs}`);
  if (env('TUNE_SUB_SIMS_SCHEDULE')) console.log(`subSimsSchedule=${env('TUNE_SUB_SIMS_SCHEDULE')}`);
  else console.log(`subSims=${subSims} (constant)`);
  console.log('');

  const { teams, games, marketOdds: gameOdds, playoffOdds, elos: initialEloMap } = await loadSeasonInputs(await fetchSeason());
  console.log(`Loaded ${teams.length} teams, ${games.length} games, ${gameOdds.size} game markets and ${playoffOdds.size} playoff markets.`);
  if (!playoffOdds.size) throw new Error('No Kalshi playoff odds loaded');

  for (const lr of learningRates) {
    for (const mode of clampModes) {
      const roundsArr: number[] = [];
      const simsArr: number[] = [];
      let stopCount = 0;

      for (let r = 0; r < runs; r++) {
        const seed = (lr * 1000 + (mode === 'clamped' ? 17 : 97) + r * 1337) >>> 0;
        const res = calibrateOnce({
          teams,
          games,
          oddsMap: gameOdds,
          initialEloMap,
          targetPlayoffOdds: playoffOdds,
          rounds,
          schedule,
          learningRate: lr,
          threshold,
          thresholdMetric,
          clampMode: mode,
          clampAbsElo: clampAbs,
          seed
        });
        roundsArr.push(res.roundsRun);
        simsArr.push(res.simsUsed);
        if (res.stoppedEarly) stopCount++;
      }

      console.log(
        `${mode.padEnd(10)} lr=${String(lr).padStart(4)} ` +
          `stopEarly=${Math.round((stopCount / runs) * 100)}% ` +
          `avgRounds=${mean(roundsArr).toFixed(2)} ` +
          `avgSims=${Math.round(mean(simsArr))} ` +
          `hist=${formatHistogram(roundsArr)}`
      );
    }
  }
}

test('tune calibration convergence (manual)', async () => {
  await main();
});


