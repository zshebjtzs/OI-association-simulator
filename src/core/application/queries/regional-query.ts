import type { GameState } from '../../domain/game-state';
import { getContestSitePlan } from '../../domain/resources/regional-engine';

export const getRegionalNetworkOverview = (state: GameState) => ({
  provinces: state.resources.regional.provinces.map((province) => ({
    ...province,
    sites: state.resources.regional.examSites.filter((site) => site.provinceId === province.id),
  })),
  unassignedPlannedContests: state.contests.instances.filter((contest) =>
    contest.status === 'planned' && getContestSitePlan(state, contest.id)?.sufficient === false,
  ).map((contest) => ({
    contestInstanceId: contest.id,
    contestName: contest.definitionSnapshot.name,
    scheduledAt: contest.scheduledAt,
    plan: getContestSitePlan(state, contest.id),
  })),
  assignments: state.resources.regional.contestAssignments.map((assignment) => ({
    ...assignment,
    contestName: state.contests.instances.find((contest) => contest.id === assignment.contestInstanceId)?.definitionSnapshot.name ?? assignment.contestInstanceId,
  })),
});
