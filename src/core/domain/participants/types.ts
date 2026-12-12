import type { GameTime } from '../shared/game-time';

export const SCHOOL_STAGES = ['junior-high', 'senior-high'] as const;
export type SchoolStage = (typeof SCHOOL_STAGES)[number];

export const COMPETITION_STAGES = [
  'csp-j-preliminary',
  'csp-j-semifinal',
  'csp-s-preliminary',
  'csp-s-semifinal',
  'noip',
  'provincial-selection',
] as const;
export type CompetitionStage = (typeof COMPETITION_STAGES)[number];
export type EligibilityTarget = CompetitionStage | 'noi' | 'noi-summer-camp';
export type ParticipationType = 'formal' | 'experience';
export type CompetitionResultOutcome =
  | 'formal-qualification'
  | 'first-prize'
  | 'strong-performance'
  | 'participated';

export interface CompetitionParticipant {
  readonly id: string;
  readonly name: string;
  readonly schoolStage: SchoolStage;
  readonly registeredAt: string;
}

export interface CompetitionResultRecord {
  readonly id: string;
  readonly participantId: string;
  readonly seasonStartYear: number;
  readonly competitionStage: CompetitionStage;
  readonly schoolStageAtTime: SchoolStage;
  readonly participationType: ParticipationType;
  readonly outcome: CompetitionResultOutcome;
  readonly recordedAt: string;
}

export interface ParticipantContestRegistration {
  readonly id: string;
  readonly participantId: string;
  readonly contestInstanceId: string;
  readonly competitionStage: 'noip';
  readonly seasonStartYear: number;
  readonly schoolStageAtRegistration: SchoolStage;
  readonly participationType: ParticipationType;
  readonly eligibilityEvidenceResultId: string;
  readonly registeredAt: string;
}

export interface ParticipantState {
  readonly participants: readonly CompetitionParticipant[];
  readonly results: readonly CompetitionResultRecord[];
  readonly registrations: readonly ParticipantContestRegistration[];
}

export const createInitialParticipantState = (): ParticipantState => ({
  participants: [],
  results: [],
  registrations: [],
});

export const getParticipantSeason = (time: GameTime): number =>
  time.month >= 9 ? time.year : time.year - 1;
