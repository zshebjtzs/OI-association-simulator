import { err, ok, type Result } from '../shared/result';
import type { GameState } from '../domain/game-state';
import { createInitialFinanceState } from '../domain/finance/types';
import { isValidFinanceState } from '../domain/finance/validation';
import { isValidResourceState } from '../domain/resources/validation';
import { getPersonnelCapacityForMonth } from '../domain/organization/personnel-capacity';
import { isValidGameTime } from '../domain/shared/game-time';
import type { GameTime } from '../domain/shared/game-time';
import type { TimeEngineState } from '../domain/time/types';
import { isValidRngState } from '../domain/shared/rng';
import { createInitialCompetitionState } from '../domain/competition/problem-setting/types';
import { isValidCompetitionState } from '../domain/competition/problem-setting/validation';
import { createInitialContestState } from '../domain/contest/types';
import { isValidContestState, isValidContestStateV4, isValidContestStateV5 } from '../domain/contest/validation';
import { isValidOrganizationState, isValidOrganizationStateV4, isValidOrganizationStateV5, isValidOrganizationStateV6, isValidOrganizationStateV7, isValidOrganizationStateV8, isValidOrganizationStateV14 } from '../domain/organization/validation';
import { createInitialTimeEngineState } from '../domain/time/types';
import { isValidTimeEngineState } from '../domain/time/validation';
import { createInitialEventState } from '../domain/event/types';
import { isValidEventState } from '../domain/event/validation';
import { createLegacyTutorialState, isValidTutorialState } from '../domain/tutorial/types';
import { createInitialParticipantState } from '../domain/participants/types';
import { isValidParticipantState } from '../domain/participants/validation';
import { createInitialNationalTeamState } from '../domain/national-team/types';
import { hasConsistentNationalTeamState, isValidNationalTeamState } from '../domain/national-team/validation';

export const CURRENT_SAVE_SCHEMA_VERSION = 33;

export interface SaveFile {
  readonly schemaVersion: typeof CURRENT_SAVE_SCHEMA_VERSION;
  readonly savedAt: string;
  readonly gameState: GameState;
}

export type SaveError =
  | { readonly code: 'invalid-save'; readonly message: string }
  | { readonly code: 'invalid-json'; readonly message: string }
  | { readonly code: 'unsupported-version'; readonly message: string };

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const hasExactKeys = (value: Record<string, unknown>, expected: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === expected.length &&
    actual.every((key) => typeof key === 'string' && expected.includes(key));
};

const hasExactGameStateKeys = (value: Record<string, unknown>, expected: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  const hasLegacyEmptyEvents = !expected.includes('events') && actual.includes('events') &&
    isValidEventState(value.events) &&
    value.events.instances.length === 0 &&
    value.events.activeEventId === null &&
    value.events.processedTriggerKeys.length === 0;
  const keys = hasLegacyEmptyEvents ? actual.filter((key) => key !== 'events') : actual;
  return keys.length === expected.length &&
    keys.every((key) => typeof key === 'string' && expected.includes(key));
};

const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const hasValidCoreFields = (value: Record<string, unknown>): boolean =>
  isPlainRecord(value.meta) &&
  hasExactKeys(value.meta, ['id', 'createdAt', 'updatedAt']) &&
  typeof value.meta.id === 'string' &&
  value.meta.id.trim().length > 0 &&
  isIsoDate(value.meta.createdAt) &&
  isIsoDate(value.meta.updatedAt) &&
  isPlainRecord(value.time) &&
  hasExactKeys(value.time, ['year', 'month']) &&
  isValidGameTime(value.time) &&
  isPlainRecord(value.association) &&
  hasExactKeys(value.association, ['name']) &&
  typeof value.association.name === 'string' &&
  value.association.name.trim().length > 0 &&
  isPlainRecord(value.rng) &&
  hasExactKeys(value.rng, ['algorithm', 'seed', 'state', 'draws']) &&
  isValidRngState(value.rng);

const isValidGameStateV1 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, ['meta', 'time', 'association', 'rng']) &&
  hasValidCoreFields(value);

const isValidGameStateV2 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'rng']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline)
  ) {
    return false;
  }

  const timeline = value.timeline as TimeEngineState;
  const gameTime = value.time as GameTime;
  const resolution = timeline.resolution;
  return (
    resolution === null ||
    (resolution.targetTime.year === gameTime.year &&
      resolution.targetTime.month === gameTime.month)
  );
};

const hasConsistentProblemSettingTasks = (gameState: Pick<GameState, 'organization' | 'competition' | 'timeline'>): boolean => {
  const personnelIds = new Set(gameState.organization.personnel.map((person) => person.id));

  for (const project of gameState.competition.problemSettingProjects) {
    if (project.teamMemberIds.some((id) => !personnelIds.has(id))) return false;

    const relatedTasks = gameState.timeline.scheduledTasks.filter((task) => {
      if (
        task.kind !== 'system.problem-setting.complete' ||
        typeof task.payload !== 'object' ||
        task.payload === null ||
        Array.isArray(task.payload)
      ) {
        return false;
      }
      return (task.payload as { readonly projectId?: unknown }).projectId === project.id;
    });

    if (project.status === 'planned') {
      if (relatedTasks.length !== 0) return false;
      continue;
    }

    if (relatedTasks.length !== 1) return false;
    const task = relatedTasks[0];
    if (
      !task ||
      task.id !== `problem-setting:${project.id}` ||
      project.dueAt === null ||
      task.due.year !== project.dueAt.year ||
      task.due.month !== project.dueAt.month
    ) {
      return false;
    }

    if (project.status === 'working') {
      if (task.status !== 'planned' || task.outcome !== null) return false;
    } else if (
      task.status !== 'completed' ||
      task.outcome?.kind !== 'completed'
    ) {
      return false;
    }
  }

  for (const task of gameState.timeline.scheduledTasks) {
    if (task.kind !== 'system.problem-setting.complete') continue;
    if (
      typeof task.payload !== 'object' ||
      task.payload === null ||
      Array.isArray(task.payload)
    ) {
      return false;
    }
    const projectId = (task.payload as { readonly projectId?: unknown }).projectId;
    if (
      typeof projectId !== 'string' ||
      !gameState.competition.problemSettingProjects.some((project) => project.id === projectId) ||
      task.id !== `problem-setting:${projectId}`
    ) {
      return false;
    }
  }

  return true;
};

const hasConsistentContestTasks = (gameState: GameState): boolean => {
  for (const instance of gameState.contests.instances) {
    const relatedTasks = gameState.timeline.scheduledTasks.filter((task) => {
      if (
        task.kind !== 'system.contest.execute' ||
        typeof task.payload !== 'object' ||
        task.payload === null ||
        Array.isArray(task.payload)
      ) {
        return false;
      }
      return (task.payload as { readonly contestInstanceId?: unknown }).contestInstanceId === instance.id;
    });

    const relatedReports = gameState.contests.reports.filter(
      (report) => report.contestInstanceId === instance.id,
    );

    if (relatedTasks.length !== 1) return false;
    const task = relatedTasks[0];
    if (
      !task ||
      task.id !== `contest:${instance.id}` ||
      task.due.year !== instance.scheduledAt.year ||
      task.due.month !== instance.scheduledAt.month ||
      task.dependencies.length !== 1 ||
      task.dependencies[0]?.kind !== 'hard' ||
      task.dependencies[0]?.taskId !== `problem-setting:${instance.problemSettingProjectId}`
    ) {
      return false;
    }

    if (instance.status === 'planned') {
      if (task.status !== 'planned' || task.outcome !== null || instance.resultReportId !== null || relatedReports.length !== 0) {
        return false;
      }
    } else {
      if (relatedReports.length !== 1 || instance.resultReportId === null) return false;
      const report = relatedReports[0];
      const reportDimensionsMatch =
        report?.qualityAssessment === null ||
        (report?.qualityAssessment !== null &&
          report?.qualityAssessment !== undefined &&
          report.qualityAssessment.dimensions.length === instance.definitionSnapshot.evaluationDimensions.length &&
          report.qualityAssessment.dimensions.every((dimension, index) => {
            const definition = instance.definitionSnapshot.evaluationDimensions[index];
            return definition !== undefined &&
              dimension.id === definition.id &&
              dimension.label === definition.label;
          }));
      if (
        !report ||
        !reportDimensionsMatch ||
        report.id !== instance.resultReportId ||
        report.definitionId !== instance.definitionId ||
        report.problemSettingProjectId !== instance.problemSettingProjectId ||
        (report.problemSettingSnapshot !== null &&
          report.problemSettingSnapshot.projectId !== instance.problemSettingProjectId) ||
        report.problemSettingStatus !== gameState.competition.problemSettingProjects.find(
          (project) => project.id === instance.problemSettingProjectId,
        )?.status ||
        report.performance.scheduledAt.year !== instance.scheduledAt.year ||
        report.performance.scheduledAt.month !== instance.scheduledAt.month ||
        report.performance.completedAt.year !== instance.scheduledAt.year ||
        report.performance.completedAt.month !== instance.scheduledAt.month ||
        report.performance.status !== instance.status ||
        (instance.status === 'not-held'
          ? task.status !== 'business-failed' || task.outcome?.kind !== 'business-failed'
          : task.status !== 'completed' || task.outcome?.kind !== 'completed')
      ) {
        return false;
      }
    }

    const project = gameState.competition.problemSettingProjects.find(
      (item) => item.id === instance.problemSettingProjectId,
    );
    if (!project || project.competitionId !== instance.definitionId) return false;
  }

  for (const task of gameState.timeline.scheduledTasks) {
    if (task.kind !== 'system.contest.execute') continue;
    if (
      typeof task.payload !== 'object' ||
      task.payload === null ||
      Array.isArray(task.payload)
    ) {
      return false;
    }
    const instanceId = (task.payload as { readonly contestInstanceId?: unknown }).contestInstanceId;
    if (
      typeof instanceId !== 'string' ||
      !gameState.contests.instances.some((instance) => instance.id === instanceId) ||
      task.id !== `contest:${instanceId}`
    ) {
      return false;
    }
  }

  return gameState.contests.reports.every((report) => {
    const instance = gameState.contests.instances.find(
      (item) => item.id === report.contestInstanceId,
    );
    return instance !== undefined && instance.resultReportId === report.id;
  });
};

const isValidGameStateV3 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'rng']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline) ||
    !isValidOrganizationStateV4(value.organization) ||
    !isValidCompetitionState(value.competition)
  ) {
    return false;
  }

  const gameState = value as unknown as Pick<GameState, 'time' | 'timeline' | 'organization' | 'competition'>;
  const resolution = gameState.timeline.resolution;
  const timelineMatchesGameTime =
    resolution === null ||
    (resolution.targetTime.year === gameState.time.year &&
      resolution.targetTime.month === gameState.time.month);

  return timelineMatchesGameTime && hasConsistentProblemSettingTasks(gameState);
};

const upgradeV5GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const legacyOrganization = value.organization as Record<string, unknown>;
  const legacyContests = value.contests as Record<string, unknown>;
  const instances = (legacyContests.instances as unknown[]).map((instance) => {
    const item = instance as Record<string, unknown>;
    const snapshot = item.definitionSnapshot as Record<string, unknown>;
    const rules = snapshot.experienceRules as Record<string, unknown>;
    return {
      ...item,
      definitionSnapshot: {
        ...snapshot,
        experienceRules: { ...rules, riskReductionPerUnit: 0.005, maxRiskReduction: 0.25 },
      },
    };
  });
  const instanceById = new Map(instances.map((instance) => {
    const item = instance as Record<string, unknown>;
    return [item.id as string, item.definitionId as string] as const;
  }));
  const experienceHistory = (legacyOrganization.experienceHistory as unknown[]).map((record) => {
    const item = record as Record<string, unknown>;
    return { ...item, definitionId: instanceById.get(item.contestInstanceId as string) ?? '' };
  });
  const reports = (legacyContests.reports as unknown[]).map((report) => {
    const item = report as Record<string, unknown>;
    if (item.riskAssessment === null) return item;
    const assessment = item.riskAssessment as Record<string, unknown>;
    return { ...item, riskAssessment: { ...assessment, applicableExperienceUnits: 0, experienceRiskMultiplier: 1 } };
  });
  return {
    ...value,
    organization: { ...legacyOrganization, experienceHistory },
    contests: { ...legacyContests, instances, reports },
  };
};

const isValidGameStateV5 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'contests', 'rng']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline) ||
    !isValidOrganizationStateV5(value.organization) ||
    !isValidCompetitionState(value.competition) ||
    !isValidContestStateV5(value.contests)
  ) return false;
  return isValidGameStateV6(upgradeV5GameState(value));
};

const legacyExternalImpactRules = {
  qualityBaseline: 70, qualityWeight: 0.1, completedBonus: 1, degradedPenalty: 1,
  notHeldPenalty: 2, incidentPenaltyPerImpact: 0.5, maxChange: 5, cooperationOpportunityThreshold: 3,
} as const;

const upgradeV6GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const legacyOrganization = isPlainRecord(value.organization) ? value.organization : {};
  const legacyContests = isPlainRecord(value.contests) ? value.contests : {};
  const instances = Array.isArray(legacyContests.instances)
    ? legacyContests.instances.map((instance) => {
        if (!isPlainRecord(instance) || !isPlainRecord(instance.definitionSnapshot)) return instance;
        return { ...instance, definitionSnapshot: { ...instance.definitionSnapshot, externalImpactRules: legacyExternalImpactRules } };
      })
    : legacyContests.instances;
  const reports = Array.isArray(legacyContests.reports)
    ? legacyContests.reports.map((report) => isPlainRecord(report) ? { ...report, externalImpact: null } : report)
    : legacyContests.reports;
  return {
    ...value,
    organization: { ...legacyOrganization, externalRecognitionHistory: [], cooperationOpportunities: [] },
    contests: { ...legacyContests, instances, reports },
  };
};

const isValidGameStateV6 = (value: unknown): boolean => {
  if (!isPlainRecord(value) ||
      !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'contests', 'rng']) ||
      !hasValidCoreFields(value) || !isValidTimeEngineState(value.timeline) ||
      !isValidOrganizationStateV6(value.organization) || !isValidCompetitionState(value.competition)) return false;
  return isValidGameStateV7(upgradeV6GameState(value));
};

const upgradeV7GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const legacyOrganization = isPlainRecord(value.organization) ? value.organization : {};
  const opportunities = Array.isArray(legacyOrganization.cooperationOpportunities)
    ? legacyOrganization.cooperationOpportunities.map((item) =>
        isPlainRecord(item) ? { ...item, decidedAt: null } : item,
      )
    : legacyOrganization.cooperationOpportunities;
  return {
    ...value,
    organization: { ...legacyOrganization, cooperationOpportunities: opportunities },
  };
};

const isValidGameStateV7 = (value: unknown): boolean => {
  if (!isPlainRecord(value) ||
      !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'contests', 'rng']) ||
      !hasValidCoreFields(value) || !isValidTimeEngineState(value.timeline) ||
      !isValidOrganizationStateV7(value.organization) || !isValidCompetitionState(value.competition)) return false;
  return isValidGameStateV8(upgradeV7GameState(value));
};

const upgradeV8GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const legacyOrganization = isPlainRecord(value.organization) ? value.organization : {};
  const opportunities = Array.isArray(legacyOrganization.cooperationOpportunities)
    ? legacyOrganization.cooperationOpportunities.map((item) =>
        isPlainRecord(item) ? { ...item, resolvedAt: null } : item,
      )
    : legacyOrganization.cooperationOpportunities;
  return {
    ...value,
    organization: {
      ...legacyOrganization,
      cooperationOpportunities: opportunities,
      partnerships: [],
    },
  };
};

const isValidGameStateV8 = (value: unknown): boolean => {
  if (!isPlainRecord(value) ||
      !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'contests', 'rng']) ||
      !hasValidCoreFields(value) || !isValidTimeEngineState(value.timeline) ||
      !isValidOrganizationStateV8(value.organization) || !isValidCompetitionState(value.competition)) return false;
  return isValidGameStateV9(upgradeV8GameState(value));
};

const upgradeV9GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  finance: createInitialFinanceState(),
});

const isValidGameStateV9 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'contests', 'rng']) &&
  isValidGameStateV13(upgradeV12GameState(upgradeV11GameState(upgradeV10GameState({ ...value, finance: createInitialFinanceState() }))));

const upgradeV10GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const legacyContests = isPlainRecord(value.contests) ? value.contests : {};
  const reports = Array.isArray(legacyContests.reports)
    ? legacyContests.reports.map((report) =>
        isPlainRecord(report) ? { ...report, financialSettlementId: null } : report,
      )
    : legacyContests.reports;
  return {
    ...value,
    contests: { ...legacyContests, reports },
  };
};

const isValidGameStateV10 = (value: unknown): boolean => {
  if (!isPlainRecord(value) ||
      !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'finance', 'organization', 'competition', 'contests', 'rng']) ||
      !isPlainRecord(value.finance) ||
      !Array.isArray(value.finance.transactions) ||
      value.finance.transactions.some((transaction) => isPlainRecord(transaction) && transaction.kind === 'contest-settlement') ||
      !isPlainRecord(value.contests) ||
      !Array.isArray(value.contests.reports) ||
      value.contests.reports.some((report) => !isPlainRecord(report) || Object.hasOwn(report, 'financialSettlementId'))) {
    return false;
  }
  return isValidGameStateV13(upgradeV12GameState(upgradeV11GameState(upgradeV10GameState(value))));
};

const upgradeV11GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  resources: { pools: [], reservations: [] },
});

const upgradeV12GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const contests = value.contests as Record<string, unknown>;
  const instances = contests.instances as Array<Record<string, unknown>>;
  return {
    ...value,
    contests: {
      ...contests,
      instances: instances.map((instance) => ({
        ...instance,
        definitionSnapshot: {
          ...(instance.definitionSnapshot as Record<string, unknown>),
          resourceRequirements: [],
        },
      })),
    },
  };
};

const isValidGameStateV12 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization', 'competition', 'contests', 'rng']) ||
    !isPlainRecord(value.contests) ||
    !Array.isArray(value.contests.instances) ||
    value.contests.instances.some((instance) =>
      !isPlainRecord(instance) ||
      !isPlainRecord(instance.definitionSnapshot) ||
      Object.hasOwn(instance.definitionSnapshot, 'resourceRequirements'),
    )
  ) return false;
  return isValidGameStateV13(upgradeV12GameState(value));
};

const isValidGameStateV11 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'finance', 'organization', 'competition', 'contests', 'rng']) &&
  isValidGameStateV13(upgradeV12GameState(upgradeV11GameState(value)));

const upgradeV13GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const resources = value.resources as Record<string, unknown>;
  return {
    ...value,
    resources: { ...resources, capacityOverrides: [] },
  };
};

const upgradeV16GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const contests = value.contests as Record<string, unknown>;
  return {
    ...value,
    contests: {
      ...contests,
      instances: (contests.instances as Array<Record<string, unknown>>).map((instance) => ({ ...instance, definitionSnapshot: { ...(instance.definitionSnapshot as Record<string, unknown>), demandRules: { expectedParticipants: 0, maxDeviation: 0 } } })),
      reports: (contests.reports as Array<Record<string, unknown>>).map((report) => ({ ...report, participation: { source: 'historical-unavailable', expectedDemand: 0, minimumDemand: 0, maximumDemand: 0, registeredParticipants: null } })),
    },
  };
};

const upgradeV17GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const organization = value.organization as Record<string, unknown>;
  const contests = value.contests as Record<string, unknown>;
  const personnel = organization.personnel as Array<Record<string, unknown>>;
  return {
    ...value,
    organization: { ...organization, personnelContestRoleProfiles: personnel.map((person) => ({ personnelId: person.id, roles: [] })) },
    contests: { ...contests, instances: (contests.instances as Array<Record<string, unknown>>).map((instance) => ({ ...instance, staffingAssignments: [] })) },
  };
};

const upgradeV18GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const contests = value.contests as Record<string, unknown>;
  return {
    ...value,
    contests: {
      ...contests,
      instances: (contests.instances as Array<Record<string, unknown>>).map((instance) => ({
        ...instance,
        definitionSnapshot: {
          ...(instance.definitionSnapshot as Record<string, unknown>),
          operatingCostRules: {
            fixedCost: 0,
            costPerParticipant: 0,
            personnelServiceCostPerUnit: 0,
            equipmentReservationCostPerUnit: 0,
            venueReservationCostPerUnit: 0,
          },
        },
      })),
      reports: (contests.reports as Array<Record<string, unknown>>).map((report) => ({
        ...report,
        resourceUsage: {
          source: 'historical-unavailable',
          participants: null,
          reservationUnits: { personnel: 0, equipment: 0, venue: 0 },
          staffingServiceUnits: 0,
          costBreakdown: { fixed: 0, participation: 0, personnel: 0, equipment: 0, venue: 0, total: 0 },
        },
      })),
    },
  };
};

const upgradeV19GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const resources = value.resources as Record<string, unknown>;
  return {
    ...value,
    resources: {
      ...resources,
      pools: (resources.pools as Array<Record<string, unknown>>).map((pool) => ({ ...pool, monthlyMaintenanceCostPerUnit: 0 })),
      maintenanceAssessments: [],
    },
  };
};

const hasNoPersistedEventHistory = (value: Record<string, unknown>): boolean => {
  if (!Object.hasOwn(value, 'events')) return true;
  const events = value.events;
  return isValidEventState(events) &&
    events.instances.length === 0 &&
    events.activeEventId === null &&
    events.processedTriggerKeys.length === 0;
};

// Historical schema validators check their own version-specific fields. The complete GameState validator runs after the sequential upgrades have reached v32.
const hasMigrationCoreShape = (value: Record<string, unknown>): boolean =>
  isPlainRecord(value.meta) && isPlainRecord(value.contests) &&
  Array.isArray(value.contests.instances) && isPlainRecord(value.resources);

const hasLegacyMigrationShape = (value: Record<string, unknown>): boolean => {
  if (!isPlainRecord(value.resources) || Object.hasOwn(value.resources, 'regional')) return false;
  return Array.isArray(value.resources.pools) && Array.isArray(value.resources.reservations) &&
    Array.isArray(value.resources.capacityOverrides) && Array.isArray(value.resources.maintenanceAssessments) &&
    isPlainRecord(value.contests) && Array.isArray(value.contests.instances);
};

const isValidGameStateV20 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  !Object.hasOwn(value, 'tutorial') &&
  !Object.hasOwn(value, 'participants') &&
  hasNoPersistedEventHistory(value) &&
  hasLegacyMigrationShape({ ...value, events: createInitialEventState(), tutorial: createLegacyTutorialState(), participants: createInitialParticipantState() });

const isValidGameStateV19 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.resources) ||
      !hasExactKeys(value.resources, ['personnelSupplyMode', 'pools', 'reservations', 'capacityOverrides']) ||
      !Array.isArray(value.resources.pools) ||
      value.resources.pools.some((pool) => !isPlainRecord(pool) || Object.hasOwn(pool, 'monthlyMaintenanceCostPerUnit'))) return false;
  return isValidGameStateV20(upgradeV19GameState(value));
};

const isValidGameStateV18 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.contests) ||
      !Array.isArray(value.contests.instances) || !Array.isArray(value.contests.reports) ||
      value.contests.instances.some((instance) => !isPlainRecord(instance) || !isPlainRecord(instance.definitionSnapshot) || Object.hasOwn(instance.definitionSnapshot, 'operatingCostRules')) ||
      value.contests.reports.some((report) => !isPlainRecord(report) || Object.hasOwn(report, 'resourceUsage'))) return false;
  return isValidGameStateV19(upgradeV18GameState(value));
};

const isValidGameStateV17 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.organization) || !isPlainRecord(value.contests) ||
      !Array.isArray(value.organization.personnel) || !Array.isArray(value.contests.instances) || Object.hasOwn(value.organization, 'personnelContestRoleProfiles') ||
      value.contests.instances.some((instance) => !isPlainRecord(instance) || Object.hasOwn(instance, 'staffingAssignments'))) return false;
  return isValidGameStateV19(upgradeV18GameState(upgradeV17GameState(value)));
};

const isValidGameStateV16 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.resources) || !hasExactKeys(value.resources, ['pools', 'reservations', 'capacityOverrides', 'personnelSupplyMode']) ||
      !isPlainRecord(value.contests) || !Array.isArray(value.contests.instances) || !Array.isArray(value.contests.reports) ||
      value.contests.instances.some((instance) => !isPlainRecord(instance) || !isPlainRecord(instance.definitionSnapshot) || Object.hasOwn(instance.definitionSnapshot, 'demandRules')) ||
      value.contests.reports.some((report) => !isPlainRecord(report) || Object.hasOwn(report, 'participation'))) return false;
  return isValidGameStateV17(upgradeV16GameState(value));
};

const isValidGameStateV13 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization', 'competition', 'contests', 'rng']) ||
    !isPlainRecord(value.resources) ||
    !hasExactKeys(value.resources, ['pools', 'reservations']) ||
    !isPlainRecord(value.organization) ||
    !isValidOrganizationStateV14(value.organization)
  ) return false;
  return isValidGameStateV16(upgradeV15GameState(upgradeV14GameState(upgradeV13GameState(value))));
};

const upgradeV14GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const organization = value.organization as Record<string, unknown>;
  const personnel = organization.personnel as readonly { readonly id: string }[];
  return {
    ...value,
    organization: {
      ...organization,
      personnelServiceProfiles: personnel.map((person) => ({
        personnelId: person.id,
        contestSupportCapacityUnits: 0,
      })),
      personnelAvailabilityOverrides: [],
    },
  };
};

const upgradeV15GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const resources = value.resources as Record<string, unknown>;
  return { ...value, resources: { ...resources, personnelSupplyMode: 'manual' } };
};

const isValidGameStateV14 = (value: unknown): boolean =>
  isPlainRecord(value) && isPlainRecord(value.organization) &&
  isValidOrganizationStateV14(value.organization) &&
  isValidGameStateV16(upgradeV15GameState(upgradeV14GameState(value)));

const isValidGameStateV15 = (value: unknown): boolean =>
  isPlainRecord(value) && isPlainRecord(value.resources) &&
  hasExactKeys(value.resources, ['pools', 'reservations', 'capacityOverrides']) &&
  isValidGameStateV16(upgradeV15GameState(value));

const isValidGameStateV4 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'contests', 'rng']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline) ||
    !isValidOrganizationStateV4(value.organization) ||
    !isValidCompetitionState(value.competition) ||
    !isValidContestStateV4(value.contests)
  ) return false;
  const gameState = value as unknown as GameState;
  const resolution = gameState.timeline.resolution;
  const timelineMatchesGameTime = resolution === null ||
    (resolution.targetTime.year === gameState.time.year && resolution.targetTime.month === gameState.time.month);
  return timelineMatchesGameTime &&
    hasConsistentProblemSettingTasks(gameState) &&
    hasConsistentContestTasks(gameState);
};

const hasConsistentOrganizationExperience = (gameState: GameState): boolean => {
  const history = gameState.organization.experienceHistory;
  const reportsWithExperience = gameState.contests.reports.filter((report) => report.experienceImpact !== null);
  if (history.length !== reportsWithExperience.length) return false;
  return history.every((record) => {
    const instance = gameState.contests.instances.find((item) => item.id === record.contestInstanceId);
    const report = gameState.contests.reports.find((item) => item.id === record.reportId);
    return instance !== undefined && report !== undefined &&
      instance.resultReportId === report.id && report.contestInstanceId === instance.id &&
      report.experienceImpact !== null &&
      report.experienceImpact.units === record.units &&
      record.definitionId === instance.definitionId &&
      report.experienceImpact.qualityScore === record.qualityScore &&
      report.experienceImpact.scale === record.scale &&
      report.experienceImpact.complexity === record.complexity &&
      report.generatedAt === record.awardedAt &&
      report.performance.status === record.outcome &&
      record.id === `contest-experience:${instance.id}`;
  });
};

const hasConsistentExternalInfluence = (gameState: GameState): boolean => {
  const records = gameState.organization.externalRecognitionHistory;
  const opportunities = gameState.organization.cooperationOpportunities;
  const partnerships = gameState.organization.partnerships;
  const reports = gameState.contests.reports;
  const reportsWithExternalImpact = reports.filter((report) => report.externalImpact !== null);
  if (records.length !== reportsWithExternalImpact.length) return false;
  if (opportunities.length !== reportsWithExternalImpact.filter((report) => report.externalImpact?.opportunityGenerated).length) return false;
  const recordsMatch = records.every((record) => {
    const instance = gameState.contests.instances.find((item) => item.id === record.contestInstanceId);
    const report = reports.find((item) => item.id === record.reportId);
    return instance !== undefined && report !== undefined &&
      instance.resultReportId === report.id && report.contestInstanceId === instance.id &&
      report.externalImpact !== null && report.externalImpact.recognitionValue === record.value &&
      record.definitionId === instance.definitionId && report.performance.status === record.outcome &&
      (report.problemSettingSnapshot?.qualityScore ?? null) === record.qualityScore &&
      (report.riskAssessment?.totalImpact ?? 0) === record.incidentImpact &&
      report.generatedAt === record.awardedAt && record.id === `external-recognition:${instance.id}`;
  });
  if (!recordsMatch) return false;
  if (partnerships.length !== opportunities.filter((item) => item.status === 'established').length) return false;
  const opportunitiesMatch = opportunities.every((opportunity) => {
    const record = records.find((item) => item.id === opportunity.recognitionRecordId);
    const report = reports.find((item) => item.id === opportunity.reportId);
    const partnership = partnerships.find((item) => item.opportunityId === opportunity.id);
    const sourceMatches = record !== undefined && report !== undefined &&
      record.contestInstanceId === opportunity.contestInstanceId && record.reportId === opportunity.reportId &&
      opportunity.recognitionValue === record.value && report.externalImpact?.opportunityGenerated === true &&
      opportunity.createdAt === report.generatedAt && opportunity.id === `cooperation-opportunity:${opportunity.contestInstanceId}`;
    if (!sourceMatches) return false;
    if (opportunity.status !== 'established') return partnership === undefined;
    return partnership !== undefined &&
      partnership.id === `partnership:${opportunity.id}` &&
      partnership.recognitionRecordId === opportunity.recognitionRecordId &&
      partnership.contestInstanceId === opportunity.contestInstanceId &&
      partnership.reportId === opportunity.reportId &&
      partnership.category === opportunity.category &&
      partnership.formedAt === opportunity.resolvedAt &&
      partnership.status === 'active';
  });
  const partnershipsMatch = partnerships.every((partnership) => {
    const opportunity = opportunities.find((item) => item.id === partnership.opportunityId);
    return opportunity !== undefined && opportunity.status === 'established' &&
      partnership.id === `partnership:${opportunity.id}`;
  });
  return opportunitiesMatch && partnershipsMatch;
};

const hasConsistentFinance = (gameState: GameState): boolean =>
  gameState.finance.transactions.every((transaction) => {
    if ('kind' in transaction && transaction.kind === 'contest-settlement') {
      const report = gameState.contests.reports.find((item) => item.id === transaction.reportId);
      const instance = gameState.contests.instances.find((item) => item.id === transaction.contestInstanceId);
      return report !== undefined && instance !== undefined &&
        transaction.id === `contest-settlement:${report.id}` &&
        report.financialSettlementId === transaction.id &&
        report.contestInstanceId === instance.id &&
        Date.parse(transaction.occurredAt) >= Date.parse(report.generatedAt) &&
        instance.resultReportId === report.id;
    }
    if ('kind' in transaction && transaction.kind === 'resource-maintenance') {
      const assessment = gameState.resources.maintenanceAssessments.find((item) => item.id === transaction.assessmentId);
      return assessment !== undefined && assessment.transactionId === transaction.id &&
        assessment.year === transaction.year && assessment.month === transaction.month &&
        assessment.paidAmount === transaction.amount && assessment.assessedAt === transaction.occurredAt;
    }
    const partnership = gameState.organization.partnerships.find((item) => item.id === transaction.partnershipId);
    if (!partnership || partnership.status !== 'active' || Date.parse(transaction.occurredAt) < Date.parse(partnership.formedAt)) return false;
    const opportunity = gameState.organization.cooperationOpportunities.find((item) => item.id === partnership.opportunityId);
    const recognition = gameState.organization.externalRecognitionHistory.find((item) => item.id === partnership.recognitionRecordId);
    const report = gameState.contests.reports.find((item) => item.id === partnership.reportId);
    const instance = gameState.contests.instances.find((item) => item.id === partnership.contestInstanceId);
    return opportunity !== undefined && opportunity.status === 'established' &&
      opportunity.resolvedAt === partnership.formedAt && opportunity.recognitionRecordId === partnership.recognitionRecordId &&
      opportunity.contestInstanceId === partnership.contestInstanceId && opportunity.reportId === partnership.reportId &&
      recognition !== undefined && recognition.contestInstanceId === partnership.contestInstanceId &&
      recognition.reportId === partnership.reportId && report !== undefined &&
      report.contestInstanceId === partnership.contestInstanceId && report.id === partnership.reportId &&
      instance !== undefined && instance.resultReportId === report.id;
  }) &&
  gameState.contests.reports.every((report) => report.financialSettlementId === null
    ? !gameState.finance.transactions.some((transaction) => 'kind' in transaction && transaction.kind === 'contest-settlement' && transaction.reportId === report.id)
    : gameState.finance.transactions.some((transaction) => 'kind' in transaction && transaction.kind === 'contest-settlement' &&
        transaction.id === report.financialSettlementId && transaction.reportId === report.id && transaction.contestInstanceId === report.contestInstanceId)) &&
  gameState.resources.maintenanceAssessments.every((assessment) => assessment.transactionId === null
    ? !gameState.finance.transactions.some((transaction) => 'kind' in transaction && transaction.kind === 'resource-maintenance' && transaction.assessmentId === assessment.id)
    : gameState.finance.transactions.some((transaction) => 'kind' in transaction && transaction.kind === 'resource-maintenance' &&
        transaction.id === assessment.transactionId && transaction.assessmentId === assessment.id &&
        transaction.amount === assessment.paidAmount && transaction.occurredAt === assessment.assessedAt));

const hasConsistentPersonnelStaffing = (gameState: GameState): boolean => {
  const personnelIds = new Set(gameState.organization.personnel.map((person) => person.id));
  const rolesByPersonnel = new Map(gameState.organization.personnelContestRoleProfiles.map((profile) => [profile.personnelId, new Set(profile.roles)] as const));
  const loads = new Map<string, number>();
  for (const instance of gameState.contests.instances) {
    for (const assignment of instance.staffingAssignments) {
      if (!personnelIds.has(assignment.personnelId)) return false;
      if (instance.status !== 'planned') continue;
      if (!rolesByPersonnel.get(assignment.personnelId)?.has(assignment.role)) return false;
      const key = `${assignment.personnelId}:${instance.scheduledAt.year}-${instance.scheduledAt.month}`;
      const nextLoad = (loads.get(key) ?? 0) + assignment.units;
      if (!Number.isSafeInteger(nextLoad)) return false;
      loads.set(key, nextLoad);
    }
  }
  for (const [key, load] of loads) {
    const separator = key.lastIndexOf(':');
    const personnelId = key.slice(0, separator);
    const [yearText, monthText] = key.slice(separator + 1).split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    if (!Number.isSafeInteger(year) || !Number.isSafeInteger(month)) return false;
    const capacity = getPersonnelCapacityForMonth(gameState.organization, { year, month })
      .members.find((member) => member.personnelId === personnelId)?.capacityUnits ?? 0;
    if (load > capacity) return false;
  }
  return true;
};

const hasConsistentParticipantRegistrations = (gameState: GameState): boolean =>
  gameState.participants.registrations.every((registration) => {
    const contest = gameState.contests.instances.find((item) => item.id === registration.contestInstanceId);
    return contest !== undefined && contest.definitionId === 'noip' &&
      contest.seasonStartYear === registration.seasonStartYear &&
      Date.parse(registration.registeredAt) < Date.UTC(contest.scheduledAt.year, contest.scheduledAt.month - 1, 1);
  }) &&
  gameState.participants.provincialRegistrations.every((registration) => {
    const contest = gameState.contests.instances.find((item) => item.id === registration.contestInstanceId);
    const provinceId = contest?.definitionId.startsWith('provincial-selection-')
      ? contest.definitionId.slice('provincial-selection-'.length)
      : null;
    return contest !== undefined && provinceId === registration.provinceId &&
      gameState.resources.regional.provinces.some((province) => province.id === registration.provinceId) &&
      contest.seasonStartYear === registration.seasonStartYear &&
      Date.parse(registration.registeredAt) < Date.UTC(contest.scheduledAt.year, contest.scheduledAt.month - 1, 1);
  }) &&
  gameState.participants.results.every((result) => {
    if (result.contestInstanceId === null) return true;
    const contest = gameState.contests.instances.find((item) => item.id === result.contestInstanceId);
    if (result.registrationId === null || !contest ||
        (contest.status !== 'completed' && contest.status !== 'degraded') ||
        !contest.resultReportId || contest.seasonStartYear !== result.seasonStartYear) return false;
    if (result.competitionStage.startsWith('csp-') && contest.definitionId !== result.competitionStage) return false;
    if (result.competitionStage === 'provincial-selection' &&
        (!contest.definitionId.startsWith('provincial-selection-') ||
          !gameState.participants.provincialRegistrations.some((registration) =>
            registration.id === result.registrationId &&
            registration.contestInstanceId === contest.id &&
            registration.participantId === result.participantId))) return false;
    if (!result.competitionStage.startsWith('csp-') && result.competitionStage !== 'provincial-selection') return false;
    const report = gameState.contests.reports.find((item) => item.id === contest.resultReportId);
    return report !== undefined && Date.parse(result.recordedAt) >= Date.parse(report.generatedAt);
  });

export const hasConsistentSiteReadinessSnapshots = (gameState: GameState): boolean =>
  gameState.contests.reports.every((report) => {
    const snapshots = report.siteReadinessSnapshot;
    if (snapshots.length === 0) return true;
    const assignments = gameState.resources.regional.contestAssignments.filter((item) => item.contestInstanceId === report.contestInstanceId);
    const contest = gameState.contests.instances.find((item) => item.id === report.contestInstanceId);
    if (!contest || snapshots.length !== assignments.length) return false;
    return snapshots.every((snapshot) => {
      const assignment = assignments.find((item) => item.id === snapshot.assignmentId);
      if (!assignment) return false;
      const assignedStaffingUnits = contest.staffingAssignments.filter((item) => item.examSiteId === assignment.examSiteId).reduce((sum, item) => sum + item.units, 0);
      return snapshot.examSiteId === assignment.examSiteId &&
        snapshot.provinceId === assignment.provinceId && snapshot.provinceName === assignment.provinceName &&
        snapshot.cityId === assignment.cityId && snapshot.cityName === assignment.cityName &&
        snapshot.hostSchoolName === assignment.hostSchoolName && snapshot.role === assignment.role &&
        snapshot.supportedStage === assignment.supportedStage &&
        snapshot.expectedParticipants === assignment.expectedParticipants &&
        snapshot.allocatedCapacity === assignment.allocatedCapacity &&
        snapshot.siteCapacitySnapshot === assignment.siteCapacitySnapshot &&
        snapshot.siteAvailableCapacitySnapshot === assignment.siteAvailableCapacitySnapshot &&
        snapshot.siteOperationalConditionSnapshot === assignment.siteOperationalConditionSnapshot &&
        snapshot.staffingReadinessSnapshot === assignment.staffingReadinessSnapshot &&
        snapshot.partnershipStatusSnapshot === assignment.partnershipStatusSnapshot &&
        snapshot.networkReliabilitySnapshot === assignment.networkReliabilitySnapshot &&
        snapshot.equipmentReliabilitySnapshot === assignment.equipmentReliabilitySnapshot &&
        snapshot.staffingCoverage.requiredUnits === assignment.requiredStaffingUnits &&
        snapshot.staffingCoverage.assignedUnits === assignedStaffingUnits &&
        snapshot.equipmentCoverage.requiredUnits === assignment.requiredEquipmentUnits &&
        snapshot.venueCoverage.requiredUnits === assignment.requiredVenueUnits;
    });
  });

const isValidGameState = (value: unknown): value is GameState => {
  if (
    !isPlainRecord(value) ||
    !hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization', 'competition', 'contests', 'rng', 'events', 'tutorial', 'participants', 'nationalTeam']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline) ||
    !isValidFinanceState(value.finance) ||
    !isValidContestState(value.contests) ||
    !isValidOrganizationState(value.organization) ||
    !isValidResourceState(value.resources, value.contests, value.organization, value.time as GameTime) ||
    !isValidCompetitionState(value.competition) ||
    !isValidEventState(value.events) ||
    !isValidTutorialState(value.tutorial) ||
    !isValidParticipantState(value.participants) ||
    !isValidNationalTeamState(value.nationalTeam)
  ) {
    return false;
  }

  const gameState = value as unknown as GameState;
  const resolution = gameState.timeline.resolution;
  const timelineMatchesGameTime =
    resolution === null ||
    (resolution.targetTime.year === gameState.time.year &&
      resolution.targetTime.month === gameState.time.month);
  const activeEvent = gameState.events.activeEventId === null
    ? null
    : gameState.events.instances.find((event) => event.id === gameState.events.activeEventId) ?? null;
  const pendingEventDecision = resolution?.pendingDecision;
  const pendingEventResponse = resolution?.decisionResponse;
  const eventDecisionConsistent = gameState.events.activeEventId === null || (
    activeEvent !== null && (
      (
        gameState.timeline.phase === 'awaiting-decision' &&
        pendingEventDecision !== null &&
        pendingEventDecision !== undefined &&
        pendingEventDecision.id === activeEvent.id &&
        pendingEventDecision.choices.length === activeEvent.choices.length &&
        pendingEventDecision.choices.every((choice) => activeEvent.choices.some((eventChoice) => eventChoice.id === choice.id))
      ) ||
      (
        gameState.timeline.phase === 'error-paused' &&
        pendingEventResponse !== null &&
        pendingEventResponse !== undefined &&
        pendingEventResponse.decisionId === activeEvent.id &&
        activeEvent.choices.some((choice) => choice.id === pendingEventResponse.choiceId)
      )
    )
  );

  return timelineMatchesGameTime &&
    eventDecisionConsistent &&
    hasConsistentProblemSettingTasks(gameState) &&
    hasConsistentContestTasks(gameState) &&
    hasConsistentParticipantRegistrations(gameState) &&
    hasConsistentNationalTeamState(gameState) &&
    hasConsistentOrganizationExperience(gameState) &&
    hasConsistentExternalInfluence(gameState) &&
    hasConsistentFinance(gameState) &&
    hasConsistentPersonnelStaffing(gameState) &&
    hasConsistentSiteReadinessSnapshots(gameState);
};

const isValidSaveEnvelope = (value: unknown, version: number): value is Record<string, unknown> =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['schemaVersion', 'savedAt', 'gameState']) &&
  value.schemaVersion === version &&
  isIsoDate(value.savedAt);

const isValidSaveFileV1 = (value: unknown): value is {
  readonly schemaVersion: 1;
  readonly savedAt: string;
  readonly gameState: {
    readonly meta: GameState['meta'];
    readonly time: GameState['time'];
    readonly association: GameState['association'];
    readonly rng: GameState['rng'];
  };
} => isValidSaveEnvelope(value, 1) && isValidGameStateV1(value.gameState);

const isValidSaveFileV2 = (value: unknown): value is {
  readonly schemaVersion: 2;
  readonly savedAt: string;
  readonly gameState: Omit<GameState, 'organization' | 'competition' | 'contests'>;
} => isValidSaveEnvelope(value, 2) && isValidGameStateV2(value.gameState);

const isValidSaveFileV3 = (value: unknown): value is {
  readonly schemaVersion: 3;
  readonly savedAt: string;
  readonly gameState: Omit<GameState, 'contests'>;
} => isValidSaveEnvelope(value, 3) && isValidGameStateV3(value.gameState);

const isValidSaveFileV4 = (value: unknown): value is {
  readonly schemaVersion: 4;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 4) && isValidGameStateV4((value as { gameState: unknown }).gameState);

const isValidSaveFileV5 = (value: unknown): value is {
  readonly schemaVersion: 5;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 5) && isValidGameStateV5((value as { gameState: unknown }).gameState);

const isValidSaveFileV6 = (value: unknown): value is {
  readonly schemaVersion: 6;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 6) && isValidGameStateV6((value as { gameState: unknown }).gameState);

const isValidSaveFileV7 = (value: unknown): value is {
  readonly schemaVersion: 7;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 7) && isValidGameStateV7((value as { gameState: unknown }).gameState);

const isValidSaveFileV8 = (value: unknown): value is {
  readonly schemaVersion: 8;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 8) && isValidGameStateV8((value as { gameState: unknown }).gameState);

const isValidSaveFileV9 = (value: unknown): value is {
  readonly schemaVersion: 9;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 9) && isValidGameStateV9((value as { gameState: unknown }).gameState);

const isValidSaveFileV10 = (value: unknown): value is {
  readonly schemaVersion: 10;
  readonly savedAt: string;
  readonly gameState: Record<string, unknown>;
} => isValidSaveEnvelope(value, 10) && isValidGameStateV10((value as { gameState: unknown }).gameState);

const isValidSaveFileV11 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 11) &&
  isValidGameStateV11((value as { gameState: Record<string, unknown> }).gameState);

const isValidSaveFileV12 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 12) &&
  isValidGameStateV12((value as { gameState: Record<string, unknown> }).gameState);

const isValidSaveFileV13 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 13) &&
  isValidGameStateV13((value as { gameState: Record<string, unknown> }).gameState);

const isValidSaveFileV14 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 14) &&
  isValidGameStateV14((value as { gameState: unknown }).gameState);

const isValidSaveFileV15 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 15) &&
  isValidGameStateV15((value as { gameState: unknown }).gameState);

const isValidSaveFileV16 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 16) &&
  isValidGameStateV16((value as { gameState: unknown }).gameState);

const isValidSaveFileV17 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 17) &&
  isValidGameStateV17((value as { gameState: unknown }).gameState);

const isValidSaveFileV18 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 18) &&
  isValidGameStateV18((value as { gameState: unknown }).gameState);

const isValidSaveFileV19 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 19) &&
  isValidGameStateV19((value as { gameState: unknown }).gameState);

const isValidSaveFileV20 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 20) &&
  isValidGameStateV20((value as { gameState: unknown }).gameState);

const upgradeV20GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  events: createInitialEventState(),
});

const isValidGameStateV21 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, ['meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization', 'competition', 'contests', 'rng', 'events']) &&
  hasLegacyMigrationShape({ ...value, tutorial: createLegacyTutorialState(), participants: createInitialParticipantState() });

const isValidSaveFileV21 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 21) &&
  isValidGameStateV21((value as { gameState: unknown }).gameState);

const upgradeV21GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  tutorial: createLegacyTutorialState(),
});

const isValidGameStateV22 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, [
    'meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization',
    'competition', 'contests', 'rng', 'events', 'tutorial',
  ]) &&
  hasLegacyMigrationShape({ ...value, participants: createInitialParticipantState() });

const isValidSaveFileV22 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 22) &&
  isValidGameStateV22((value as { gameState: unknown }).gameState);

const upgradeV22GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  participants: { participants: [], results: [] },
});

const isValidGameStateV23 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, [
    'meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization',
    'competition', 'contests', 'rng', 'events', 'tutorial', 'participants',
  ]) &&
  isPlainRecord(value.participants) &&
  Array.isArray(value.participants.participants) &&
  value.participants.participants.every((participant) => isPlainRecord(participant) && !Object.hasOwn(participant, 'provinceId')) &&
  !Object.hasOwn(value.participants, 'provincialRegistrations') &&
  !Object.hasOwn(value.participants, 'registrations') &&
  !Object.hasOwn(value.participants, 'stageRegistrations') &&
  Array.isArray(value.participants.results) &&
  value.participants.results.every((result) => isPlainRecord(result) && !Object.hasOwn(result, 'registrationId')) &&
  hasLegacyMigrationShape({
    ...value,
    participants: {
      ...value.participants,
      participants: (value.participants.participants as Record<string, unknown>[]).map((participant) => ({ ...participant, provinceId: null })),
      results: value.participants.results.map((result) => ({ ...result, registrationId: null, contestInstanceId: null })),
      registrations: [],
      stageRegistrations: [],
      provincialRegistrations: [],
    },
  });

const isValidSaveFileV23 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 23) &&
  isValidGameStateV23((value as { gameState: unknown }).gameState);

const upgradeV23GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  participants: {
    ...(value.participants as Record<string, unknown>),
    registrations: [],
  },
});

const isValidGameStateV24 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, [
    'meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization',
    'competition', 'contests', 'rng', 'events', 'tutorial', 'participants',
  ]) &&
  isPlainRecord(value.participants) &&
  Array.isArray(value.participants.participants) &&
  value.participants.participants.every((participant) => isPlainRecord(participant) && !Object.hasOwn(participant, 'provinceId')) &&
  !Object.hasOwn(value.participants, 'provincialRegistrations') &&
  hasExactKeys(value.participants, ['participants', 'results', 'registrations']) &&
  Array.isArray(value.participants.results) &&
  value.participants.results.every((result) => isPlainRecord(result) && !Object.hasOwn(result, 'registrationId')) &&
  hasLegacyMigrationShape({
    ...value,
    participants: {
      ...value.participants,
      participants: (value.participants.participants as Record<string, unknown>[]).map((participant) => ({ ...participant, provinceId: null })),
      results: value.participants.results.map((result) => ({ ...result, registrationId: null, contestInstanceId: null })),
      stageRegistrations: [],
      provincialRegistrations: [],
    },
  });

const isValidSaveFileV24 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 24) &&
  isValidGameStateV24((value as { gameState: unknown }).gameState);

const upgradeV24GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const participants = value.participants as Record<string, unknown>;
  const results = participants.results as Record<string, unknown>[];
  return {
    ...value,
    participants: {
      ...participants,
      results: results.map((result) => ({ ...result, registrationId: null })),
      stageRegistrations: [],
    },
  };
};

const isValidGameStateV25 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, [
    'meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization',
    'competition', 'contests', 'rng', 'events', 'tutorial', 'participants',
  ]) &&
  isPlainRecord(value.participants) &&
  Array.isArray(value.participants.participants) &&
  value.participants.participants.every((participant) => isPlainRecord(participant) && !Object.hasOwn(participant, 'provinceId')) &&
  !Object.hasOwn(value.participants, 'provincialRegistrations') &&
  hasExactKeys(value.participants, ['participants', 'results', 'registrations', 'stageRegistrations']) &&
  Array.isArray(value.participants.results) &&
  value.participants.results.every((result) => isPlainRecord(result) && !Object.hasOwn(result, 'contestInstanceId')) &&
  hasLegacyMigrationShape({
    ...value,
    participants: {
      ...value.participants,
      participants: (value.participants.participants as Record<string, unknown>[]).map((participant) => ({ ...participant, provinceId: null })),
      results: value.participants.results.map((result) => ({ ...result, contestInstanceId: null })),
      provincialRegistrations: [],
    },
  });

const isValidSaveFileV25 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 25) &&
  isValidGameStateV25((value as { gameState: unknown }).gameState);

const upgradeV25GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const participants = value.participants as Record<string, unknown>;
  const results = participants.results as Record<string, unknown>[];
  return {
    ...value,
    participants: {
      ...participants,
      results: results.map((result) => ({ ...result, contestInstanceId: null })),
    },
  };
};

const isValidGameStateV26 = (value: unknown): boolean => {
  if (!isPlainRecord(value) ||
      !hasExactGameStateKeys(value, [
        'meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization',
        'competition', 'contests', 'rng', 'events', 'tutorial', 'participants',
      ]) ||
      !isPlainRecord(value.resources) ||
      !hasExactKeys(value.resources, ['personnelSupplyMode', 'pools', 'reservations', 'capacityOverrides', 'maintenanceAssessments']) ||
      !isPlainRecord(value.participants) || !Array.isArray(value.participants.participants) ||
      value.participants.participants.some((participant) => !isPlainRecord(participant) || Object.hasOwn(participant, 'provinceId')) ||
      Object.hasOwn(value.participants, 'provincialRegistrations')) return false;
  const resources = value.resources as Record<string, unknown>;
  const participants = value.participants as Record<string, unknown>;
  const legacyState = {
    ...value,
    resources: { ...resources, regional: { provinces: [], examSites: [], contestAssignments: [] } },
    participants: {
      ...participants,
      participants: (participants.participants as Record<string, unknown>[]).map((participant) => ({ ...participant, provinceId: null })),
      provincialRegistrations: [],
    },
    nationalTeam: createInitialNationalTeamState(),
  };
  return hasMigrationCoreShape(upgradeV31GameState(upgradeV30GameState(upgradeV29GameState(legacyState))));
};

const isValidSaveFileV26 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 26) &&
  isValidGameStateV26((value as { gameState: unknown }).gameState);

const upgradeV26GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  resources: {
    ...(value.resources as Record<string, unknown>),
    regional: { provinces: [], examSites: [], contestAssignments: [] },
  },
});


const isValidGameStateV27 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.participants) ||
      !hasExactKeys(value.participants, ['participants', 'results', 'registrations', 'stageRegistrations']) ||
      !Array.isArray(value.participants.participants) ||
      value.participants.participants.some((participant) => !isPlainRecord(participant) || Object.hasOwn(participant, 'provinceId')) ||
      Object.hasOwn(value.participants, 'provincialRegistrations')) return false;
  const participants = value.participants as Record<string, unknown>;
  const legacyState = {
    ...value,
    participants: {
      ...participants,
      participants: (participants.participants as Record<string, unknown>[]).map((participant) => ({ ...participant, provinceId: null })),
      provincialRegistrations: [],
    },
    nationalTeam: createInitialNationalTeamState(),
  };
  return hasMigrationCoreShape(upgradeV31GameState(upgradeV30GameState(upgradeV29GameState(legacyState))));
};

const isValidSaveFileV27 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 27) &&
  isValidGameStateV27((value as { gameState: unknown }).gameState);

const upgradeV27GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const participants = value.participants as Record<string, unknown>;
  return {
    ...value,
    participants: {
      ...participants,
      participants: (participants.participants as Record<string, unknown>[]).map((participant) => ({ ...participant, provinceId: null })),
      provincialRegistrations: [],
    },
  };
};

const isValidGameStateV28 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactGameStateKeys(value, [
    'meta', 'time', 'timeline', 'association', 'finance', 'resources', 'organization',
    'competition', 'contests', 'rng', 'events', 'tutorial', 'participants',
  ]) &&
  hasMigrationCoreShape(upgradeV31GameState(upgradeV30GameState(upgradeV29GameState({ ...value, nationalTeam: createInitialNationalTeamState() }))));

const isValidSaveFileV28 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 28) &&
  isValidGameStateV28((value as { gameState: unknown }).gameState);

const upgradeV28GameState = (value: Record<string, unknown>): Record<string, unknown> => ({
  ...value,
  nationalTeam: createInitialNationalTeamState(),
});


const upgradeV29GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const resources = value.resources as Record<string, unknown>;
  const regional = resources.regional as Record<string, unknown>;
  const sites = regional.examSites as Record<string, unknown>[];
  const assignments = regional.contestAssignments as Record<string, unknown>[];
  return {
    ...value,
    resources: {
      ...resources,
      regional: {
        ...regional,
        siteOperations: sites.map((site) => ({
          siteId: site.id,
          condition: 'unassessed',
          availableCapacity: site.operationalCapacity,
          staffingReadiness: 'unknown',
          note: '',
          updatedAt: site.updatedAt,
        })),
        partnerships: [],
        operationHistory: [],
        contestAssignments: assignments.map((assignment) => ({
          ...assignment,
          siteAvailableCapacitySnapshot: assignment.siteCapacitySnapshot,
          siteOperationalConditionSnapshot: 'unassessed',
          staffingReadinessSnapshot: 'unknown',
          partnershipStatusSnapshot: 'unconfirmed',
        })),
      },
    },
  };
};

const upgradeV30GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const contests = value.contests as Record<string, unknown>;
  const resources = value.resources as Record<string, unknown>;
  const regional = resources.regional as Record<string, unknown>;
  return {
    ...value,
    contests: {
      ...contests,
      instances: (contests.instances as Record<string, unknown>[]).map((instance) => ({
        ...instance,
        staffingAssignments: (instance.staffingAssignments as Record<string, unknown>[]).map((assignment) => ({
          ...assignment,
          examSiteId: null,
        })),
      })),
    },
    resources: {
      ...resources,
      regional: {
        ...regional,
        contestAssignments: (regional.contestAssignments as Record<string, unknown>[]).map((assignment) => ({
          ...assignment,
          requiredStaffingUnits: 0,
        })),
      },
    },
  };
};

const upgradeV31GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const resources = value.resources as Record<string, unknown>;
  const regional = resources.regional as Record<string, unknown>;
  const contests = value.contests as Record<string, unknown>;
  return {
    ...value,
    contests: {
      ...contests,
      instances: (contests.instances as Record<string, unknown>[]).map((instance) => ({
        ...instance,
        staffingAssignments: instance.staffingAssignments,
      })),
    },
    resources: {
      ...resources,
      siteAllocations: [],
      siteAllocationHistory: [],
      reservations: (resources.reservations as Record<string, unknown>[]).map((reservation) => ({ ...reservation, examSiteId: null })),
      maintenanceAssessments: (resources.maintenanceAssessments as Record<string, unknown>[]).map((assessment) => ({ ...assessment, siteBreakdown: [] })),
      regional: {
        ...regional,
        contestAssignments: (regional.contestAssignments as Record<string, unknown>[]).map((assignment) => ({
          ...assignment, requiredEquipmentUnits: 0, requiredVenueUnits: 0,
        })),
      },
    },
  };
};

const upgradeV32GameState = (value: Record<string, unknown>): Record<string, unknown> => {
  const contests = value.contests as Record<string, unknown>;
  return {
    ...value,
    contests: {
      ...contests,
      reports: (contests.reports as Record<string, unknown>[]).map((report) => ({
        ...report,
        siteReadinessSnapshot: [],
      })),
    },
  };
};

const isValidGameStateV32 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.contests) || !Array.isArray(value.contests.reports) ||
      (value.contests.reports as unknown[]).some((report) => !isPlainRecord(report) || Object.hasOwn(report, 'siteReadinessSnapshot'))) return false;
  return hasMigrationCoreShape(value);
};

const isValidSaveFileV32 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 32) &&
  isValidGameStateV32((value as { gameState: unknown }).gameState);

const isValidGameStateV31 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.resources) ||
      Object.hasOwn(value.resources, 'siteAllocations') || Object.hasOwn(value.resources, 'siteAllocationHistory') ||
      !Array.isArray(value.resources.reservations) ||
      (value.resources.reservations as unknown[]).some((item) => !isPlainRecord(item) || Object.hasOwn(item, 'examSiteId')) ||
      !Array.isArray(value.resources.maintenanceAssessments) ||
      (value.resources.maintenanceAssessments as unknown[]).some((item) => !isPlainRecord(item) || Object.hasOwn(item, 'siteBreakdown')) ||
      !isPlainRecord(value.resources.regional) ||
      !Array.isArray(value.resources.regional.contestAssignments) ||
      (value.resources.regional.contestAssignments as unknown[]).some((item) => !isPlainRecord(item) || Object.hasOwn(item, 'requiredEquipmentUnits') || Object.hasOwn(item, 'requiredVenueUnits'))) return false;
  return hasMigrationCoreShape(upgradeV31GameState(value));
};

const isValidSaveFileV31 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 31) &&
  isValidGameStateV31((value as { gameState: unknown }).gameState);

const isValidGameStateV30 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.resources) ||
      !isPlainRecord(value.resources.regional) ||
      !hasExactKeys(value.resources.regional, ['provinces', 'examSites', 'contestAssignments', 'siteOperations', 'partnerships', 'operationHistory']) ||
      !Array.isArray(value.resources.regional.contestAssignments) ||
      (value.resources.regional.contestAssignments as unknown[]).some((assignment) => !isPlainRecord(assignment) || Object.hasOwn(assignment, 'requiredStaffingUnits')) ||
      !isPlainRecord(value.contests) || !Array.isArray(value.contests.instances) ||
      (value.contests.instances as unknown[]).some((instance) => !isPlainRecord(instance) || !Array.isArray(instance.staffingAssignments) ||
        (instance.staffingAssignments as unknown[]).some((assignment) => !isPlainRecord(assignment) || Object.hasOwn(assignment, 'examSiteId')))) return false;
  return hasMigrationCoreShape(upgradeV31GameState(upgradeV30GameState(value)));
};

const isValidSaveFileV30 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 30) &&
  isValidGameStateV30((value as { gameState: unknown }).gameState);

const isValidGameStateV29 = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !isPlainRecord(value.resources) ||
      !isPlainRecord(value.resources.regional) ||
      !hasExactKeys(value.resources.regional, ['provinces', 'examSites', 'contestAssignments'])) return false;
  return hasMigrationCoreShape(upgradeV31GameState(upgradeV30GameState(upgradeV29GameState(value))));
};

const isValidSaveFileV29 = (value: unknown): boolean =>
  isValidSaveEnvelope(value, 29) &&
  isValidGameStateV29((value as { gameState: unknown }).gameState);

export const isValidSaveFile = (value: unknown): value is SaveFile =>
  isValidSaveEnvelope(value, CURRENT_SAVE_SCHEMA_VERSION) && isValidGameState(value.gameState);

export const createSaveFile = (gameState: GameState, savedAt: string): Result<SaveFile, SaveError> => {
  const candidate: SaveFile = {
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    savedAt,
    gameState,
  };

  if (!isValidSaveFile(candidate)) {
    return err({ code: 'invalid-save', message: 'Game state or save timestamp is invalid.' });
  }

  return ok(candidate);
};

/**
 * Ordered migrations:
 * v1 adds the monthly timeline; v2 adds organization and problem-setting roots;
 * v3 adds the contest root; v6 adds external influence; v7 adds opportunity decisions;
 * v8 adds negotiation outcomes and partnership history without inventing past agreements;
 * v9 adds an empty finance ledger without inventing historical cash flows;
 * v10 adds report-to-finance settlement references without inventing historical settlements;
 * v11 adds an empty non-cash resource ledger without inventing historical resources or reservations;
 * v12 adds resource requirement snapshots as empty arrays without inferring historical contest demand;
 * v13 adds an empty monthly resource-capacity override list without inferring historical supply;
 * v14 adds zero-capacity personnel service profiles without inferring historical operational ability;
 * v15 adds personnel service profiles; v16 adds personnel supply source mode;
 * v17 adds contest demand rules and participation facts, marking historical counts unavailable;
 * v18 adds empty personnel role profiles and contest staffing lists without inferring historical assignments;
 * v19 adds contest operating-cost rules and marks pre-existing resource usage as historically unavailable;
 * v20 adds equipment/venue maintenance rates and an empty assessment history without inventing past charges;
 * v21 adds an empty event state without inventing historical notifications or decisions;
 * v22 adds per-save onboarding state and suppresses automatic onboarding for existing saves;
 * v23 adds an empty participant registry without inventing historical identities or results;
 * v24 adds the NOIP instance registration ledger; v25 adds CSP-J/S stage registration and provenance; v26 adds an empty provincial organization and exam-site network without inferring historical sites or assignments; v28 adds nullable participant province assignments and an empty provincial-selection registration ledger without inferring historical provinces or registrations; v29 adds an empty national-team workflow state without inventing historical nominations, training or IOI results. v30 adds per-site operational status, partnership records and frozen execution readiness fields; legacy sites are marked unassessed and no historical partnerships or maintenance events are invented; v31 adds optional site scope to personnel assignments and explicit per-site staffing targets, leaving legacy assignments contest-wide and legacy targets at zero; v32 adds explicit equipment/venue pool-to-site allocations, allocation change history, site-scoped reservations and site-level maintenance attribution snapshots without inventing historical site links; v33 adds frozen per-site readiness snapshots to new contest reports, while historical reports receive empty snapshots.
 */
export const migrateSaveFile = (value: unknown): Result<SaveFile, SaveError> => {
  if (!isPlainRecord(value) || typeof value.schemaVersion !== 'number') {
    return err({ code: 'invalid-save', message: 'Save data has no valid schema version.' });
  }

  let current: unknown = value;

  if (isPlainRecord(current) && current.schemaVersion === 1) {
    if (!isValidSaveFileV1(current)) {
      return err({ code: 'invalid-save', message: 'Version 1 save data does not match its schema.' });
    }

    current = {
      schemaVersion: 2,
      savedAt: current.savedAt,
      gameState: {
        ...current.gameState,
        timeline: createInitialTimeEngineState(),
      },
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 2) {
    if (!isValidSaveFileV2(current)) {
      return err({ code: 'invalid-save', message: 'Version 2 save data does not match its schema.' });
    }

    current = {
      schemaVersion: 3,
      savedAt: current.savedAt,
      gameState: {
        ...current.gameState,
        organization: { personnel: [] },
        competition: createInitialCompetitionState(),
      },
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 3) {
    if (!isValidSaveFileV3(current)) {
      return err({ code: 'invalid-save', message: 'Version 3 save data does not match its schema.' });
    }

    current = {
      schemaVersion: 4,
      savedAt: current.savedAt,
      gameState: {
        ...current.gameState,
        contests: createInitialContestState(),
      },
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 4) {
    if (!isValidSaveFileV4(current)) {
      return err({ code: 'invalid-save', message: 'Version 4 save data does not match its schema.' });
    }
    const legacyState = current.gameState as unknown as GameState;
    const legacyContests = legacyState.contests;
    current = {
      schemaVersion: 5,
      savedAt: current.savedAt,
      gameState: {
        ...legacyState,
        organization: {
          personnel: legacyState.organization.personnel,
          experienceUnits: 0,
          experienceHistory: [],
        },
        contests: {
          instances: legacyContests.instances.map((instance) => ({
            ...instance,
            definitionSnapshot: {
              ...instance.definitionSnapshot,
              riskRules: {
                probabilityBySeverity: { low: 0.08, medium: 0.2, high: 0.4 },
                verifiedMultiplier: 0.65, skippedMultiplier: 1,
                impactBySeverity: { low: 1, medium: 3, high: 6 },
              },
              experienceRules: {
                baseUnits: 4, scale: 3, scaleWeight: 2, complexityWeight: 3,
                qualityWeight: 5, completedMultiplier: 1, degradedMultiplier: 0.75,
              },
            },
          })),
          reports: legacyContests.reports.map((report) => ({
            ...report, riskAssessment: null, experienceImpact: null,
          })),
        },
      },
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 5) {
    if (!isValidSaveFileV5(current)) {
      return err({ code: 'invalid-save', message: 'Version 5 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 6,
      savedAt: current.savedAt,
      gameState: upgradeV5GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 6) {
    if (!isValidSaveFileV6(current)) {
      return err({ code: 'invalid-save', message: 'Version 6 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 7,
      savedAt: current.savedAt,
      gameState: upgradeV6GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 7) {
    if (!isValidSaveFileV7(current)) {
      return err({ code: 'invalid-save', message: 'Version 7 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 8,
      savedAt: current.savedAt,
      gameState: upgradeV7GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 8) {
    if (!isValidSaveFileV8(current)) {
      return err({ code: 'invalid-save', message: 'Version 8 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 9,
      savedAt: current.savedAt,
      gameState: upgradeV8GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 9) {
    if (!isValidSaveFileV9(current)) {
      return err({ code: 'invalid-save', message: 'Version 9 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 10,
      savedAt: current.savedAt,
      gameState: upgradeV9GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 10) {
    if (!isValidSaveFileV10(current)) {
      return err({ code: 'invalid-save', message: 'Version 10 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 11,
      savedAt: current.savedAt,
      gameState: upgradeV10GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 11) {
    if (!isValidSaveFileV11(current)) {
      return err({ code: 'invalid-save', message: 'Version 11 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 12,
      savedAt: current.savedAt,
      gameState: upgradeV11GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 12) {
    if (!isValidSaveFileV12(current)) {
      return err({ code: 'invalid-save', message: 'Version 12 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 13,
      savedAt: current.savedAt,
      gameState: upgradeV12GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 13) {
    if (!isValidSaveFileV13(current)) {
      return err({ code: 'invalid-save', message: 'Version 13 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 14,
      savedAt: current.savedAt,
      gameState: upgradeV13GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 14) {
    if (!isValidSaveFileV14(current)) {
      return err({ code: 'invalid-save', message: 'Version 14 save data does not match its schema.' });
    }
    current = {
      schemaVersion: 15,
      savedAt: current.savedAt,
      gameState: upgradeV14GameState(current.gameState as Record<string, unknown>),
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 15) {
    if (!isValidSaveFileV15(current)) return err({ code: 'invalid-save', message: 'Version 15 save data does not match its schema.' });
    current = { schemaVersion: 16, savedAt: current.savedAt, gameState: upgradeV15GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 16) {
    if (!isValidSaveFileV16(current)) return err({ code: 'invalid-save', message: 'Version 16 save data does not match its schema.' });
    current = { schemaVersion: 17, savedAt: current.savedAt, gameState: upgradeV16GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 17) {
    if (!isValidSaveFileV17(current)) return err({ code: 'invalid-save', message: 'Version 17 save data does not match its schema.' });
    current = { schemaVersion: 18, savedAt: current.savedAt, gameState: upgradeV17GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 18) {
    if (!isValidSaveFileV18(current)) return err({ code: 'invalid-save', message: 'Version 18 save data does not match its schema.' });
    current = { schemaVersion: 19, savedAt: current.savedAt, gameState: upgradeV18GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 19) {
    if (!isValidSaveFileV19(current)) return err({ code: 'invalid-save', message: 'Version 19 save data does not match its schema.' });
    current = { schemaVersion: 20, savedAt: current.savedAt, gameState: upgradeV19GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 20) {
    if (!isValidSaveFileV20(current)) return err({ code: 'invalid-save', message: 'Version 20 save data does not match its schema.' });
    current = { schemaVersion: 21, savedAt: current.savedAt, gameState: upgradeV20GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 21) {
    if (!isValidSaveFileV21(current)) return err({ code: 'invalid-save', message: 'Version 21 save data does not match its schema.' });
    current = { schemaVersion: 22, savedAt: current.savedAt, gameState: upgradeV21GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 22) {
    if (!isValidSaveFileV22(current)) return err({ code: 'invalid-save', message: 'Version 22 save data does not match its schema.' });
    current = { schemaVersion: 23, savedAt: current.savedAt, gameState: upgradeV22GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 23) {
    if (!isValidSaveFileV23(current)) return err({ code: 'invalid-save', message: 'Version 23 save data does not match its schema.' });
    current = { schemaVersion: 24, savedAt: current.savedAt, gameState: upgradeV23GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 24) {
    if (!isValidSaveFileV24(current)) return err({ code: 'invalid-save', message: 'Version 24 save data does not match its schema.' });
    current = { schemaVersion: 25, savedAt: current.savedAt, gameState: upgradeV24GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 25) {
    if (!isValidSaveFileV25(current)) return err({ code: 'invalid-save', message: 'Version 25 save data does not match its schema.' });
    current = { schemaVersion: 26, savedAt: current.savedAt, gameState: upgradeV25GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 26) {
    if (!isValidSaveFileV26(current)) return err({ code: 'invalid-save', message: 'Version 26 save data does not match its schema.' });
    current = { schemaVersion: 27, savedAt: current.savedAt, gameState: upgradeV26GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 27) {
    if (!isValidSaveFileV27(current)) return err({ code: 'invalid-save', message: 'Version 27 save data does not match its schema.' });
    current = { schemaVersion: 28, savedAt: current.savedAt, gameState: upgradeV27GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 28) {
    if (!isValidSaveFileV28(current)) return err({ code: 'invalid-save', message: 'Version 28 save data does not match its schema.' });
    current = { schemaVersion: 29, savedAt: current.savedAt, gameState: upgradeV28GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 29) {
    if (!isValidSaveFileV29(current)) return err({ code: 'invalid-save', message: 'Version 29 save data does not match its schema.' });
    current = { schemaVersion: 30, savedAt: current.savedAt, gameState: upgradeV29GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 30) {
    if (!isValidSaveFileV30(current)) return err({ code: 'invalid-save', message: 'Version 30 save data does not match its schema.' });
    current = { schemaVersion: 31, savedAt: current.savedAt, gameState: upgradeV30GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 31) {
    if (!isValidSaveFileV31(current)) return err({ code: 'invalid-save', message: 'Version 31 save data does not match its schema.' });
    current = { schemaVersion: 32, savedAt: current.savedAt, gameState: upgradeV31GameState(current.gameState as Record<string, unknown>) };
  }

  if (isPlainRecord(current) && current.schemaVersion === 32) {
    if (!isValidSaveFileV32(current)) return err({ code: 'invalid-save', message: 'Version 32 save data does not match its schema.' });
    current = { schemaVersion: 33, savedAt: current.savedAt, gameState: upgradeV32GameState(current.gameState as Record<string, unknown>) };
  }

  if (!isPlainRecord(current) || current.schemaVersion !== CURRENT_SAVE_SCHEMA_VERSION) {
    const version = isPlainRecord(current) ? current.schemaVersion : 'unknown';
    return err({
      code: 'unsupported-version',
      message: `Save schema version ${String(version)} is not supported.`,
    });
  }

  if (!isValidSaveFile(current)) {
    return err({ code: 'invalid-save', message: 'Save data does not match the current schema.' });
  }

  return ok(current);
};

export const serializeSaveFile = (saveFile: SaveFile): Result<string, SaveError> => {
  if (!isValidSaveFile(saveFile)) {
    return err({ code: 'invalid-save', message: 'Cannot serialize an invalid save file.' });
  }

  return ok(JSON.stringify(saveFile));
};

export const deserializeSaveFile = (serialized: string): Result<SaveFile, SaveError> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return err({ code: 'invalid-json', message: 'Save data is not valid JSON.' });
  }

  return migrateSaveFile(parsed);
};
