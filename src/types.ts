export interface Team {
  id: string;
  name: string;
  abbreviation: string;
  wins: number;
  losses: number;
  ties: number;
  
  // Tie-breaker stats
  divisionWins: number;
  divisionLosses: number;
  divisionTies: number;
  
  conferenceWins: number;
  conferenceLosses: number;
  conferenceTies: number;

  conference: string;
  division: string;
  logo?: string;
  
  /** Touchdowns scored minus touchdowns allowed in completed regular-season games. */
  netTouchdowns?: number;
  /** Log weight of a simulated season in which this team qualifies. */
  playoffLogWeight?: number;
}

export interface Game {
  id: string;
  week: number;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeWinProb: number; // 0 to 1
  isFinished: boolean;
  neutralSite?: boolean;
  kickoffTimeKnown?: boolean;
  /** Pregame travel and rest adjustment in home-team Elo points. */
  homeScheduleElo?: number;
  /** Offsets the effect of playoff-market fitting on this game's direct quote. */
  marketLogWeight?: number;
  winnerId?: string;
  date: string; // ISO Date string
  
  // Score data (for 538-style Elo with margin of victory)
  homeScore?: number;
  awayScore?: number;
}

export interface SimulationResult {
  teamId: string;
  teamName: string;
  madePlayoffs: number;
  wonDivision: number;
  madeWildcard: number;
  wonFirstSeed: number;
  totalSimulations: number;
  playoffProb: number;
  divisionProb: number;
  wildcardProb: number;
  firstSeedProb: number;
}
