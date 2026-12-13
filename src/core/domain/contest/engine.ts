import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { nextFloat, type RngState } from '../shared/rng';
import { getCoreOiCalendar, getSeasonIdentity } from '../time/types';
import { addSystemScheduledTask } from '../time/schedule';
import type {
  ContestDefinition,
  ContestInstance,
  ContestInstanceInput,
  ContestPostmortemReport,
  ContestParticipationResult,
  ContestQualityAssessment,
  ContestRiskAssessment,
  ContestExperienceImpact,
  ContestExternalImpact,
  ContestOperatingCostRules,
  ContestResourceUsageAssessment,
  ContestStaffingAssignment,
  ProblemSettingSnapshot,
} from './types';
import { isValidContestDefinition, isValidContestDemandRules } from './validation';
import { resolveContestResourceReservations } from '../resources/engine';
import { getContestSitePlan } from '../resources/regional-engine';
import { getRegionalContestStage } from '../resources/regional-types';

export type ContestError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-definition'; readonly message: string }
  | { readonly code: 'invalid-instance'; readonly message: string }
  | { readonly code: 'duplicate-instance'; readonly message: string }
  | { readonly code: 'problem-setting-not-found'; readonly message: string }
  | { readonly code: 'problem-setting-mismatch'; readonly message: string }
  | { readonly code: 'problem-setting-not-started'; readonly message: string }
  | { readonly code: 'problem-setting-too-late'; readonly message: string }
  | { readonly code: 'calendar-entry-not-found'; readonly message: string }
  | { readonly code: 'invalid-instance-state'; readonly message: string }
  | { readonly code: 'instance-not-due'; readonly message: string }
  | { readonly code: 'schedule-error'; readonly message: string };

const monthIndex = (time: { readonly year: number; readonly month: number }): number =>
  time.year * 12 + time.month;

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const snapshotProblemSetting = (project: NonNullable<GameState['competition']['problemSettingProjects'][number]>): ProblemSettingSnapshot => {
  if (!project.result) throw new Error('A ready problem-setting project must contain a result.');
  return {
    projectId: project.id,
    qualityScore: project.result.qualityScore,
    difficultyDistribution: { ...project.result.difficultyDistribution },
    defects: project.result.defects.map((defect) => ({ ...defect })),
    verificationStatus: project.verificationStatus,
    resourceCostUnits: project.resourceCostUnits,
  };
};

const createQualityAssessment = (
  definition: ContestDefinition,
  snapshot: ProblemSettingSnapshot,
): ContestQualityAssessment => {
  const defectCounts = {
    latent: snapshot.defects.filter((defect) => defect.status === 'latent').length,
    discovered: snapshot.defects.filter((defect) => defect.status === 'discovered').length,
    fixed: snapshot.defects.filter((defect) => defect.status === 'fixed').length,
  };

  const dimensions = definition.evaluationDimensions.map((dimension) => {
    switch (dimension.source) {
      case 'problem-setting-quality':
        return {
          id: dimension.id,
          label: dimension.label,
          evidence: { kind: 'score' as const, value: snapshot.qualityScore },
        };
      case 'verification-status':
        return {
          id: dimension.id,
          label: dimension.label,
          evidence: { kind: 'status' as const, value: snapshot.verificationStatus },
        };
      case 'defect-exposure':
        return {
          id: dimension.id,
          label: dimension.label,
          evidence: { kind: 'defect-counts' as const, ...defectCounts },
        };
    }
  });

  return {
    dimensions,
    overview: `命题质量评分 ${snapshot.qualityScore}；验题状态：${snapshot.verificationStatus}；潜在缺陷 ${defectCounts.latent} 项，已修复 ${defectCounts.fixed} 项。`,
  };
};

const createRiskAssessment = (
  snapshot: ProblemSettingSnapshot,
  definition: ContestDefinition,
  initialRng: RngState,
  applicableExperienceUnits: number,
): { readonly assessment: ContestRiskAssessment; readonly rng: RngState } => {
  let rng = initialRng;
  const verificationMultiplier = snapshot.verificationStatus === 'skipped'
    ? definition.riskRules.skippedMultiplier
    : definition.riskRules.verifiedMultiplier;
  const experienceReduction = Math.min(
    definition.experienceRules.maxRiskReduction,
    applicableExperienceUnits * definition.experienceRules.riskReductionPerUnit,
  );
  const experienceRiskMultiplier = 1 - experienceReduction;
  const evaluations = snapshot.defects.map((defect) => {
    if (defect.status !== 'latent') {
      return {
        defectId: defect.id, defectType: defect.type, severity: defect.severity,
        sourceStatus: defect.status, probability: 0, outcome: 'prevented' as const,
      };
    }
    const probability = Math.min(
      1,
      definition.riskRules.probabilityBySeverity[defect.severity] *
        verificationMultiplier * experienceRiskMultiplier,
    );
    const draw = nextFloat(rng);
    rng = draw.rng;
    return {
      defectId: defect.id, defectType: defect.type, severity: defect.severity,
      sourceStatus: defect.status, probability,
      outcome: draw.value < probability ? 'occurred' as const : 'not-occurred' as const,
    };
  });
  const actualIncidents = evaluations.filter((item) => item.outcome === 'occurred').map((item) => ({
    id: `contest-incident:${snapshot.projectId}:${item.defectId}`,
    defectId: item.defectId, defectType: item.defectType, severity: item.severity,
    impact: definition.riskRules.impactBySeverity[item.severity],
  }));
  return {
    assessment: {
      evaluations, actualIncidents, potentialDefectCount: snapshot.defects.length,
      unexposedDefectCount: snapshot.defects.filter((item) => item.status === 'fixed').length,
      applicableExperienceUnits,
      experienceRiskMultiplier,
      totalImpact: actualIncidents.reduce((sum, item) => sum + item.impact, 0),
    },
    rng,
  };
};

const calculateExternalImpact = (
  qualityScore: number | null,
  status: 'completed' | 'degraded' | 'not-held',
  incidentImpact: number,
  rules: ContestDefinition['externalImpactRules'],
): ContestExternalImpact => {
  const qualityContribution = qualityScore === null ? 0 : (qualityScore - rules.qualityBaseline) * rules.qualityWeight;
  const outcomeAdjustment = status === 'completed'
    ? rules.completedBonus
    : status === 'degraded' ? -rules.degradedPenalty : -rules.notHeldPenalty;
  const rawValue = status === 'not-held'
    ? -rules.notHeldPenalty
    : qualityContribution + outcomeAdjustment - incidentImpact * rules.incidentPenaltyPerImpact;
  const recognitionValue = Math.max(-rules.maxChange, Math.min(rules.maxChange, Math.round(rawValue)));
  return {
    recognitionValue,
    opportunityGenerated: status !== 'not-held' && recognitionValue >= rules.cooperationOpportunityThreshold,
  };
};

const calculateExperienceImpact = (
  snapshot: ProblemSettingSnapshot,
  definition: ContestDefinition,
  status: 'completed' | 'degraded',
): ContestExperienceImpact => {
  const rules = definition.experienceRules;
  const complexity = (snapshot.difficultyDistribution.hard + snapshot.difficultyDistribution.medium * 0.5) / 100;
  const outcomeMultiplier = status === 'completed' ? rules.completedMultiplier : rules.degradedMultiplier;
  const rawUnits = (
    rules.baseUnits + rules.scale * rules.scaleWeight +
    complexity * rules.complexityWeight + (snapshot.qualityScore / 100) * rules.qualityWeight
  ) * outcomeMultiplier;
  return {
    units: Math.max(1, Math.round(rawUnits)),
    qualityScore: snapshot.qualityScore,
    scale: rules.scale,
    complexity,
    outcomeMultiplier,
  };
};

export const createContestInstance = (
  state: GameState,
  definition: ContestDefinition,
  input: ContestInstanceInput,
  occurredAt: string,
): Result<GameState, ContestError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Contest instances can only be created during free management.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (!isValidContestDefinition(definition)) {
    return err({ code: 'invalid-definition', message: 'Contest definition is invalid.' });
  }
  if (
    typeof input.id !== 'string' ||
    input.id.trim().length === 0 ||
    !Number.isSafeInteger(input.seasonStartYear) ||
    input.seasonStartYear < 1 ||
    typeof input.problemSettingProjectId !== 'string' ||
    input.problemSettingProjectId.trim().length === 0 ||
    ((definition.id.startsWith('csp-') || definition.id.startsWith('provincial-selection-') || definition.id === 'noi' || definition.id === 'noi-summer-camp') && (!input.demandRules || !isValidContestDemandRules(input.demandRules))) ||
    (!(definition.id.startsWith('csp-') || definition.id.startsWith('provincial-selection-') || definition.id === 'noi' || definition.id === 'noi-summer-camp') && input.demandRules !== undefined)
  ) {
    return err({ code: 'invalid-instance', message: 'Contest instance input is invalid.' });
  }

  const instanceId = input.id.trim();
  if (
    state.contests.instances.some((instance) =>
      instance.id === instanceId ||
      (instance.definitionId === definition.id &&
        instance.seasonId === `${input.seasonStartYear}-${input.seasonStartYear + 1}`),
    )
  ) {
    return err({ code: 'duplicate-instance', message: 'A contest instance already exists for this ID or definition and season.' });
  }

  if (definition.id === 'noi-summer-camp' && !state.contests.instances.some((instance) =>
    instance.definitionId === 'noi' &&
    instance.seasonStartYear === input.seasonStartYear &&
    instance.problemSettingProjectId === input.problemSettingProjectId,
  )) {
    return err({ code: 'problem-setting-mismatch', message: 'The NOI summer camp must be paired with the same-season NOI instance and shared problem-setting project.' });
  }

  const project = state.competition.problemSettingProjects.find(
    (item) => item.id === input.problemSettingProjectId.trim(),
  );
  if (!project) {
    return err({ code: 'problem-setting-not-found', message: 'The linked problem-setting project does not exist.' });
  }
  if (project.competitionId !== definition.id && !(definition.id === 'noi-summer-camp' && project.competitionId === 'noi')) {
    return err({ code: 'problem-setting-mismatch', message: 'The problem-setting project belongs to a different competition definition.' });
  }

  const calendarEntry = getCoreOiCalendar(input.seasonStartYear).find(
    (entry) => entry.id === definition.calendarEntryId,
  );
  if (!calendarEntry) {
    return err({ code: 'calendar-entry-not-found', message: 'The contest definition does not reference a valid core OI calendar entry.' });
  }

  const scheduledAt = { year: calendarEntry.year, month: calendarEntry.month };
  const problemSettingTaskId = `problem-setting:${project.id}`;
  const problemSettingTask = state.timeline.scheduledTasks.find(
    (task) => task.id === problemSettingTaskId &&
      task.kind === 'system.problem-setting.complete' &&
      typeof task.payload === 'object' &&
      task.payload !== null &&
      !Array.isArray(task.payload) &&
      (task.payload as { readonly projectId?: unknown }).projectId === project.id,
  );
  const preparationTaskMatchesProject =
    project.status === 'working'
      ? problemSettingTask?.status === 'planned' && problemSettingTask.outcome === null
      : problemSettingTask?.status === 'completed' && problemSettingTask.outcome?.kind === 'completed';
  if (!problemSettingTask || project.status === 'planned' || !preparationTaskMatchesProject) {
    return err({
      code: 'problem-setting-not-started',
      message: 'The linked problem-setting project must have a matching active or completed system task before scheduling the contest.',
    });
  }
  if (
    problemSettingTask.status === 'planned' &&
    monthIndex(problemSettingTask.due) < monthIndex(state.time)
  ) {
    return err({
      code: 'problem-setting-too-late',
      message: 'The linked problem-setting project has an overdue completion task.',
    });
  }
  if (monthIndex(problemSettingTask.due) > monthIndex(scheduledAt)) {
    return err({
      code: 'problem-setting-too-late',
      message: 'The linked problem-setting project is scheduled to finish after the fixed contest date.',
    });
  }

  const seasonId = getSeasonIdentity({ year: input.seasonStartYear, month: 9 }).id;
  const instance: ContestInstance = {
    id: instanceId,
    definitionId: definition.id,
    definitionSnapshot: {
      ...definition,
      resourceRequirements: definition.resourceRequirements.map((requirement) => ({ ...requirement })),
      demandRules: { ...(input.demandRules ?? definition.demandRules) },
      operatingCostRules: { ...definition.operatingCostRules },
      evaluationDimensions: definition.evaluationDimensions.map((dimension) => ({ ...dimension })),
      riskRules: {
        ...definition.riskRules,
        probabilityBySeverity: { ...definition.riskRules.probabilityBySeverity },
        impactBySeverity: { ...definition.riskRules.impactBySeverity },
      },
      experienceRules: { ...definition.experienceRules },
      externalImpactRules: { ...definition.externalImpactRules },
    },
    seasonId,
    seasonStartYear: input.seasonStartYear,
    calendarEntryId: definition.calendarEntryId,
    scheduledAt,
    problemSettingProjectId: project.id,
    staffingAssignments: [],
    status: 'planned',
    resultReportId: null,
  };

  const scheduled = addSystemScheduledTask(state, {
    id: `contest:${instance.id}`,
    due: scheduledAt,
    kind: 'system.contest.execute',
    priority: 0,
    dependencies: [{ taskId: problemSettingTaskId, kind: 'hard' }],
    payload: { contestInstanceId: instance.id },
  }, occurredAt);
  if (!scheduled.ok) {
    return err({ code: 'schedule-error', message: scheduled.error.message });
  }

  return ok({
    ...scheduled.value,
    contests: {
      ...scheduled.value.contests,
      instances: [...scheduled.value.contests.instances, instance],
    },
  });
};

const getContestResourceReservationInstanceIds = (state: GameState, instanceId: string): readonly string[] => {
  const instance = state.contests.instances.find((item) => item.id === instanceId);
  if (!instance || (instance.definitionId !== 'noi' && instance.definitionId !== 'noi-summer-camp')) return [instanceId];
  return state.contests.instances
    .filter((item) =>
      (item.definitionId === 'noi' || item.definitionId === 'noi-summer-camp') &&
      item.problemSettingProjectId === instance.problemSettingProjectId &&
      item.scheduledAt.year === instance.scheduledAt.year &&
      item.scheduledAt.month === instance.scheduledAt.month,
    )
    .map((item) => item.id);
};

const getContestResourceCoverage = (
  state: GameState,
  instanceId: string,
  definition: ContestDefinition,
) => definition.resourceRequirements.map((requirement) => {
  const sharedInstanceIds = new Set(getContestResourceReservationInstanceIds(state, instanceId));
  const reservedUnits = state.resources.reservations
    .filter((reservation) =>
      sharedInstanceIds.has(reservation.contestInstanceId) &&
      reservation.status === 'reserved',
    )
    .reduce((total, reservation) => {
      const pool = state.resources.pools.find((item) => item.id === reservation.resourcePoolId);
      return pool?.kind === requirement.kind ? total + reservation.units : total;
    }, 0);
  return {
    kind: requirement.kind,
    requiredUnits: requirement.units,
    reservedUnits,
    shortfallUnits: Math.max(0, requirement.units - reservedUnits),
  };
});

const getDemandRange = (rules: ContestDefinition['demandRules']) => ({ minimumDemand: Math.max(0, rules.expectedParticipants - rules.maxDeviation), maximumDemand: rules.expectedParticipants + rules.maxDeviation });

const createParticipationEstimate = (rules: ContestDefinition['demandRules'], registeredParticipants: number | null): ContestParticipationResult => ({
  source: 'simulated', expectedDemand: rules.expectedParticipants, ...getDemandRange(rules), registeredParticipants,
});

const sampleParticipation = (rules: ContestDefinition['demandRules'], initialRng: RngState): { readonly participation: ContestParticipationResult; readonly rng: RngState } => {
  const range = getDemandRange(rules);
  if (range.minimumDemand === range.maximumDemand) return { participation: createParticipationEstimate(rules, range.minimumDemand), rng: initialRng };
  const draw = nextFloat(initialRng);
  const registeredParticipants = range.minimumDemand + Math.floor(draw.value * (range.maximumDemand - range.minimumDemand + 1));
  return { participation: createParticipationEstimate(rules, registeredParticipants), rng: draw.rng };
};

export const calculateContestResourceUsage = (
  participants: number,
  reservationUnits: Readonly<Record<'personnel' | 'equipment' | 'venue', number>>,
  staffingAssignments: readonly ContestStaffingAssignment[],
  rules: ContestOperatingCostRules,
): ContestResourceUsageAssessment => {
  const staffingServiceUnits = staffingAssignments.reduce((sum, assignment) => sum + assignment.units, 0);
  const fixed = rules.fixedCost;
  const participation = participants * rules.costPerParticipant;
  const personnel = staffingServiceUnits * rules.personnelServiceCostPerUnit;
  const equipment = reservationUnits.equipment * rules.equipmentReservationCostPerUnit;
  const venue = reservationUnits.venue * rules.venueReservationCostPerUnit;
  const total = fixed + participation + personnel + equipment + venue;
  if (![staffingServiceUnits, fixed, participation, personnel, equipment, venue, total].every(Number.isSafeInteger)) {
    throw new Error('Contest resource usage costs exceed the safe integer range.');
  }
  return {
    source: 'simulated',
    participants,
    reservationUnits: { ...reservationUnits },
    staffingServiceUnits,
    costBreakdown: { fixed, participation, personnel, equipment, venue, total },
  };
};

const getContestReservationUnits = (
  state: GameState,
  instanceId: string,
): Record<'personnel' | 'equipment' | 'venue', number> => {
  const units: Record<'personnel' | 'equipment' | 'venue', number> = { personnel: 0, equipment: 0, venue: 0 };
  const sharedInstanceIds = new Set(getContestResourceReservationInstanceIds(state, instanceId));
  for (const reservation of state.resources.reservations) {
    if (!sharedInstanceIds.has(reservation.contestInstanceId) || reservation.status !== 'reserved') continue;
    const pool = state.resources.pools.find((item) => item.id === reservation.resourcePoolId);
    if (pool) units[pool.kind] += reservation.units;
  }
  return units;
};

const resourceKindLabels = {
  personnel: '人员',
  equipment: '设备',
  venue: '场地',
} as const;

export const executeContestInstance = (
  state: GameState,
  instanceId: string,
  definition: ContestDefinition,
  occurredAt: string,
): Result<GameState, ContestError> => {
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (!isValidContestDefinition(definition)) {
    return err({ code: 'invalid-definition', message: 'Contest definition is invalid.' });
  }

  const instance = state.contests.instances.find((item) => item.id === instanceId);
  if (!instance || instance.status !== 'planned' || instance.definitionId !== definition.id) {
    return err({ code: 'invalid-instance-state', message: 'The contest instance is missing, already executed, or has a mismatched definition.' });
  }
  if (
    instance.scheduledAt.year !== state.time.year ||
    instance.scheduledAt.month !== state.time.month
  ) {
    return err({ code: 'instance-not-due', message: 'The contest instance is not scheduled for the current month.' });
  }

  const project = state.competition.problemSettingProjects.find(
    (item) => item.id === instance.problemSettingProjectId,
  );
  if (!project) {
    return err({ code: 'problem-setting-not-found', message: 'The linked problem-setting project no longer exists.' });
  }
  if (project.competitionId !== definition.id && !(definition.id === 'noi-summer-camp' && project.competitionId === 'noi')) {
    return err({ code: 'problem-setting-mismatch', message: 'The linked problem-setting project belongs to another competition.' });
  }
  if (project.status === 'ready' && project.result === null) {
    return err({ code: 'invalid-instance-state', message: 'A ready problem-setting project must contain a result.' });
  }

  const reportId = `contest-report:${instance.id}`;
  if (state.contests.reports.some((report) => report.id === reportId)) {
    return err({ code: 'invalid-instance-state', message: 'A postmortem report already exists for this contest instance.' });
  }

  const frozenDefinition = instance.definitionSnapshot;
  const problemSettingReady = project.status === 'ready' && project.result !== null;
  const resourceCoverage = getContestResourceCoverage(state, instance.id, frozenDefinition);
  const resourceShortfalls = resourceCoverage.filter((item) => item.shortfallUnits > 0);
  const regionalStage = getRegionalContestStage(instance.definitionId);
  const sitePlan = regionalStage === null ? null : getContestSitePlan(state, instance.id);
  const sitePlanShortfalls = regionalStage !== null && (!sitePlan || !sitePlan.sufficient);
  const siteReadinessSnapshot = (sitePlan?.assignments ?? []).map((assignment) => {
    const staffing = sitePlan?.staffingCoverage.find((item) => item.examSiteId === assignment.examSiteId);
    const equipment = sitePlan?.resourceCoverage.find((item) => item.examSiteId === assignment.examSiteId && item.kind === 'equipment');
    const venue = sitePlan?.resourceCoverage.find((item) => item.examSiteId === assignment.examSiteId && item.kind === 'venue');
    return {
      assignmentId: assignment.id,
      examSiteId: assignment.examSiteId,
      provinceId: assignment.provinceId,
      provinceName: assignment.provinceName,
      cityId: assignment.cityId,
      cityName: assignment.cityName,
      hostSchoolName: assignment.hostSchoolName,
      role: assignment.role,
      supportedStage: assignment.supportedStage,
      expectedParticipants: assignment.expectedParticipants,
      allocatedCapacity: assignment.allocatedCapacity,
      siteCapacitySnapshot: assignment.siteCapacitySnapshot,
      siteAvailableCapacitySnapshot: assignment.siteAvailableCapacitySnapshot,
      siteOperationalConditionSnapshot: assignment.siteOperationalConditionSnapshot,
      staffingReadinessSnapshot: assignment.staffingReadinessSnapshot,
      partnershipStatusSnapshot: assignment.partnershipStatusSnapshot,
      networkReliabilitySnapshot: assignment.networkReliabilitySnapshot,
      equipmentReliabilitySnapshot: assignment.equipmentReliabilitySnapshot,
      staffingCoverage: {
        requiredUnits: staffing?.requiredUnits ?? assignment.requiredStaffingUnits,
        assignedUnits: staffing?.assignedUnits ?? 0,
        shortfall: staffing?.shortfall ?? assignment.requiredStaffingUnits,
      },
      equipmentCoverage: {
        requiredUnits: equipment?.requiredUnits ?? assignment.requiredEquipmentUnits,
        allocatedUnits: equipment?.allocatedUnits ?? 0,
        availableUnits: equipment?.availableUnits ?? 0,
        reservedUnits: equipment?.reservedUnits ?? 0,
        shortfall: equipment?.shortfall ?? assignment.requiredEquipmentUnits,
      },
      venueCoverage: {
        requiredUnits: venue?.requiredUnits ?? assignment.requiredVenueUnits,
        allocatedUnits: venue?.allocatedUnits ?? 0,
        availableUnits: venue?.availableUnits ?? 0,
        reservedUnits: venue?.reservedUnits ?? 0,
        shortfall: venue?.shortfall ?? assignment.requiredVenueUnits,
      },
    };
  });
  const isExecutable = problemSettingReady && resourceShortfalls.length === 0 && !sitePlanShortfalls;

  let status: 'completed' | 'degraded' | 'not-held';
  let snapshot: ProblemSettingSnapshot | null = null;
  let qualityAssessment: ContestQualityAssessment | null = null;
  let riskAssessment: ContestRiskAssessment | null = null;
  let riskRng: RngState | null = null;
  let experienceImpact: ContestExperienceImpact | null = null;
  let externalImpact: ContestExternalImpact | null = null;
  let participation = createParticipationEstimate(frozenDefinition.demandRules, null);
  let resourceUsage: ContestResourceUsageAssessment | null = null;
  const issueCodes: string[] = [];
  const notes: ContestPostmortemReport['notes'][number][] = [];

  if (!isExecutable) {
    status = 'not-held';
    if (!problemSettingReady) {
      issueCodes.push('problem-setting-not-ready');
      notes.push({
        kind: 'fact',
        text: `关联命题项目 ${instance.problemSettingProjectId} 在计划执行时未达到可用状态。`,
      });
    }
    if (resourceShortfalls.length > 0) {
      issueCodes.push('resources-not-ready');
      for (const coverage of resourceCoverage) {
        notes.push({
          kind: 'fact',
          text: `赛事资源检查：${resourceKindLabels[coverage.kind]}需求 ${coverage.requiredUnits} 单位，已预留 ${coverage.reservedUnits} 单位，缺口 ${coverage.shortfallUnits} 单位。`,
        });
      }
      notes.push({
        kind: 'assessment',
        text: '赛事筹备资源未达到定义要求，无法按计划举办。',
      });
    }
    if (sitePlanShortfalls) {
      issueCodes.push('exam-sites-not-ready');
      for (const reason of sitePlan?.reasons ?? ['当前赛事尚未配置有效的省级考点网络。']) {
        notes.push({ kind: 'fact', text: `考点网络检查：${reason}` });
      }
      notes.push({ kind: 'assessment', text: '省级组织、考点资格或机位容量未达到赛事要求，赛事无法按计划举办。' });
    }
    notes.push({ kind: 'fact', text: `报名需求预计 ${participation.expectedDemand} 人，需求区间为 ${participation.minimumDemand}–${participation.maximumDemand} 人；赛事未举办，因此没有实际报名人数记录。` });
    notes.push({
      kind: 'assessment',
      text: '赛事未进入正常执行，未生成赛事质量评价。',
    });
  } else {
    snapshot = snapshotProblemSetting(project);
    qualityAssessment = createQualityAssessment(frozenDefinition, snapshot);
    const latentDefects = snapshot.defects.filter((defect) => defect.status === 'latent').length;
    const applicableExperienceUnits = state.organization.experienceHistory
      .filter((record) => record.definitionId === frozenDefinition.id)
      .reduce((sum, record) => sum + record.units, 0);
    const participationResult = sampleParticipation(frozenDefinition.demandRules, state.rng);
    participation = participationResult.participation;
    resourceUsage = calculateContestResourceUsage(
      participation.registeredParticipants ?? 0,
      getContestReservationUnits(state, instance.id),
      instance.staffingAssignments,
      frozenDefinition.operatingCostRules,
    );
    const riskResult = createRiskAssessment(
      snapshot, frozenDefinition, participationResult.rng, applicableExperienceUnits,
    );
    riskAssessment = riskResult.assessment;
    riskRng = riskResult.rng;

    if (snapshot.verificationStatus === 'skipped') issueCodes.push('verification-skipped');
    if (latentDefects > 0) issueCodes.push('latent-defects-present');
    if (riskAssessment.actualIncidents.length > 0) issueCodes.push('risk-incidents-present');

    status = snapshot.verificationStatus === 'skipped' || riskAssessment.actualIncidents.length > 0
      ? 'degraded'
      : 'completed';
    experienceImpact = calculateExperienceImpact(snapshot, frozenDefinition, status);
    externalImpact = calculateExternalImpact(snapshot.qualityScore, status, riskAssessment.totalImpact, frozenDefinition.externalImpactRules);
    if (sitePlan && sitePlan.assignments.length > 0) {
      notes.push({
        kind: 'fact',
        text: `本场赛事使用 ${sitePlan.assignments.length} 个省级考点，覆盖 ${new Set(sitePlan.assignments.map((item) => item.provinceId)).size} 个省份，地区预计参赛人数 ${sitePlan.expectedParticipants}/${sitePlan.requiredParticipants}，分配机位 ${sitePlan.allocatedCapacity}/${sitePlan.requiredCapacity}。考点快照：${sitePlan.assignments.map((item) => `${item.provinceName}${item.cityName}${item.hostSchoolName}（${item.role === 'primary' ? '主考点' : '附加考点'}，预计 ${item.expectedParticipants} 人，${item.allocatedCapacity} 机位，网络可靠性档案 ${item.networkReliabilitySnapshot}/100，设备可靠性档案 ${item.equipmentReliabilitySnapshot}/100）`).join('；')}。`,
      });
      notes.push({ kind: 'assessment', text: '网络与设备可靠性在本阶段作为考点档案留存，尚未直接换算为事故概率或赛事质量分数。' });
    }
    notes.push({
      kind: 'fact',
      text: `赛事读取了命题项目 ${project.id} 的已保存结果，命题质量评分为 ${snapshot.qualityScore}。`,
    });
    notes.push({ kind: 'fact', text: `报名需求预计 ${participation.expectedDemand} 人，受控波动范围为 ${participation.minimumDemand}–${participation.maximumDemand} 人；实际报名 ${participation.registeredParticipants} 人。` });
    notes.push({ kind: 'fact', text: '当前组织经验计算仍使用赛事定义中的抽象规模参数，不将参赛人数直接换算为经验值。' });
    notes.push({
      kind: 'fact',
      text: `资源使用核算：人员资源池预留 ${resourceUsage?.reservationUnits.personnel ?? 0} 单位，人员排班服务 ${resourceUsage?.staffingServiceUnits ?? 0} 单位；设备使用 ${resourceUsage?.reservationUnits.equipment ?? 0} 单位；场地使用 ${resourceUsage?.reservationUnits.venue ?? 0} 单位。资源成本合计 ${resourceUsage?.costBreakdown.total ?? 0}，其中人员排班只计费一次，不重复计算人员资源池预留。`,
    });
    notes.push({
      kind: 'fact',
      text: `验题状态为 ${snapshot.verificationStatus}；潜在缺陷 ${latentDefects} 项，已修复缺陷 ${snapshot.defects.filter((defect) => defect.status === 'fixed').length} 项。`,
    });
    notes.push({
      kind: 'assessment',
      text: status === 'completed'
        ? '命题成果已完成验题或无遗留潜在缺陷，赛事按计划完成。'
        : '赛事使用了仍存在质量控制风险的命题成果，按降级完成记录。',
    });
    if (snapshot.verificationStatus === 'skipped' || latentDefects > 0) {
      notes.push({
        kind: 'inference',
        text: '未完成验题或仍存在潜在缺陷，可能降低正式赛事中的题目可靠性；本报告保留该风险，不将其视为已修复。',
      });
    }
    if (riskAssessment.actualIncidents.length > 0) {
      notes.push({
        kind: 'fact',
        text: `赛事中实际发生 ${riskAssessment.actualIncidents.length} 起质量事故，累计影响值为 ${riskAssessment.totalImpact}。`,
      });
    } else {
      notes.push({
        kind: 'assessment',
        text: '本次风险抽样未产生实际事故；潜在缺陷仍保留在质量评价中。',
      });
    }
    notes.push({
      kind: 'fact',
      text: applicableExperienceUnits > 0
        ? `本次赛事应用了同类赛事历史经验 ${applicableExperienceUnits} 单位，风险乘数为 ${riskAssessment.experienceRiskMultiplier.toFixed(3)}。`
        : '本次赛事没有可应用的同类赛事历史经验。',
    });
    notes.push({ kind: 'fact', text: `本次赛事为组织积累 ${experienceImpact?.units ?? 0} 单位经验。` });
    notes.push({ kind: 'fact', text: `本次赛事外部认可变化为 ${externalImpact?.recognitionValue ?? 0}。` });
    if (externalImpact?.opportunityGenerated) notes.push({ kind: 'assessment', text: '本次赛事表现达到定义配置的合作机会门槛，形成一条待处理合作机会。' });
  }

  if (status === 'not-held') {
    externalImpact = calculateExternalImpact(null, status, 0, frozenDefinition.externalImpactRules);
    notes.push({ kind: 'fact', text: `赛事未能举办，外部认可变化为 ${externalImpact.recognitionValue}。` });
  }

  const performance = {
    status,
    scheduledAt: { ...instance.scheduledAt },
    completedAt: { ...state.time },
    issueCodes,
  } as const;
  if (siteReadinessSnapshot.length > 0) notes.push({
    kind: 'fact',
    text: `本报告冻结了 ${siteReadinessSnapshot.length} 个考点的筹备快照；其中记录的是分配、运营、人员与设备/场地保障事实，不代表逐站点实际到场人数或未记录的事故。`,
  });

  const report: ContestPostmortemReport = {
    id: reportId,
    contestInstanceId: instance.id,
    definitionId: instance.definitionId,
    generatedAt: occurredAt,
    problemSettingProjectId: instance.problemSettingProjectId,
    problemSettingStatus: project.status,
    problemSettingSnapshot: snapshot,
    performance,
    participation,
    resourceUsage,
    siteReadinessSnapshot,
    qualityAssessment,
    riskAssessment,
    experienceImpact,
    externalImpact,
    financialSettlementId: null,
    longTermImpacts: [
      ...(experienceImpact === null ? [] : [{
        id: `impact:experience:${instance.id}`,
        category: 'organizational-experience' as const,
        description: '赛事执行与复盘形成的组织经验。',
        value: experienceImpact.units,
      }]),
      {
        id: `impact:recognition:${instance.id}`,
        category: 'external-recognition' as const,
        description: '赛事结果对协会外部认可形成的可追溯变化。',
        value: externalImpact?.recognitionValue ?? 0,
      },
      ...(externalImpact?.opportunityGenerated ? [{
        id: `impact:cooperation:${instance.id}`,
        category: 'cooperation-opportunity' as const,
        description: '赛事表现达到配置门槛，形成待处理合作机会；尚未兑现为资源。',
        value: 1,
      }] : []),
    ],
    notes,
  };

  const updatedInstance: ContestInstance = {
    ...instance,
    status,
    resultReportId: reportId,
  };

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    organization: {
      ...state.organization,
      experienceUnits: state.organization.experienceUnits + (experienceImpact?.units ?? 0),
      experienceHistory: experienceImpact === null ? state.organization.experienceHistory : [...state.organization.experienceHistory, {
            id: `contest-experience:${instance.id}`,
            contestInstanceId: instance.id,
            definitionId: frozenDefinition.id,
            reportId,
            awardedAt: occurredAt,
            units: experienceImpact.units,
            qualityScore: experienceImpact.qualityScore,
            scale: experienceImpact.scale,
            complexity: experienceImpact.complexity,
            outcome: status as 'completed' | 'degraded',
          }],
      externalRecognitionHistory: [...state.organization.externalRecognitionHistory, {
        id: `external-recognition:${instance.id}`,
        contestInstanceId: instance.id,
        definitionId: instance.definitionId,
        reportId,
        awardedAt: occurredAt,
        value: externalImpact?.recognitionValue ?? 0,
        qualityScore: snapshot?.qualityScore ?? null,
        incidentImpact: riskAssessment?.totalImpact ?? 0,
        outcome: status,
      }],
      cooperationOpportunities: externalImpact?.opportunityGenerated ? [...state.organization.cooperationOpportunities, {
        id: `cooperation-opportunity:${instance.id}`,
        recognitionRecordId: `external-recognition:${instance.id}`,
        contestInstanceId: instance.id,
        reportId,
        createdAt: occurredAt,
        category: 'general',
        recognitionValue: externalImpact.recognitionValue,
        status: 'available',
        decidedAt: null,
        resolvedAt: null,
      }] : state.organization.cooperationOpportunities,
    },
    rng: riskRng ?? state.rng,
    resources: (() => {
      const sharedInstances = state.contests.instances.filter((item) =>
        (item.definitionId === 'noi' || item.definitionId === 'noi-summer-camp') &&
        item.problemSettingProjectId === instance.problemSettingProjectId &&
        item.scheduledAt.year === instance.scheduledAt.year &&
        item.scheduledAt.month === instance.scheduledAt.month,
      );
      if (sharedInstances.length === 0) return resolveContestResourceReservations(state.resources, instance.id, status, occurredAt);
      const pendingSibling = sharedInstances.some((item) => item.id !== instance.id && item.status === 'planned');
      if (pendingSibling) return state.resources;
      const groupOutcome: 'completed' | 'degraded' | 'not-held' = status === 'not-held' &&
        !sharedInstances.some((item) => item.id !== instance.id && (item.status === 'completed' || item.status === 'degraded'))
        ? 'not-held'
        : status === 'degraded' || sharedInstances.some((item) => item.status === 'degraded')
          ? 'degraded'
          : 'completed';
      return sharedInstances.reduce(
        (resources, sharedInstance) => resolveContestResourceReservations(resources, sharedInstance.id, groupOutcome, occurredAt),
        state.resources,
      );
    })(),
    contests: {
      ...state.contests,
      instances: state.contests.instances.map((item) =>
        item.id === instance.id ? updatedInstance : item,
      ),
      reports: [...state.contests.reports, report],
    },
  });
};
