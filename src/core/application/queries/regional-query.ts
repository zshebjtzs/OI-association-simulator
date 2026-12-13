import type { GameState } from '../../domain/game-state';
import type { ContestPostmortemReport, ContestSiteReadinessSnapshot } from '../../domain/contest/types';
import { getContestSitePlan } from '../../domain/resources/regional-engine';
import { getResourcePoolSiteOperationalCapacity } from '../../domain/resources/capacity';


export interface ExamSiteHostingHistoryEntry {
  readonly reportId: string;
  readonly contestInstanceId: string;
  readonly definitionId: string;
  readonly contestName: string;
  readonly generatedAt: string;
  readonly scheduledAt: ContestPostmortemReport['performance']['scheduledAt'];
  readonly completedAt: ContestPostmortemReport['performance']['completedAt'];
  readonly status: ContestPostmortemReport['performance']['status'];
  readonly hosted: boolean;
  /** Planned site demand, not actual attendance. */
  readonly expectedParticipants: number;
  readonly preparationSnapshot: ContestSiteReadinessSnapshot;
}

export interface ExamSiteStaffingCoverageSummary {
  readonly requiredUnits: number;
  readonly assignedUnits: number;
  readonly shortfallUnits: number;
  readonly coverageRate: number | null;
}

export interface ExamSiteResourceCoverageSummary {
  readonly requiredUnits: number;
  readonly allocatedUnits: number;
  readonly availableUnits: number;
  readonly reservedUnits: number;
  readonly shortfallUnits: number;
  readonly coverageRate: number | null;
}

export interface ExamSiteHostingHistory {
  readonly examSiteId: string;
  readonly siteIdentity: {
    readonly provinceId: string;
    readonly provinceName: string;
    readonly cityId: string;
    readonly cityName: string;
    readonly hostSchoolName: string;
  } | null;
  readonly entries: readonly ExamSiteHostingHistoryEntry[];
  readonly summary: {
    readonly reportCount: number;
    /** completed + degraded; not-held is deliberately excluded. */
    readonly hostedContestCount: number;
    readonly completedContestCount: number;
    readonly degradedContestCount: number;
    readonly notHeldContestCount: number;
    /** degraded + not-held outcomes; this is not an incident count. */
    readonly anomalyContestCount: number;
    /** Sum of planned participants from every report snapshot, including not-held. */
    readonly plannedExpectedParticipants: number;
    /** Sum of planned participants for completed/degraded reports only. */
    readonly hostedExpectedParticipants: number;
    readonly staffingCoverage: ExamSiteStaffingCoverageSummary;
    readonly equipmentCoverage: ExamSiteResourceCoverageSummary;
    readonly venueCoverage: ExamSiteResourceCoverageSummary;
  };
}

/**
 * Reads hosting history exclusively from immutable postmortem snapshots.
 * Later changes to site profiles, assignments, staffing or resource ledgers cannot rewrite this history.
 */
export const getExamSiteHostingHistory = (
  state: GameState,
  examSiteId: string,
): ExamSiteHostingHistory => {
  const entries = state.contests.reports.flatMap((report) => {
    const preparationSnapshot = report.siteReadinessSnapshot.find((item) => item.examSiteId === examSiteId);
    if (!preparationSnapshot) return [];
    const contest = state.contests.instances.find((item) => item.id === report.contestInstanceId);
    const status = report.performance.status;
    return [{
      reportId: report.id,
      contestInstanceId: report.contestInstanceId,
      definitionId: report.definitionId,
      contestName: contest?.definitionSnapshot.name ?? report.definitionId,
      generatedAt: report.generatedAt,
      scheduledAt: report.performance.scheduledAt,
      completedAt: report.performance.completedAt,
      status,
      hosted: status === 'completed' || status === 'degraded',
      expectedParticipants: preparationSnapshot.expectedParticipants,
      preparationSnapshot,
    }];
  }).sort((left, right) =>
    Date.parse(right.generatedAt) - Date.parse(left.generatedAt) ||
    left.reportId.localeCompare(right.reportId),
  );

  const staffingRequired = entries.reduce((sum, item) => sum + item.preparationSnapshot.staffingCoverage.requiredUnits, 0);
  const staffingAssigned = entries.reduce((sum, item) => sum + item.preparationSnapshot.staffingCoverage.assignedUnits, 0);
  const resourceSummary = (kind: 'equipmentCoverage' | 'venueCoverage'): ExamSiteResourceCoverageSummary => {
    const requiredUnits = entries.reduce((sum, item) => sum + item.preparationSnapshot[kind].requiredUnits, 0);
    const allocatedUnits = entries.reduce((sum, item) => sum + item.preparationSnapshot[kind].allocatedUnits, 0);
    const availableUnits = entries.reduce((sum, item) => sum + item.preparationSnapshot[kind].availableUnits, 0);
    const reservedUnits = entries.reduce((sum, item) => sum + item.preparationSnapshot[kind].reservedUnits, 0);
    const shortfallUnits = entries.reduce((sum, item) => sum + item.preparationSnapshot[kind].shortfall, 0);
    return {
      requiredUnits,
      allocatedUnits,
      availableUnits,
      reservedUnits,
      shortfallUnits,
      coverageRate: requiredUnits === 0 ? null : reservedUnits / requiredUnits,
    };
  };
  const completedContestCount = entries.filter((item) => item.status === 'completed').length;
  const degradedContestCount = entries.filter((item) => item.status === 'degraded').length;
  const notHeldContestCount = entries.filter((item) => item.status === 'not-held').length;
  const hostedContestCount = completedContestCount + degradedContestCount;
  const latestSnapshot = entries[0]?.preparationSnapshot ?? null;

  return {
    examSiteId,
    siteIdentity: latestSnapshot ? {
      provinceId: latestSnapshot.provinceId,
      provinceName: latestSnapshot.provinceName,
      cityId: latestSnapshot.cityId,
      cityName: latestSnapshot.cityName,
      hostSchoolName: latestSnapshot.hostSchoolName,
    } : null,
    entries,
    summary: {
      reportCount: entries.length,
      hostedContestCount,
      completedContestCount,
      degradedContestCount,
      notHeldContestCount,
      anomalyContestCount: degradedContestCount + notHeldContestCount,
      plannedExpectedParticipants: entries.reduce((sum, item) => sum + item.expectedParticipants, 0),
      hostedExpectedParticipants: entries.filter((item) => item.hosted).reduce((sum, item) => sum + item.expectedParticipants, 0),
      staffingCoverage: {
        requiredUnits: staffingRequired,
        assignedUnits: staffingAssigned,
        shortfallUnits: entries.reduce((sum, item) => sum + item.preparationSnapshot.staffingCoverage.shortfall, 0),
        coverageRate: staffingRequired === 0 ? null : staffingAssigned / staffingRequired,
      },
      equipmentCoverage: resourceSummary('equipmentCoverage'),
      venueCoverage: resourceSummary('venueCoverage'),
    },
  };
};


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
