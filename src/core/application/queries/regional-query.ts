import type { GameState } from '../../domain/game-state';
import { getContestSitePlan } from '../../domain/resources/regional-engine';

export const getRegionalNetworkOverview = (state: GameState) => ({
  provinces: state.resources.regional.provinces.map((province) => {
    const assignments = state.resources.regional.contestAssignments.filter((item) => item.provinceId === province.id);
    const executed = assignments.filter((assignment) => {
      const contest = state.contests.instances.find((item) => item.id === assignment.contestInstanceId);
      return contest?.status === 'completed' || contest?.status === 'degraded';
    });
    const contestIds = [...new Set(executed.map((item) => item.contestInstanceId))];
    return {
      ...province,
      sites: state.resources.regional.examSites.filter((site) => site.provinceId === province.id).map((site) => ({
        ...site,
        operations: state.resources.regional.siteOperations.find((item) => item.siteId === site.id) ?? null,
        partnership: state.resources.regional.partnerships.find((item) => item.siteId === site.id) ?? null,
      })),
      experience: {
        hostedContests: contestIds.length,
        successfulContests: contestIds.filter((id) => state.contests.instances.find((item) => item.id === id)?.status === 'completed').length,
        degradedContests: contestIds.filter((id) => state.contests.instances.find((item) => item.id === id)?.status === 'degraded').length,
        multiSiteCoordination: contestIds.filter((id) => assignments.filter((item) => item.contestInstanceId === id).length > 1).length,
        staffedContests: contestIds.filter((id) => {
          const siteIds = new Set(assignments.filter((item) => item.contestInstanceId === id).map((item) => item.examSiteId));
          return state.contests.instances.find((item) => item.id === id)?.staffingAssignments.some((staffing) => staffing.examSiteId !== null && siteIds.has(staffing.examSiteId)) ?? false;
        }).length,
      },
    };
  }),
  unassignedPlannedContests: state.contests.instances.filter((contest) =>
    contest.status === 'planned' && getContestSitePlan(state, contest.id)?.sufficient === false,
  ).map((contest) => ({
    contestInstanceId: contest.id,
    contestName: contest.definitionSnapshot.name,
    scheduledAt: contest.scheduledAt,
    plan: getContestSitePlan(state, contest.id),
  })),
  operationHistory: [...state.resources.regional.operationHistory].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 30),
  assignments: state.resources.regional.contestAssignments.map((assignment) => {
    const contest = state.contests.instances.find((item) => item.id === assignment.contestInstanceId);
    const assignedUnits = contest?.staffingAssignments.filter((staffing) => staffing.examSiteId === assignment.examSiteId).reduce((sum, staffing) => sum + staffing.units, 0) ?? 0;
    return {
      ...assignment,
      contestName: contest?.definitionSnapshot.name ?? assignment.contestInstanceId,
      staffing: { requiredUnits: assignment.requiredStaffingUnits, assignedUnits, shortfall: Math.max(0, assignment.requiredStaffingUnits - assignedUnits) },
    };
  }),
});
