import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { getSeasonIdentity } from '../time/types';
import { isValidGameTime } from '../shared/game-time';
import { getParticipantEligibility } from './eligibility';
import {
  COMPETITION_STAGES,
  SCHOOL_STAGES,
  type CompetitionResultOutcome,
  type CompetitionStage,
  type EligibilityTarget,
  type SchoolStage,
} from './types';

export type ParticipantError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-input'; readonly message: string }
  | { readonly code: 'duplicate-participant'; readonly message: string }
  | { readonly code: 'participant-not-found'; readonly message: string }
  | { readonly code: 'duplicate-result'; readonly message: string }
  | { readonly code: 'not-eligible'; readonly message: string }
  | { readonly code: 'invalid-result'; readonly message: string }
  | { readonly code: 'competition-not-reached'; readonly message: string };

export interface RegisterParticipantInput {
  readonly id: string;
  readonly name: string;
  readonly schoolStage: SchoolStage;
}

export interface RecordCompetitionResultInput {
  readonly id: string;
  readonly participantId: string;
  readonly competitionStage: CompetitionStage;
  readonly outcome: CompetitionResultOutcome;
}

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const stageMonth = (stage: CompetitionStage, seasonStartYear: number): { year: number; month: number } => {
  switch (stage) {
    case 'csp-j-preliminary':
    case 'csp-s-preliminary':
      return { year: seasonStartYear, month: 9 };
    case 'csp-j-semifinal':
    case 'csp-s-semifinal':
      return { year: seasonStartYear, month: 10 };
    case 'noip':
      return { year: seasonStartYear, month: 11 };
    case 'provincial-selection':
      return { year: seasonStartYear + 1, month: 3 };
  }
};

const isOutcomeAllowed = (
  stage: CompetitionStage,
  schoolStage: SchoolStage,
  participationType: 'formal' | 'experience',
  outcome: CompetitionResultOutcome,
): boolean => {
  if (outcome === 'formal-qualification') {
    if (participationType !== 'formal') return false;
    if (stage === 'csp-j-preliminary') return schoolStage === 'junior-high';
    if (stage === 'csp-j-semifinal') return false;
    if (stage === 'csp-s-preliminary') return true;
    return schoolStage === 'senior-high' &&
      (stage === 'csp-s-semifinal' || stage === 'noip' || stage === 'provincial-selection');
  }
  if (outcome === 'first-prize') {
    return stage === 'csp-s-semifinal' && schoolStage === 'junior-high' && participationType === 'formal';
  }
  if (outcome === 'strong-performance') {
    return (stage === 'noip' || stage === 'provincial-selection') &&
      ((schoolStage === 'junior-high' && participationType === 'experience') ||
        (schoolStage === 'senior-high' && participationType === 'formal'));
  }
  return outcome === 'participated';
};

export const registerParticipant = (
  state: GameState,
  input: RegisterParticipantInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Participants can only be managed during free management.' });
  }
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.name !== 'string' || input.name.trim().length === 0 ||
      !SCHOOL_STAGES.includes(input.schoolStage) || !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'A participant requires a non-empty ID, name, valid school stage, and ISO timestamp.' });
  }
  const participantId = input.id.trim();
  if (state.participants.participants.some((item) => item.id === participantId)) {
    return err({ code: 'duplicate-participant', message: `Participant "${participantId}" already exists.` });
  }
  const participant = {
    id: participantId,
    name: input.name.trim(),
    schoolStage: input.schoolStage,
    registeredAt: occurredAt,
  };
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      participants: [...state.participants.participants, participant],
    },
  });
};

export const recordCompetitionResult = (
  state: GameState,
  input: RecordCompetitionResultInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Competition results can only be recorded during free management.' });
  }
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.participantId !== 'string' || !COMPETITION_STAGES.includes(input.competitionStage) ||
      !isOutcomeAllowed(input.competitionStage, 'junior-high', 'formal', input.outcome) &&
      !isOutcomeAllowed(input.competitionStage, 'senior-high', 'formal', input.outcome) &&
      !isOutcomeAllowed(input.competitionStage, 'junior-high', 'experience', input.outcome) ||
      !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'Competition result input is invalid.' });
  }
  const participant = state.participants.participants.find((item) => item.id === input.participantId);
  if (!participant) return err({ code: 'participant-not-found', message: 'The participant does not exist.' });
  const seasonStartYear = getSeasonIdentity(state.time).startYear;
  const eligibility = getParticipantEligibility(state, participant.id, input.competitionStage, seasonStartYear);
  if (!eligibility || eligibility.status === 'ineligible') {
    return err({ code: 'not-eligible', message: eligibility?.reason ?? 'The participant is not eligible for this competition.' });
  }
  if (!isOutcomeAllowed(input.competitionStage, participant.schoolStage, eligibility.status, input.outcome)) {
    return err({ code: 'invalid-result', message: 'This result classification is not valid for the participant identity and participation type.' });
  }
  const eventTime = stageMonth(input.competitionStage, seasonStartYear);
  if (!isValidGameTime(eventTime) || state.time.year * 12 + state.time.month < eventTime.year * 12 + eventTime.month) {
    return err({ code: 'competition-not-reached', message: 'The scheduled competition month has not been reached.' });
  }
  if (state.participants.results.some((item) => item.id === input.id.trim())) {
    return err({ code: 'duplicate-result', message: `Result ID "${input.id.trim()}" already exists.` });
  }
  if (state.participants.results.some((item) =>
    item.participantId === participant.id &&
    item.seasonStartYear === seasonStartYear &&
    item.competitionStage === input.competitionStage,
  )) {
    return err({ code: 'duplicate-result', message: 'A result for this participant, season, and competition stage already exists.' });
  }
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      results: [...state.participants.results, {
        id: input.id.trim(),
        participantId: participant.id,
        seasonStartYear,
        competitionStage: input.competitionStage,
        schoolStageAtTime: participant.schoolStage,
        participationType: eligibility.status,
        outcome: input.outcome,
        recordedAt: occurredAt,
      }],
    },
  });
};

export type { EligibilityTarget };
