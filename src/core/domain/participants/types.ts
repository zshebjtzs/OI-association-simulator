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
  'noi',
  'noi-summer-camp',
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
  readonly provinceId: string | null;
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
  readonly registrationId: string | null;
  readonly contestInstanceId: string | null;
  readonly recordedAt: string;
}

export interface ParticipantContestRegistration {
  readonly id: string;
  readonly participantId: string;
  readonly contestInstanceId: string;
  readonly competitionStage: 'noip' | 'noi' | 'noi-summer-camp';
  readonly seasonStartYear: number;
  readonly schoolStageAtRegistration: SchoolStage;
  readonly participationType: ParticipationType;
  readonly eligibilityEvidenceResultId: string;
  readonly registeredAt: string;
}

export type CspCompetitionStage =
  | 'csp-j-preliminary'
  | 'csp-j-semifinal'
  | 'csp-s-preliminary'
  | 'csp-s-semifinal';

export interface ParticipantStageRegistration {
  readonly id: string;
  readonly participantId: string;
  readonly competitionStage: CspCompetitionStage;
  readonly seasonStartYear: number;
  readonly schoolStageAtRegistration: SchoolStage;
  readonly participationType: 'formal';
  readonly eligibilityEvidenceResultId: string | null;
  readonly registeredAt: string;
}

export interface ParticipantProvincialRegistration {
  readonly id: string;
  readonly participantId: string;
  readonly contestInstanceId: string;
  readonly competitionStage: 'provincial-selection';
  readonly seasonStartYear: number;
  readonly provinceId: string;
  readonly provinceName: string;
  readonly schoolStageAtRegistration: SchoolStage;
  readonly participationType: ParticipationType;
  readonly eligibilityEvidenceResultId: string;
  readonly registeredAt: string;
}

export interface ParticipantState {
  readonly participants: readonly CompetitionParticipant[];
  readonly results: readonly CompetitionResultRecord[];
  readonly registrations: readonly ParticipantContestRegistration[];
  readonly stageRegistrations: readonly ParticipantStageRegistration[];
  readonly provincialRegistrations: readonly ParticipantProvincialRegistration[];
}

export const createInitialParticipantState = (): ParticipantState => ({
  participants: [],
  results: [],
  registrations: [],
  stageRegistrations: [],
  provincialRegistrations: [],
});

export const getParticipantSeason = (time: GameTime): number =>
  time.month >= 9 ? time.year : time.year - 1;

export const getCspSeasonStartYear = (time: GameTime, stage: CspCompetitionStage): number => {
  const stageMonth = stage.endsWith('preliminary') ? 9 : 10;
  return time.month < stageMonth ? time.year : time.year + 1;
};
