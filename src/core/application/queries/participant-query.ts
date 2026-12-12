import type { GameState } from '../../domain/game-state';
import { getParticipantEligibility, type ParticipantEligibility } from '../../domain/participants/eligibility';
import { getParticipantSeason, type EligibilityTarget } from '../../domain/participants/types';

export interface ContestRegistrationOverview {\n  readonly registrationId: string;\n  readonly participantId: string;\n  readonly participantName: string;\n  readonly schoolStage: 'junior-high' | 'senior-high';\n  readonly participationType: 'formal' | 'experience';\n  readonly registeredAt: string;\n  readonly eligibilityEvidenceResultId: string;\n}\n\nexport interface ParticipantOverview {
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
    currentSeasonEligibility: TARGETS.map((target) =>
      getParticipantEligibility(state, participant.id, target, seasonStartYear),
    ).filter((item): item is ParticipantEligibility => item !== null),
  }));
};


export const getContestRegistrationOverview = (
  state: GameState,
  contestInstanceId: string,
): readonly ContestRegistrationOverview[] => {
  const contest = state.contests.instances.find((item) => item.id === contestInstanceId);
  if (!contest || contest.definitionId !== 'noip') return [];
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
