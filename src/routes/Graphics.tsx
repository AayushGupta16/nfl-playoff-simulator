import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSeasonData } from '../services/useSeasonData';
import type { LeverageNode } from '../simulation/leverageTree';
import { generateParallelLeverageTree, terminatePool } from '../simulation/parallelLeverageTree';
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
    __GRAPHICS_SEASON__?: { year: number; week: number | null };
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

export function Graphics() {
  const { season, error } = useSeasonData();
  const { seasonYear, teams, games, marketOdds, elos } = season ?? {};
  const [treeTeamId, setTreeTeamId] = useState<string | null>(null);
  const [leverageTree, setLeverageTree] = useState<LeverageNode | null>(null);
  const [treeSimCount, setTreeSimCount] = useState<number>(50000);

  const graphicsTeams: GraphicsTeam[] = useMemo(
    () => (teams ?? []).map(t => ({ id: t.id, name: t.name, logo: t.logo })),
    [teams]
  );

  useEffect(() => () => terminatePool(), []);
  useEffect(() => {
    window.__GRAPHICS_READY__ = !!season;
    window.__GRAPHICS_TEAMS__ = graphicsTeams;
    if (season) window.__GRAPHICS_SEASON__ = { year: season.seasonYear, week: season.currentWeek };
    return () => { delete window.__GRAPHICS_READY__; delete window.__GRAPHICS_TEAMS__; delete window.__GRAPHICS_SEASON__; };
  }, [season, graphicsTeams]);

  // Use parallel tree generation (4 workers by default)
  const runTreeGeneration = useCallback((teamId: string, sims: number): Promise<LeverageNode> => {
    if (!teams || !games || !marketOdds || !elos) throw new Error('Still loading the season.');
    return generateParallelLeverageTree(
      teamId,
      teams,
      games,
      marketOdds,
      elos,
      sims,
      4,
      seasonYear
    );
  }, [games, elos, marketOdds, teams, seasonYear]);

  const generateTree = useCallback(async (teamId: string, simCount: number): Promise<GraphicsResult> => {
    if (error) throw new Error(error);
    if (!teams || !games) throw new Error('Still loading the season.');

    const team = teams.find(t => t.id === teamId);
    if (!team) throw new Error(`Unknown teamId: ${teamId}`);

    const mascot = mascotFromTeamName(team.name);
    const makeResult = (node: LeverageNode | null, included: boolean): GraphicsResult => {
      const week = node && typeof node.week === 'number' ? node.week : null;
      const title = `The ${possessive(mascot)} road to the ${seasonYear} NFL playoffs | Week ${week ?? ''}`.trim();
      return {
        included,
        dirName: dirNameForTeam(team.name),
        title,
        team: { id: team.id, name: team.name, logo: team.logo },
        week,
      };
    };

    if (!games.some(g => !g.isFinished && (g.homeTeamId === teamId || g.awayTeamId === teamId))) {
      return makeResult(null, false);
    }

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
  }, [error, teams, games, seasonYear, runTreeGeneration]);

  useEffect(() => {
    window.__GRAPHICS_GENERATE__ = generateTree;
    return () => {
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
          ready={String(!!season)} teams={teams?.length ?? 0} games={games?.length ?? 0}
        </div>
        {error && <div className="mt-3 text-sm text-red-700">Error: {error}</div>}
      </div>

      {leverageTree && treeTeamId && teams && (
        <LeverageTreeExport
          rootNode={leverageTree}
          team={teams.find(t => t.id === treeTeamId)!}
          onClose={() => {}}
          mode="capture"
          seasonYear={seasonYear}
          simCount={treeSimCount}
        />
      )}
    </div>
  );
}


