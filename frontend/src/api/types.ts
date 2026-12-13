export interface PageView<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  displayName: string;
  totalPoints: number;
  wonRounds: RoundWin[];
}

export interface RoundWin {
  competitionId: string;
  seasonId: string;
  phaseId: string;
  phaseName: string;
  phasePosition: number;
  roundId: string;
  roundNumber: number;
  phaseRequired: boolean;
}

export interface CompetitionView {
  id: string;
  countryId: string;
  code: string;
  name: string;
}

export interface SeasonView {
  id: string;
  competitionId: string;
  name: string;
  startDate: string;
  endDate: string;
}

export interface ScheduleSelection {
  competitionId: string;
  seasonId: string | null;
  roundId: string | null;
  serverTime: string;
}

export interface PhaseView {
  id: string;
  seasonId: string;
  code: string;
  name: string;
  format: "LEAGUE" | "KNOCKOUT";
  position: number;
  winPoints: number;
  drawPoints: number;
  lossPoints: number;
}

export interface RoundView {
  id: string;
  seasonId: string;
  phaseId: string;
  number: number;
  name: string;
}

export interface TeamView {
  id: string;
  countryId: string;
  name: string;
  shortName: string;
  logoUrl?: string | null;
  logoCredit?: string | null;
}

export const matchStatuses = [
  "SCHEDULED",
  "LIVE",
  "FINISHED",
  "POSTPONED",
  "CANCELLED",
  "SUSPENDED",
  "UNKNOWN",
] as const;
export type MatchStatus = (typeof matchStatuses)[number];

export interface MatchView {
  id: string;
  seasonId: string;
  roundId: string;
  homeTeam: TeamView;
  awayTeam: TeamView;
  kickoff: string;
  venue: string | null;
  status: MatchStatus;
  homeScore: number | null;
  awayScore: number | null;
}
