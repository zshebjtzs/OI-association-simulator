import type { GameState } from '../../domain/game-state';
import { getContestSitePlan } from '../../domain/resources/regional-engine';
import { getResourcePoolSiteOperationalCapacity } from '../../domain/resources/capacity';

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
  siteAllocationHistory: [...state.resources.siteAllocationHistory].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 30),
  siteResources: state.resources.siteAllocations.map((allocation) => {
    const pool = state.resources.pools.find((item) => item.id === allocation.resourcePoolId);
    return {
      ...allocation,
      poolName: pool?.name ?? allocation.resourcePoolId,
      kind: pool?.kind ?? 'equipment',
      costPerUnit: pool?.monthlyMaintenanceCostPerUnit ?? 0,
      monthlyMaintenanceAttribution: allocation.units * (pool?.monthlyMaintenanceCostPerUnit ?? 0),
      operationalUnits: getResourcePoolSiteOperationalCapacity(state.resources, allocation.resourcePoolId, allocation.examSiteId, state.time),
    };
  }),
  currentMaintenance: state.resources.maintenanceAssessments.find((item) => item.year === state.time.year && item.month === state.time.month) ?? null,
  operationHistory: [...state.resources.regional.operationHistory].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 30),
  assignments: state.resources.regional.contestAssignments.map((assignment) => {
    const contest = state.contests.instances.find((item) => item.id === assignment.contestInstanceId);
    const assignedUnits = contest?.staffingAssignments.filter((staffing) => staffing.examSiteId === assignment.examSiteId).reduce((sum, staffing) => sum + staffing.units, 0) ?? 0;
    return {
      ...assignment,
      contestName: contest?.definitionSnapshot.name ?? assignment.contestInstanceId,
      staffing: { requiredUnits: assignment.requiredStaffingUnits, assignedUnits, shortfall: Math.max(0, assignment.requiredStaffingUnits - assignedUnits) },
      resourceCoverage: (['equipment', 'venue'] as const).map((kind) => ({
        kind,
        requiredUnits: kind === 'equipment' ? assignment.requiredEquipmentUnits : assignment.requiredVenueUnits,
        reservedUnits: contest?.id ? state.resources.reservations.filter((reservation) => reservation.contestInstanceId === contest.id && reservation.examSiteId === assignment.examSiteId && reservation.status !== 'released' && state.resources.pools.find((pool) => pool.id === reservation.resourcePoolId)?.kind === kind).reduce((sum, reservation) => sum + reservation.units, 0) : 0,
      })),
    };
  }),
});
