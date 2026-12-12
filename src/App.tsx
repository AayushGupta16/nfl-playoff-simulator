import { useEffect, useState, useMemo, useRef } from 'react';
import { FORECAST_COUNT } from './simulation/marketForecast';
import { useSeasonData } from './services/useSeasonData';
import type { WorkerRequest, WorkerReply } from './simulation/worker';
import { gameOddsForDisplay } from './services/eloService';
import { LeverageTreeExport } from './components/LeverageTreeExport';
import type { LeverageNode } from './simulation/leverageTree';
import { Results } from './components/Results';
import { GameList } from './components/GameList';
import { Layout } from './components/Layout';
import { Methodology } from './components/Methodology';
import { LoadingThrobber } from './components/LoadingThrobber';
import { Graphics } from './routes/Graphics';
import { AlertCircle, RotateCcw, Undo2 } from 'lucide-react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';

import { clsx } from 'clsx';

const NO_PICKS = new Map<string, string>();
type Forecast = Extract<WorkerReply, { type: 'SUCCESS' }> & { duration: number; picks: Map<string, string> };

// Each job owns its worker so a superseded scenario can be cancelled.
function startJob(request: WorkerRequest, done: (reply: WorkerReply) => void) {
  const worker = new Worker(new URL('./simulation/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<WorkerReply>) => { worker.terminate(); done(event.data); };
  worker.onerror = event => { worker.terminate(); done({ type: 'ERROR', error: event.message || 'Simulation worker failed.' }); };
  worker.postMessage(request);
  return worker;
}

function Simulator() {
  const [activeTab, setActiveTab] = useState<'picks' | 'results'>('results');
  const { season, error: loadError } = useSeasonData();
  const [jobError, setJobError] = useState('');
  const [retryAttempt, setRetryAttempt] = useState(0);
  const odds = useMemo(() => season ? gameOddsForDisplay(season.games, season.elos, season.marketOdds) : new Map<string, number>(), [season]);
  const [baseline, setBaseline] = useState<Forecast>();
  const [scenario, setScenario] = useState<Forecast>();
  const [userPicks, setUserPicks] = useState(NO_PICKS);
  const [clearedPicks, setClearedPicks] = useState<typeof userPicks | null>(null);
  // Always finish the unpicked forecast once. It is the reference for every later edit.
  const picksToRun = !baseline || userPicks.size === 0 ? NO_PICKS : userPicks;
  const current = userPicks.size ? (scenario?.picks === userPicks ? scenario : undefined) : baseline;
  // Keep the last completed forecast visible during edits. Reset returns to the
  // cached baseline immediately, even when a worker is still running.
  const displayed = userPicks.size ? (scenario ?? baseline) : baseline;
  const displayedOdds = useMemo(() => {
    if (!displayed || displayed.picks === userPicks) return displayed?.simulatedOdds;
    const next = new Map(displayed.simulatedOdds);
    for (const id of displayed.picks.keys()) {
      if (!userPicks.has(id)) {
        const original = baseline?.simulatedOdds.get(id);
        if (original === undefined) next.delete(id);
        else next.set(id, original);
      }
    }
    return next;
  }, [displayed, userPicks, baseline]);
  const [treeTeamId, setTreeTeamId] = useState<string | null>(null);
  const [tree, setTree] = useState<{ node: LeverageNode; teamId: string; count: number } | null>(null);
  const treeJob = useRef<Worker | null>(null);

  useEffect(() => {
    if (!season || (picksToRun === NO_PICKS && baseline) || picksToRun === scenario?.picks) return;
    let worker: Worker | undefined;
    const timer = setTimeout(() => {
      const started = performance.now();
      worker = startJob({ action: 'SIMULATE', teams: season.teams, games: season.games, ratings: season.elos,
        odds: season.marketOdds, count: FORECAST_COUNT, picks: picksToRun, seed: season.seasonYear }, reply => {
        if (reply.type === 'ERROR') { setJobError(reply.error); return; }
        if (reply.type === 'SUCCESS') {
          const forecast = { ...reply, duration: performance.now() - started, picks: picksToRun };
          if (picksToRun === NO_PICKS) setBaseline(forecast);
          else setScenario(forecast);
        }
      });
    }, picksToRun === NO_PICKS ? 0 : 100);
    return () => { clearTimeout(timer); worker?.terminate(); };
  }, [season, picksToRun, baseline, scenario, retryAttempt]);

  useEffect(() => () => { treeJob.current?.terminate(); }, []);
  function clearTree() {
    treeJob.current?.terminate();
    treeJob.current = null;
    setTreeTeamId(null);
    setTree(null);
  }
  function handlePick(gameId: string, winnerId: string | null) {
    clearTree();
    setJobError('');
    setClearedPicks(null);
    if (!userPicks.size) setScenario(undefined);
    setUserPicks(prev => {
      const next = new Map(prev);
      if (winnerId) next.set(gameId, winnerId);
      else next.delete(gameId);
      return next;
    });
  }
  function resetOrUndoPicks() {
    clearTree();
    setJobError('');
    if (userPicks.size) {
      setClearedPicks(userPicks);
      setUserPicks(NO_PICKS);
    } else if (clearedPicks) {
      setUserPicks(clearedPicks);
      setClearedPicks(null);
    }
  }
  function handleGenerateTree(teamId: string) {
    if (!season || treeJob.current) return;
    setTreeTeamId(teamId);
    const count = FORECAST_COUNT;
    treeJob.current = startJob({ action: 'GENERATE_TREE', teamId, count, teams: season.teams, games: season.games,
      odds: season.marketOdds, ratings: season.elos, picks: userPicks, seed: season.seasonYear }, reply => {
      treeJob.current = null;
      setTreeTeamId(null);
      if (reply.type === 'TREE_COMPLETE') setTree({ node: reply.rootNode, teamId, count });
      if (reply.type === 'ERROR') setJobError(reply.error);
    });
  }

  const { seasonYear, currentWeek, teams = [], games = [], playoffOdds: marketPlayoffOdds } = season ?? {};
  const phase = currentWeek ? `Week ${currentWeek}` : 'Regular season complete';
  const canUndo = !userPicks.size && !!clearedPicks;
  const resetControl = currentWeek != null && (
    <button type="button" onClick={resetOrUndoPicks}
        disabled={!userPicks.size && !canUndo}
        className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 px-2 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:text-slate-400 disabled:hover:bg-transparent">
        {canUndo ? <Undo2 size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
        {canUndo ? 'Undo reset' : 'Reset picks'}{userPicks.size > 0 && <span className="tabular-nums">({userPicks.size})</span>}
      </button>
  );
  return (
    <Layout subtitle={seasonYear ? `${seasonYear} NFL season · ${phase}` : undefined}
      action={resetControl && <div className="hidden lg:block">{resetControl}</div>}>
      {tree && (
        <LeverageTreeExport
            rootNode={tree.node}
            team={teams.find(t => t.id === tree.teamId)!}
            onClose={clearTree}
            seasonYear={seasonYear}
            simCount={tree.count}
        />
      )}
      {(loadError || jobError) && (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-lg shadow-sm mb-6 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div>
            <p className="font-bold">{loadError ? 'Simulator unavailable' : 'Calculation interrupted'}</p>
            <p className="text-sm">{loadError || jobError}</p>
            {loadError && <button className="mt-2 text-sm font-semibold underline" onClick={() => window.location.reload()}>Retry loading</button>}
            {!loadError && !current && <button className="mt-2 text-sm font-semibold underline" onClick={() => {
              setJobError('');
              setRetryAttempt(attempt => attempt + 1);
            }}>Retry forecast</button>}
          </div>
          </div>
        )}

        {!season && !loadError ? (
        <LoadingThrobber />
        ) : season && (
          <>
            {/* Mobile Tabs */}
            <div className="flex lg:hidden border-b border-slate-200 mb-4 bg-white -mx-4 px-4 sticky top-16 z-20 shadow-sm">
              <button
                aria-pressed={activeTab === 'results'}
                onClick={() => setActiveTab('results')}
                className={clsx(
                  "flex-1 py-3 text-sm font-bold uppercase tracking-wider border-b-2 transition-colors",
                  activeTab === 'results'
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                )}
              >
                Results
              </button>
              <button
                aria-pressed={activeTab === 'picks'}
                onClick={() => setActiveTab('picks')}
                className={clsx(
                  "flex-1 py-3 text-sm font-bold uppercase tracking-wider border-b-2 transition-colors",
                  activeTab === 'picks'
                    ? "border-blue-600 text-blue-600"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                )}
              >
                Make Picks
              </button>
              {resetControl && <div className="self-center ml-2">{resetControl}</div>}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start lg:h-[calc(100vh-8rem)]">

            {/* Left Column: Schedule (Scrollable) */}
            <div className={clsx(
                "lg:col-span-5 bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col",
                activeTab === 'results' ? "hidden lg:flex h-full" : "flex h-auto lg:h-full"
            )}>
                 <GameList
                    games={games}
                    teams={teams}
                    odds={odds}
                    simulatedOdds={displayedOdds}
                    userPicks={userPicks}
                    onPick={handlePick}
                 />
            </div>

            {/* Right Column: Results */}
            <div className={clsx(
                "lg:col-span-7 lg:overflow-y-auto lg:pr-1 custom-scrollbar flex flex-col gap-6",
                activeTab === 'picks' ? "hidden lg:flex h-full" : "flex h-auto lg:h-full overflow-visible"
            )}>
              <div className="flex-1 min-h-0">
                 <Results
                    results={displayed?.results ?? []}
                    baseline={displayed && displayed !== baseline ? baseline?.results : undefined}
                    updating={!current && !jobError}
                    teams={teams}
                    simDuration={displayed?.duration}
                    marketPlayoffOdds={marketPlayoffOdds}
                    games={games}
                    odds={odds}
                    simulatedOdds={displayedOdds}
                    userPicks={userPicks}
                    onPick={handlePick}
                    onGenerateTree={handleGenerateTree}
                    loadingTreeId={treeTeamId}
                 />
                </div>
            </div>
          </div>
          </>
        )}
    </Layout>
  );
}

// App Router Wrapper
function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Simulator />} />
        <Route path="/methodology" element={
            <Layout>
                <Methodology />
            </Layout>
        } />
        {/* Hidden route used by scripts to render leverage trees for screenshots */}
        <Route path="/graphics" element={<Graphics />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
