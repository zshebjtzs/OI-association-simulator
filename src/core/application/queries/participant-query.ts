import type { GameState } from '../../domain/game-state';
import { getParticipantEligibility, type ParticipantEligibility } from '../../domain/participants/eligibility';
import { getCspSeasonStartYear, getParticipantSeason, type CspCompetitionStage, type EligibilityTarget } from '../../domain/participants/types';

export interface ContestRegistrationOverview {
  readonly registrationId: string;
  readonly participantId: string;
  readonly participantName: string;
  readonly schoolStage: 'junior-high' | 'senior-high';
  readonly participationType: 'formal' | 'experience';
  readonly registeredAt: string;
  readonly eligibilityEvidenceResultId: string;
}

export interface CspStageRegistrationOverview {
  readonly registrationId: string;
  readonly participantId: string;
  readonly participantName: string;
  readonly schoolStage: 'junior-high' | 'senior-high';
  readonly competitionStage: CspCompetitionStage;
  readonly seasonStartYear: number;
  readonly eligibilityEvidenceResultId: string | null;
  readonly registeredAt: string;
}

export interface ParticipantOverview {
  readonly participantId: string;
  readonly name: string;
  readonly schoolStage: 'junior-high' | 'senior-high';
  readonly currentSeasonEligibility: readonly ParticipantEligibility[];
}

const TARGETS: readonly EligibilityTarget[] = [
  'csp-j-preliminary',
  'csp-j-semifinal',
  'csp-s-preliminary',
  'csp-s-semifinal',
  'noip',
  'provincial-selection',
  'noi-summer-camp',
  'noi',
];

export const getParticipantOverview = (state: GameState): readonly ParticipantOverview[] => {
  const seasonStartYear = getParticipantSeason(state.time);
  return state.participants.participants.map((participant) => ({
    participantId: participant.id,
    name: participant.name,
    schoolStage: participant.schoolStage,
    currentSeasonEligibility: TARGETS.map((target) => {
      const noipTargetSeason = state.time.month >= 11 &&
        !state.contests.instances.some((instance) =>
          instance.definitionId === 'noip' && instance.seasonStartYear === state.time.year,
        )
        ? state.time.year + 1
        : state.time.year;
      const targetSeason = target.startsWith('csp-') &&
        !state.contests.instances.some((instance) =>
          instance.definitionId === target && instance.seasonStartYear === seasonStartYear,
        )
        ? getCspSeasonStartYear(state.time, target as CspCompetitionStage)
        : target === 'noip' ? noipTargetSeason : seasonStartYear;
      return getParticipantEligibility(state, participant.id, target, targetSeason);
    }).filter((item): item is ParticipantEligibility => item !== null),
  }));
};


export const getContestRegistrationOverview = (
  state: GameState,
  contestInstanceId: string,
): readonly ContestRegistrationOverview[] => {
  const contest = state.contests.instances.find((item) => item.id === contestInstanceId);
  if (!contest || !['noip', 'noi', 'noi-summer-camp'].includes(contest.definitionId)) return [];
  return state.participants.registrations
    .filter((registration) => registration.contestInstanceId === contest.id)
    .map((registration) => {
      const participant = state.participants.participants.find((item) => item.id === registration.participantId);
      return participant ? {
        registrationId: registration.id,
        participantId: participant.id,
        participantName: participant.name,
        schoolStage: registration.schoolStageAtRegistration,
        participationType: registration.participationType,
        registeredAt: registration.registeredAt,
        eligibilityEvidenceResultId: registration.eligibilityEvidenceResultId,
      } : null;
    })
    .filter((item): item is ContestRegistrationOverview => item !== null);
};


export const getCspStageRegistrationOverview = (
  state: GameState,
  seasonStartYear = getParticipantSeason(state.time),
): readonly CspStageRegistrationOverview[] =>
  state.participants.stageRegistrations
    .filter((registration) => registration.seasonStartYear === seasonStartYear)
    .map((registration) => {
      const participant = state.participants.participants.find((item) => item.id === registration.participantId);
      return participant ? {
        registrationId: registration.id,
        participantId: participant.id,
        participantName: participant.name,
        schoolStage: registration.schoolStageAtRegistration,
        competitionStage: registration.competitionStage,
        seasonStartYear: registration.seasonStartYear,
        eligibilityEvidenceResultId: registration.eligibilityEvidenceResultId,
        registeredAt: registration.registeredAt,
      } : null;
    })
    .filter((item): item is CspStageRegistrationOverview => item !== null);
