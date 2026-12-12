import type { GameState } from '../../domain/game-state';
import type { NationalTeamCycle } from '../../domain/national-team/types';

export interface NationalTeamMemberView {
  readonly participantId: string;
  readonly name: string;
  readonly schoolStage: 'junior-high' | 'senior-high';
}

export interface NationalTeamCycleView {
  readonly cycle: NationalTeamCycle;
  readonly noiContestName: string;
  readonly trainingTeam: readonly NationalTeamMemberView[];
  readonly winterCampAttendees: readonly NationalTeamMemberView[];
  readonly trainingParticipants: readonly NationalTeamMemberView[];
  readonly nationalTeam: readonly NationalTeamMemberView[];
  readonly ioiDelegates: readonly NationalTeamMemberView[];
  readonly ioiResults: readonly (NationalTeamMemberView & { readonly award: string })[];
}

export interface NationalTeamCandidateView {
  readonly participantId: string;
  readonly name: string;
  readonly registrationId: string;
  readonly resultId: string;
}

export const getNationalTeamCandidates = (
  state: GameState,
  noiContestInstanceId: string,
): readonly NationalTeamCandidateView[] => {
  const contest = state.contests.instances.find((item) => item.id === noiContestInstanceId && item.definitionId === 'noi');
  if (!contest || (contest.status !== 'completed' && contest.status !== 'degraded') || !contest.resultReportId) return [];
  return state.participants.results.flatMap((result) => {
    if (result.contestInstanceId !== contest.id || result.competitionStage !== 'noi' ||
        result.seasonStartYear !== contest.seasonStartYear || result.schoolStageAtTime !== 'senior-high' ||
        result.participationType !== 'formal' || result.outcome !== 'participated' || !result.registrationId) return [];
    const registration = state.participants.registrations.find((item) => item.id === result.registrationId);
    const participant = state.participants.participants.find((item) => item.id === result.participantId);
    if (!registration || !participant || participant.schoolStage !== 'senior-high' ||
        registration.contestInstanceId !== contest.id || registration.participationType !== 'formal') return [];
    return [{ participantId: participant.id, name: participant.name, registrationId: registration.id, resultId: result.id }];
  });
};

const memberView = (state: GameState, participantId: string): NationalTeamMemberView | null => {
  const participant = state.participants.participants.find((item) => item.id === participantId);
  return participant ? { participantId, name: participant.name, schoolStage: participant.schoolStage } : null;
};

export const getNationalTeamOverview = (state: GameState): readonly NationalTeamCycleView[] =>
  state.nationalTeam.cycles.map((cycle) => {
    const noi = state.contests.instances.find((item) => item.id === cycle.noiContestInstanceId);
    const trainingTeam = cycle.trainingTeam.members.flatMap((member) => {
      const view = memberView(state, member.participantId);
      return view ? [view] : [];
    });
    const winterCampAttendees = cycle.winterCamp.attendance.filter((item) => item.attendance === 'attended')
      .flatMap((item) => { const view = memberView(state, item.participantId); return view ? [view] : []; });
    const trainingParticipants = cycle.training.participantIds.flatMap((id) => { const view = memberView(state, id); return view ? [view] : []; });
    const nationalTeam = cycle.nationalTeam.participantIds.flatMap((id) => { const view = memberView(state, id); return view ? [view] : []; });
    const ioiDelegates = cycle.ioi.participantIds.flatMap((id) => { const view = memberView(state, id); return view ? [view] : []; });
    const ioiResults = cycle.ioi.results.flatMap((result) => {
      const view = memberView(state, result.participantId);
      return view ? [{ ...view, award: result.award }] : [];
    });
    return {
      cycle,
      noiContestName: noi?.definitionSnapshot.name ?? 'NOI 正式赛',
      trainingTeam,
      winterCampAttendees,
      trainingParticipants,
      nationalTeam,
      ioiDelegates,
      ioiResults,
    };
  });