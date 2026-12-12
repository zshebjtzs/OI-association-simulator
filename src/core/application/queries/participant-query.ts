import type { GameState } from '../../domain/game-state';
import { getParticipantEligibility, type ParticipantEligibility } from '../../domain/participants/eligibility';
import { getParticipantSeason, type EligibilityTarget } from '../../domain/participants/types';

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
    currentSeasonEligibility: TARGETS.map((target) =>
      getParticipantEligibility(state, participant.id, target, seasonStartYear),
    ).filter((item): item is ParticipantEligibility => item !== null),
  }));
};
