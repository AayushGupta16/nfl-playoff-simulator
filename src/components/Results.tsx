import React, { useMemo, useState } from 'react';
import type { SimulationResult, Team, Game } from '../types';
import { clsx } from 'clsx';
import { TeamIcon } from './TeamLogo';
import { formatProbability } from '../utils/probability';
import { TeamSearch } from './TeamSearch';
import { matchesTeamSearch } from '../utils/teamSearch';
import { GameCard } from './GameCard';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface Props {
  results: SimulationResult[];
  baseline?: SimulationResult[];
  updating: boolean;
  teams: Team[]; // For logos
  simDuration?: number | null;
  marketPlayoffOdds?: Map<string, number>;
  games: Game[];
  odds: Map<string, number>;
  simulatedOdds?: Map<string, number>;
  userPicks: Map<string, string>;
  onPick: (gameId: string, winnerId: string | null) => void;
  onGenerateTree?: (teamId: string) => void;
  loadingTreeId?: string | null;
}

type SortField = 'name' | 'prob' | 'div' | 'seed1' | 'wc';

// Keep the comparison line the same height when odds change.
function ProbabilityChange({ value, base }: { value: number; base?: number }) {
  const difference = (value - (base ?? value)) * 100;
  if (base === undefined || Math.abs(difference) < 1 - 1e-9) return <span aria-hidden="true" className="block h-3.5" />;
  const label = (difference > 0 ? '+' : '') + difference.toFixed(1);
  return <span className={clsx('block h-3.5 whitespace-nowrap text-[10px] leading-[14px] font-medium tabular-nums', difference > 0 ? 'text-green-700' : 'text-red-700')}
    aria-label={label + ' percentage points versus no picks'} title={formatProbability(base, 1) + ' without picks'}>{label} pp</span>;
}

export const Results: React.FC<Props> = ({
    results,
    baseline,
    updating,
    teams, 
    simDuration, 
    marketPlayoffOdds,
    games,
    odds,
    simulatedOdds,
    userPicks,
    onPick,
    onGenerateTree,
    loadingTreeId
}) => {
  const [query, setQuery] = useState('');
  const weighted = teams.some(t => t.playoffLogWeight) || games.some(g => g.marketLogWeight);
  const marketGaps = (baseline ?? results).flatMap(team => {
    const quote = marketPlayoffOdds?.get(team.teamName) ?? marketPlayoffOdds?.get(team.teamId);
    return quote === undefined ? [] : [Math.abs(team.playoffProb - quote)];
  });
  const baseByTeam = useMemo(() => new Map(baseline?.map(team => [team.teamId, team])), [baseline]);
  const [sortField, setSortField] = useState<SortField>('prob');
  const [sortDesc, setSortDesc] = useState(true);
  const [conferenceFilter, setConferenceFilter] = useState<'ALL' | 'AFC' | 'NFC'>('ALL');
  const [expanded, setExpanded] = useState<{ teamId: string; order: Map<string, number> } | null>(null);
  const expandedTeamId = expanded?.teamId;
  const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams]);
  const filteredResults = useMemo(() => results.filter(result => {
    const team = teamMap.get(result.teamId);
    return (conferenceFilter === 'ALL' || team?.conference === conferenceFilter) && matchesTeamSearch(query, team);
  }), [results, conferenceFilter, query, teamMap]);

  const sortedResults = useMemo(() => {
    if (expanded) {
      // While a schedule is open, update its numbers in place. Re-rank on close.
      return [...filteredResults].sort((a, b) => expanded.order.get(a.teamId)! - expanded.order.get(b.teamId)!);
    }
    return [...filteredResults].sort((a, b) => {
      let valA: number | string = '';
      let valB: number | string = '';

      switch (sortField) {
        case 'name':
          valA = a.teamName;
          valB = b.teamName;
          break;
        case 'prob':
          valA = a.playoffProb;
          valB = b.playoffProb;
          break;
        case 'div':
          valA = a.divisionProb;
          valB = b.divisionProb;
          break;
        case 'seed1':
          valA = a.firstSeedProb;
          valB = b.firstSeedProb;
          break;
        case 'wc':
          valA = a.wildcardProb;
          valB = b.wildcardProb;
          break;
      }

      if (valA < valB) return sortDesc ? 1 : -1;
      if (valA > valB) return sortDesc ? -1 : 1;
      return 0;
    });
  }, [filteredResults, sortField, sortDesc, expanded]);

  const handleSort = (field: SortField) => {
    setExpanded(null);
    if (sortField === field) {
      setSortDesc(!sortDesc);
    } else {
      setSortField(field);
      setSortDesc(true); // Default desc
    }
  };

  const toggleTeamExpansion = (teamId: string) => {
    setExpanded(expandedTeamId === teamId ? null : {
      teamId,
      order: new Map(sortedResults.map((result, index) => [result.teamId, index])),
    });
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col h-full">
      <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-y-2 sm:gap-y-0">
        <div className="flex items-center justify-between w-full sm:w-auto sm:justify-start">
            <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wider">
            Playoff Chances
            </h2>
            <div className="flex bg-slate-200 rounded-md p-0.5 sm:ml-4">
                {(['ALL', 'AFC', 'NFC'] as const).map((conf) => (
                    <button
                        key={conf}
                        onClick={() => { setExpanded(null); setConferenceFilter(conf); }}
                        aria-pressed={conferenceFilter === conf}
                        className={clsx(
                            "px-3 py-0.5 text-[10px] font-bold rounded-sm transition-all",
                            conferenceFilter === conf
                                ? "bg-white text-slate-900 shadow-sm"
                                : "text-slate-500 hover:text-slate-700"
                        )}
                    >
                        {conf}
                    </button>
                ))}
            </div>
        </div>
        <span role="status" className="text-[10px] font-mono text-slate-500 self-end sm:self-auto">
          {updating ? (userPicks.size ? 'Updating picks…' : 'Simulating season…') : results.length > 0 && <>
            {results[0].totalSimulations.toLocaleString()} SIMS
            {simDuration != null && <span className="ml-2">IN {(simDuration / 1000).toFixed(2)}s</span>}
          </>}
        </span>
      </div>
      <TeamSearch label="Search teams in results" value={query} onChange={value => { setExpanded(null); setQuery(value); }} />
      {games.some(game => !game.isFinished) && (
        <p className="px-4 py-2 text-xs text-slate-500">
          {marketGaps.length > 0 && <>Before picks, {marketGaps.filter(gap => gap <= 0.02 + 1e-10).length} of {marketGaps.length} priced teams are within 2 percentage points of the market. </>}
          Changes of 1 point or more are shown against the forecast with no picks. A team at 0% in this sample can still have a playoff path.
        </p>
      )}
      <div className="overflow-auto flex-1 custom-scrollbar">
        <table aria-busy={updating} className="w-full table-fixed text-sm text-left border-collapse">
          <thead className="text-[10px] text-slate-400 uppercase bg-white border-b border-slate-100 sticky top-0 z-10 font-bold tracking-wider">
            <tr>
              <th className="px-4 py-2 cursor-pointer hover:bg-slate-50 w-[66%] sm:w-[32%]" scope="col" aria-sort={!expanded && sortField === 'name' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                <button className="w-full text-inherit [text-align:inherit] uppercase cursor-pointer" onClick={() => handleSort('name')}>Team</button>
              </th>
              <th className="px-2 py-2 text-right cursor-pointer hover:bg-slate-50 hidden sm:table-cell sm:w-[12%]" scope="col" aria-sort={!expanded && sortField === 'div' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                <button className="w-full text-inherit [text-align:inherit] uppercase cursor-pointer" onClick={() => handleSort('div')}>Win Div</button>
              </th>
              <th className="px-2 py-2 text-right cursor-pointer hover:bg-slate-50 hidden sm:table-cell sm:w-[12%]" scope="col" aria-sort={!expanded && sortField === 'wc' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                <button className="w-full text-inherit [text-align:inherit] uppercase cursor-pointer" onClick={() => handleSort('wc')}>Wildcard</button>
              </th>
              <th className="px-2 py-2 text-right cursor-pointer hover:bg-slate-50 hidden sm:table-cell sm:w-[12%]" scope="col" aria-sort={!expanded && sortField === 'seed1' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                <button className="w-full text-inherit [text-align:inherit] uppercase cursor-pointer" onClick={() => handleSort('seed1')}>1st Seed</button>
              </th>
              {marketPlayoffOdds && marketPlayoffOdds.size > 0 && (
                <th title="Kalshi’s playoff price before your hypothetical picks" className="px-2 py-2 text-right cursor-default hidden sm:table-cell sm:w-[12%] border-l border-slate-100 bg-slate-50/30">
                    Market
                </th>
              )}
              <th className="px-4 py-2 text-right cursor-pointer hover:bg-slate-50 w-[34%] sm:w-[20%] bg-slate-50/50 border-l border-slate-100" scope="col" aria-sort={!expanded && sortField === 'prob' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                <button className="w-full text-inherit [text-align:inherit] uppercase cursor-pointer" onClick={() => handleSort('prob')}>Make Playoffs</button>
              </th>
          </tr>
        </thead>
          <tbody className="divide-y divide-slate-100">
            {results.length > 0 && sortedResults.length === 0 && <tr><td colSpan={marketPlayoffOdds?.size ? 6 : 5}
                className="px-4 py-3 text-sm text-slate-500">No teams match these filters.</td></tr>}
            {sortedResults.map((res) => {
              const team = teamMap.get(res.teamId);
              const base = baseByTeam.get(res.teamId);
              const probVal = res.playoffProb * 100;
              const hasMarket = !!marketPlayoffOdds && marketPlayoffOdds.size > 0;
              
              // Helper for column cells
              const renderProbCell = (prob: number, reference?: number) => {
                  const val = prob * 100;
                  
                  return (
                    <div className="flex flex-col items-end">
                        <span className={clsx(
                             "font-medium tabular-nums",
                             val >= 50 ? "text-slate-900" : "text-slate-400",
                             val > 99 && "text-green-600"
                         )}>
                             {formatProbability(prob)}
                        </span>
                        <ProbabilityChange value={prob} base={reference} />
                    </div>
                  );
              };

              return (
                <React.Fragment key={res.teamId}>
                <tr 
                    className={clsx("hover:bg-slate-50 group cursor-pointer transition-colors", expandedTeamId === res.teamId && "bg-slate-50")}
                    onClick={() => toggleTeamExpansion(res.teamId)}
                >
                  <td className="px-2 py-1 sm:py-2.5 sm:px-4">
                     <div className="flex items-center gap-1.5 sm:gap-3">
                        <button aria-label={`Details for ${res.teamName}`} aria-expanded={expandedTeamId === res.teamId} className="text-slate-400 cursor-pointer">
                             {expandedTeamId === res.teamId ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                        <TeamIcon url={team?.logo} name={res.teamName} size="sm" />
                        <div className="min-w-0">
                            <span className="font-bold text-slate-800 block leading-none truncate">{res.teamName}</span>
                            <span className="text-[10px] text-slate-400 font-mono">
                                {team?.wins}-{team?.losses}{team?.ties ? `-${team.ties}` : ''}
                            </span>
                            {/* Mobile: Compact stats grid */}
                            <div className="sm:hidden flex items-center gap-1.5 min-[390px]:gap-3 mt-2 border-t border-slate-50 pt-1.5">
                                <div className="flex flex-col">
                                    <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold mb-0.5">Div</span>
                                    <span className={clsx("text-xs leading-none tabular-nums", res.divisionProb > 0.99 ? "text-green-600 font-bold" : res.divisionProb >= 0.5 ? "text-slate-900 font-semibold" : "text-slate-500 font-medium")}>
                                        {formatProbability(res.divisionProb)}
                                    </span>
                                    <ProbabilityChange value={res.divisionProb} base={base?.divisionProb} />
                                </div>
                                <div className="w-px h-6 bg-slate-100" />
                                <div className="flex flex-col">
                                    <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold mb-0.5">WC</span>
                                    <span className={clsx("text-xs leading-none tabular-nums", res.wildcardProb > 0.99 ? "text-green-600 font-bold" : res.wildcardProb >= 0.5 ? "text-slate-900 font-semibold" : "text-slate-500 font-medium")}>
                                        {formatProbability(res.wildcardProb)}
                                    </span>
                                    <ProbabilityChange value={res.wildcardProb} base={base?.wildcardProb} />
                                </div>
                                <div className="w-px h-6 bg-slate-100" />
                                <div className="flex flex-col">
                                    <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold mb-0.5">1st</span>
                                    <span className={clsx("text-xs leading-none tabular-nums", res.firstSeedProb > 0.99 ? "text-green-600 font-bold" : res.firstSeedProb >= 0.5 ? "text-slate-900 font-semibold" : "text-slate-500 font-medium")}>
                                        {formatProbability(res.firstSeedProb)}
                                    </span>
                                    <ProbabilityChange value={res.firstSeedProb} base={base?.firstSeedProb} />
                                </div>
                            </div>
                        </div>
                     </div>
                  </td>
                  
                  <td className="px-2 py-1 text-right hidden sm:table-cell">
                      {renderProbCell(res.divisionProb, base?.divisionProb)}
                  </td>
                  <td className="px-2 py-1 text-right hidden sm:table-cell">
                      {renderProbCell(res.wildcardProb, base?.wildcardProb)}
                  </td>
                  <td className="px-2 py-1 text-right hidden sm:table-cell">
                      {renderProbCell(res.firstSeedProb, base?.firstSeedProb)}
                  </td>
                  
                  {hasMarket && (
                    <td className="px-2 py-1 text-right hidden sm:table-cell border-l border-slate-100 bg-slate-50/10">
                        {(() => {
                        const marketProb =
                            marketPlayoffOdds.get(res.teamName) ??
                            marketPlayoffOdds.get(res.teamId);
                        if (marketProb === undefined) {
                            return <span className="text-slate-300">-</span>;
                        }
                        return renderProbCell(marketProb);
                        })()}
                    </td>
                  )}

                  <td className="px-2 sm:px-4 py-1 text-right relative border-l border-slate-100 bg-slate-50/30">
                      <div className="flex flex-col items-end text-right">
                        <span className={clsx(
                            "font-bold tabular-nums leading-none text-sm sm:text-base",
                            probVal >= 50 ? "text-slate-900" : "text-slate-400",
                            probVal > 99 && "text-green-600"
                        )}>
                            {formatProbability(res.playoffProb)}
                        </span>
                        <ProbabilityChange value={res.playoffProb} base={base?.playoffProb} />
                        {!weighted && <span className="text-[10px] text-slate-500 font-medium mt-0.5 tabular-nums">
                            {res.madePlayoffs.toLocaleString()}/{res.totalSimulations.toLocaleString()}
                        </span>}
                     </div>
                  </td>
            </tr>
            {expandedTeamId === res.teamId && (
                <tr className="bg-slate-50/50">
                    <td colSpan={hasMarket ? 6 : 5} className="px-0 sm:px-4 py-2 border-b border-slate-100">
                        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm mx-2 sm:mx-0 my-1">
                            <div className="bg-slate-50 px-3 py-2 min-h-9 border-b border-slate-100 flex items-center justify-between">
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Remaining Schedule</span>
                                {onGenerateTree && games.some(g => !g.isFinished && !userPicks.has(g.id) && (g.homeTeamId === res.teamId || g.awayTeamId === res.teamId)) && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onGenerateTree(res.teamId);
                                        }}
                                        disabled={!!loadingTreeId}
                                        className="relative overflow-hidden px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-blue-600 bg-blue-50 hover:bg-blue-100 rounded transition-colors disabled:cursor-wait"
                                    >
                                        <span className="relative z-10">
                                            {loadingTreeId === res.teamId ? 'Generating...' : 'Win/Loss Tree'}
                                        </span>
                                    </button>
                                )}
                            </div>
                            <div className="divide-y divide-slate-100">
                                {(() => {
                                    const teamGames = games
                                        .filter(g => !g.isFinished && (g.homeTeamId === res.teamId || g.awayTeamId === res.teamId))
                                        .sort((a, b) => a.week - b.week);
                                    
                                    if (teamGames.length === 0) {
                                        return <div className="p-4 text-center text-slate-400 text-sm">No remaining games</div>;
                                    }

                                    return teamGames.map(game => {
                                         const prob = simulatedOdds?.get(game.id) ?? odds.get(game.id) ?? game.homeWinProb ?? 0.5;
                                         return (
                                            <div key={game.id} className="relative">
                                                <div className="absolute left-0 top-0 bottom-0 w-5 sm:w-6 bg-slate-50 border-r border-slate-100 flex items-center justify-center">
                                                    <span className="text-[10px] font-bold text-slate-400 -rotate-90 whitespace-nowrap">
                                                        W{game.week}
                                                    </span>
                                                </div>
                                                <div className="pl-5 sm:pl-6">
                                                    <GameCard
                                                        game={game}
                                                        homeTeam={teamMap.get(game.homeTeamId)}
                                                        awayTeam={teamMap.get(game.awayTeamId)}
                                                        prob={prob}
                                                        userPick={userPicks.get(game.id)}
                                                        onPick={onPick}
                                                        contextTeamId={res.teamId}
                                                    />
                                                </div>
                                            </div>
                                         );
                                    });
                                })()}
                            </div>
                        </div>
                    </td>
                </tr>
            )}
            </React.Fragment>
              );
            })}
        </tbody>
      </table>
      </div>
    </div>
  );
};
