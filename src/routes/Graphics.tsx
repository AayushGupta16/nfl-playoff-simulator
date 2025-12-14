import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchSchedule, fetchStandings } from '../services/nflService';
import { fetchKalshiOdds, fetchKalshiPlayoffOdds } from '../services/kalshiService';
import { applyEloOdds, createBaselineEloMap } from '../services/eloService';
import type { Game, Team } from '../types';
import type { LeverageNode } from '../simulation/leverageTree';
import { LeverageTreeExport } from '../components/LeverageTreeExport';

type GraphicsTeam = { id: string; name: string; logo?: string };

type GraphicsResult = {
  included: boolean;
  dirName: string;
  title: string;
  team: GraphicsTeam;
  week: number | null;
};

declare global {
  interface Window {
    __GRAPHICS_READY__?: boolean;
    __GRAPHICS_TEAMS__?: GraphicsTeam[];
    __GRAPHICS_GENERATE__?: (teamId: string, simCount: number) => Promise<GraphicsResult>;
  }
}

const dirNameForTeam = (name: string) => name.trim().replace(/\s+/g, '_');

const mascotFromTeamName = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : name.trim();
};

const possessive = (word: string) => (word.toLowerCase().endsWith('s') ? `${word}'` : `${word}'s`);

const hasInterestingNode = (node: LeverageNode | undefined, minThreshold = 0.1, maxThreshold = 0.9): boolean => {
  if (!node) return false;
  const p = node.playoffProb;
  if (p >= minThreshold && p <= maxThreshold) return true;
  return hasInterestingNode(node.winBranch, minThreshold, maxThreshold) || hasInterestingNode(node.lossBranch, minThreshold, maxThreshold);
};

// Wider threshold for quick pre-check (5-95% catches edge cases that might land in 10-90% with more sims)
const QUICK_CHECK_SIMS = 2000;
const QUICK_CHECK_MIN = 0.05;
const QUICK_CHECK_MAX = 0.95;

export function Graphics() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [marketOdds, setMarketOdds] = useState<Map<string, number>>(new Map());
  const [marketPlayoffOdds, setMarketPlayoffOdds] = useState<Map<string, number>>(new Map());
  const [kalshiElos, setKalshiElos] = useState<Map<string, number>>(new Map());

  const [loadingData, setLoadingData] = useState(true);
  const [calibrationDone, setCalibrationDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const didLoadDataRef = useRef(false);
  const calibrationStartedRef = useRef(false);

  const [treeTeamId, setTreeTeamId] = useState<string | null>(null);
  const [leverageTree, setLeverageTree] = useState<LeverageNode | null>(null);
  const [treeSimCount, setTreeSimCount] = useState<number>(50000);
  const pendingResolveRef = useRef<((node: LeverageNode) => void) | null>(null);
  const pendingRejectRef = useRef<((err: unknown) => void) | null>(null);

  const graphicsTeams: GraphicsTeam[] = useMemo(
    () => teams.map(t => ({ id: t.id, name: t.name, logo: t.logo })),
    [teams]
  );

  useEffect(() => {
    workerRef.current = new Worker(new URL('../simulation/worker.ts', import.meta.url), {
      type: 'module'
    });

    workerRef.current.onmessage = (e) => {
      const { type, error: workerError } = e.data;

      if (type === 'TREE_COMPLETE') {
        const node: LeverageNode = e.data.rootNode;
        setLeverageTree(node);
        pendingResolveRef.current?.(node);
        pendingResolveRef.current = null;
        pendingRejectRef.current = null;
      } else if (type === 'CALIBRATION_COMPLETE') {
        const calibratedElos = e.data.calibratedElos as [string, number][] | undefined;
        if (calibratedElos) setKalshiElos(new Map(calibratedElos));
        setCalibrationDone(true);
        calibrationStartedRef.current = false;
      } else if (type === 'ERROR') {
        pendingRejectRef.current?.(workerError);
        pendingResolveRef.current = null;
        pendingRejectRef.current = null;
        setError(String(workerError ?? 'Worker error'));
        calibrationStartedRef.current = false;
      }
    };

    return () => workerRef.current?.terminate();
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [fetchedTeams, { games: fetchedGames }, playoffOdds, kalshiOdds] = await Promise.all([
        fetchStandings(),
        fetchSchedule(),
        fetchKalshiPlayoffOdds(),
        fetchSchedule().then(({ games }) => fetchKalshiOdds(games))
      ]);

      if (fetchedTeams.length === 0) {
        setError('Failed to load team data.');
        return;
      }

      const eloMap = createBaselineEloMap(fetchedTeams);
      setTeams(fetchedTeams);
      setGames(fetchedGames);
      setKalshiElos(eloMap);
      setMarketOdds(kalshiOdds);
      setMarketPlayoffOdds(playoffOdds);

      // (Not used directly here, but ensures same fetch paths as the simulator.)
      applyEloOdds(fetchedGames, fetchedTeams, kalshiOdds);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (didLoadDataRef.current) return;
    didLoadDataRef.current = true;
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (loadingData) return;
    if (calibrationDone) return;
    if (!workerRef.current) return;
    if (teams.length === 0 || games.length === 0) return;
    if (calibrationStartedRef.current) return;

    if (marketPlayoffOdds.size === 0) {
      setCalibrationDone(true);
      return;
    }

    calibrationStartedRef.current = true;
    workerRef.current.postMessage({
      action: 'CALIBRATE',
      teams,
      games,
      count: 1000,
      odds: Array.from(marketOdds.entries()),
      userPicks: [],
      kalshiElos: Array.from(kalshiElos.entries()),
      targetPlayoffOdds: Array.from(marketPlayoffOdds.entries()),
    });
  }, [loadingData, calibrationDone, teams, games, marketOdds, kalshiElos, marketPlayoffOdds]);

  useEffect(() => {
    window.__GRAPHICS_READY__ = !loadingData && !error && calibrationDone;
    window.__GRAPHICS_TEAMS__ = graphicsTeams;
  }, [loadingData, error, calibrationDone, graphicsTeams]);

  const runTreeGeneration = useCallback((teamId: string, sims: number): Promise<LeverageNode> => {
    return new Promise<LeverageNode>((resolve, reject) => {
      pendingResolveRef.current = resolve;
      pendingRejectRef.current = reject;
      workerRef.current!.postMessage({
        action: 'GENERATE_TREE',
        teamId,
        teams,
        games,
        count: sims,
        odds: Array.from(marketOdds.entries()),
        userPicks: [],
        kalshiElos: Array.from(kalshiElos.entries()),
      });
    });
  }, [games, kalshiElos, marketOdds, teams]);

  const generateTree = useCallback(async (teamId: string, simCount: number): Promise<GraphicsResult> => {
    if (!workerRef.current) throw new Error('Worker not initialized');
    if (loadingData) throw new Error('Still loading data');
    if (error) throw new Error(error);
    if (!calibrationDone) throw new Error('Calibration not done yet');

    const team = teams.find(t => t.id === teamId);
    if (!team) throw new Error(`Unknown teamId: ${teamId}`);

    const mascot = mascotFromTeamName(team.name);
    const makeResult = (node: LeverageNode | null, included: boolean): GraphicsResult => {
      const week = node && typeof node.week === 'number' ? node.week : null;
      const title = `The ${possessive(mascot)} road to the playoffs: win/loss tree | Week ${week ?? ''}`.trim();
      return {
        included,
        dirName: dirNameForTeam(team.name),
        title,
        team: { id: team.id, name: team.name, logo: team.logo },
        week,
      };
    };

    // Phase 1: Quick check with fewer sims and wider threshold
    // Skip the full run if no node is even close to interesting
    if (simCount > QUICK_CHECK_SIMS) {
      const quickNode = await runTreeGeneration(teamId, QUICK_CHECK_SIMS);
      const quickHasWinLoss = !!quickNode.winBranch && !!quickNode.lossBranch;
      const quickInteresting = hasInterestingNode(quickNode, QUICK_CHECK_MIN, QUICK_CHECK_MAX);
      
      if (!quickHasWinLoss || !quickInteresting) {
        // Not interesting even with wider threshold → skip full run
        return makeResult(quickNode, false);
      }
    }

    // Phase 2: Full simulation
    setTreeTeamId(teamId);
    setLeverageTree(null);
    setTreeSimCount(simCount);

    const node = await runTreeGeneration(teamId, simCount);

    const included =
      !!node.winBranch &&
      !!node.lossBranch &&
      hasInterestingNode(node);

    // Update state so UI renders the cards for screenshotting
    if (included) {
      setLeverageTree(node);
    }

    return makeResult(node, included);
  }, [calibrationDone, error, loadingData, teams, runTreeGeneration]);

  useEffect(() => {
    window.__GRAPHICS_GENERATE__ = generateTree;
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete window.__GRAPHICS_GENERATE__;
    };
  }, [generateTree]);

  // Minimal UI: just render the currently generated tree in capture mode.
  // The Playwright script will screenshot the win/loss cards by data-testid.
  return (
    <div className="min-h-screen bg-slate-100 p-8">
      <div className="max-w-3xl mx-auto mb-6">
        <h1 className="text-xl font-bold text-slate-900">Graphics Generator</h1>
        <p className="text-sm text-slate-600">
          This page is intended for automated screenshotting. It exposes <code>window.__GRAPHICS_GENERATE__</code>.
        </p>
        <div className="mt-2 text-xs text-slate-500 font-mono">
          ready={String(!loadingData && !error && calibrationDone)} teams={teams.length} games={games.length}
        </div>
        {error && <div className="mt-3 text-sm text-red-700">Error: {error}</div>}
      </div>

      {leverageTree && treeTeamId && (
        <LeverageTreeExport
          rootNode={leverageTree}
          team={teams.find(t => t.id === treeTeamId)!}
          onClose={() => {}}
          mode="capture"
          simCount={treeSimCount}
        />
      )}
    </div>
  );
}


