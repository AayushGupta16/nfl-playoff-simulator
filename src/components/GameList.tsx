import React, { useMemo, useState } from 'react';
import type { Game, Team } from '../types';
import { TeamSearch } from './TeamSearch';
import { matchesTeamSearch } from '../utils/teamSearch';
import { GameCard } from './GameCard';
import { CalendarDays, ChevronDown, ChevronRight } from 'lucide-react';

interface Props {
    games: Game[];
    teams: Team[]; // Need teams for logos
    odds: Map<string, number>; // Static market odds
    simulatedOdds?: Map<string, number>; // Dynamic odds from simulation
    userPicks: Map<string, string>;
    onPick: (gameId: string, winnerId: string | null) => void;
}

export const GameList: React.FC<Props> = ({ games, teams, odds, simulatedOdds, userPicks, onPick }) => {
    const [query, setQuery] = useState('');
    // Create Team Map for quick lookup
    const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams]);

    // Filter for remaining games only
    const remainingGames = useMemo(() => games.filter(g => !g.isFinished), [games]);

    // Group by week
    const gamesByWeek = useMemo(() => {
        const groups: Record<number, Game[]> = {};
        remainingGames.forEach(g => {
            if (!matchesTeamSearch(query, teamMap.get(g.homeTeamId), teamMap.get(g.awayTeamId))) return;
            if (!groups[g.week]) groups[g.week] = [];
            groups[g.week].push(g);
        });
        return groups;
    }, [remainingGames, query, teamMap]);

    const weeks = Object.keys(gamesByWeek).map(Number).sort((a, b) => a - b);

    // Track collapsed weeks
    const [collapsedWeeks, setCollapsedWeeks] = useState<Set<number>>(new Set());

    const toggleWeek = (week: number) => {
        setCollapsedWeeks(prev => {
            const next = new Set(prev);
            if (next.has(week)) {
                next.delete(week);
            } else {
                next.add(week);
            }
            return next;
        });
    };

    if (remainingGames.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400">
                <CalendarDays className="w-12 h-12 mb-2 opacity-20" />
                <p>No remaining games</p>
            </div>
        );
    }

    return (
        <div className="h-full flex flex-col bg-white rounded-none sm:rounded-xl border border-slate-200 shadow-sm">
            <div className="flex-none p-3 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
                <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                    Schedule
                </h2>
            </div>
            
            <TeamSearch label="Search matchups by team" value={query} onChange={value => {
                setQuery(value);
                if (value.trim()) setCollapsedWeeks(new Set());
            }} />
            <div className="flex-1 overflow-y-auto p-0 custom-scrollbar">
                {weeks.length === 0 && <p role="status" className="p-4 text-sm text-slate-500">No remaining matchups match your search.</p>}
                {weeks.map(week => {
                    const isCollapsed = collapsedWeeks.has(week);
                    return (
                    <div key={week}>
                        <button 
                            onClick={() => toggleWeek(week)}
                            aria-expanded={!isCollapsed}
                            className="w-full sticky top-0 z-10 bg-slate-100 py-2 px-4 border-y border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-widest flex items-center justify-between hover:bg-slate-200/50 transition-colors"
                        >
                            <span>Week {week}</span>
                            {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        
                        {!isCollapsed && (
                            <div className="px-2">
                                {gamesByWeek[week].map(game => {
                                    // Use simulated odds if available (dynamic), otherwise static market odds
                                    const prob = simulatedOdds?.get(game.id) ?? odds.get(game.id) ?? game.homeWinProb ?? 0.5;
                                    return (
                                        <GameCard
                                            key={game.id}
                                            game={game}
                                            homeTeam={teamMap.get(game.homeTeamId)}
                                            awayTeam={teamMap.get(game.awayTeamId)}
                                            prob={prob}
                                            userPick={userPicks.get(game.id)}
                                            onPick={onPick}
                                        />
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    );
                })}
            </div>
        </div>
    );
};
