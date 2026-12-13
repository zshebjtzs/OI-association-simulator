import { isValidGameTime } from '../shared/game-time';
import { getCoreOiCalendar } from '../time/types';
import { CONTEST_PERSONNEL_ROLES } from '../organization/types';
import type {
  ContestEvaluationDimensionDefinition,
  ContestParticipationResult,
  ContestResourceRequirement,
  ContestDefinition,
  ContestInstance,
  ContestPostmortemReport,
  ContestQualityAssessment,
  ContestQualityDimension,
  ContestState,
  ProblemSettingSnapshot,
  ContestRiskAssessment,
  ContestExternalImpactRules,
  ContestOperatingCostRules,
  ContestResourceUsageAssessment,
} from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const isGameTime = (value: unknown): value is { readonly year: number; readonly month: number } =>
  isRecord(value) &&
  hasExactKeys(value, ['year', 'month']) &&
  isValidGameTime(value);

const evaluationSources = [
  'problem-setting-quality',
  'verification-status',
  'defect-exposure',
] as const;

const isSeverityProbabilityRecord = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['low', 'medium', 'high']) &&
  ['low', 'medium', 'high'].every((key) =>
    typeof value[key] === 'number' && Number.isFinite(value[key]) &&
    (value[key] as number) >= 0 && (value[key] as number) <= 1,
  );

const isSeverityImpactRecord = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['low', 'medium', 'high']) &&
  ['low', 'medium', 'high'].every((key) =>
    typeof value[key] === 'number' && Number.isFinite(value[key]) &&
    (value[key] as number) >= 0 && (value[key] as number) <= 1000,
  );

const isValidRiskRules = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['probabilityBySeverity', 'verifiedMultiplier', 'skippedMultiplier', 'impactBySeverity']) &&
  isSeverityProbabilityRecord(value.probabilityBySeverity) &&
  isSeverityImpactRecord(value.impactBySeverity) &&
  typeof value.verifiedMultiplier === 'number' && Number.isFinite(value.verifiedMultiplier) &&
  value.verifiedMultiplier >= 0 && value.verifiedMultiplier <= 1 &&
  typeof value.skippedMultiplier === 'number' && Number.isFinite(value.skippedMultiplier) &&
  value.skippedMultiplier >= 1 && value.skippedMultiplier <= 2;

const isValidExperienceRules = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, [
    'baseUnits', 'scale', 'scaleWeight', 'complexityWeight', 'qualityWeight',
    'completedMultiplier', 'degradedMultiplier', 'riskReductionPerUnit', 'maxRiskReduction',
  ]) &&
  ['baseUnits', 'scaleWeight', 'complexityWeight', 'qualityWeight'].every((key) =>
    typeof value[key] === 'number' && Number.isFinite(value[key] as number) &&
    (value[key] as number) >= 0 && (value[key] as number) <= 1000,
  ) &&
  typeof value.scale === 'number' && Number.isFinite(value.scale) && value.scale >= 1 && value.scale <= 10 &&
  typeof value.completedMultiplier === 'number' && Number.isFinite(value.completedMultiplier) &&
  value.completedMultiplier >= 0 && value.completedMultiplier <= 2 &&
  typeof value.degradedMultiplier === 'number' && Number.isFinite(value.degradedMultiplier) &&
  value.degradedMultiplier >= 0 && value.degradedMultiplier <= 2 &&
  typeof value.riskReductionPerUnit === 'number' && Number.isFinite(value.riskReductionPerUnit) &&
  value.riskReductionPerUnit >= 0 && value.riskReductionPerUnit <= 0.05 &&
  typeof value.maxRiskReduction === 'number' && Number.isFinite(value.maxRiskReduction) &&
  value.maxRiskReduction >= 0 && value.maxRiskReduction <= 0.5;

export const isValidContestDemandRules = (value: unknown): boolean =>
  isRecord(value) && hasExactKeys(value, ['expectedParticipants', 'maxDeviation']) &&
  typeof value.expectedParticipants === 'number' && Number.isSafeInteger(value.expectedParticipants) &&
  value.expectedParticipants >= 0 && value.expectedParticipants <= 1_000_000 &&
  typeof value.maxDeviation === 'number' && Number.isSafeInteger(value.maxDeviation) &&
  value.maxDeviation >= 0 && value.maxDeviation <= 250_000 &&
  value.expectedParticipants + value.maxDeviation <= 1_000_000;

const isValidOperatingCostRules = (value: unknown): value is ContestOperatingCostRules =>
  isRecord(value) &&
  hasExactKeys(value, ['fixedCost', 'costPerParticipant', 'personnelServiceCostPerUnit', 'equipmentReservationCostPerUnit', 'venueReservationCostPerUnit']) &&
  ['fixedCost', 'costPerParticipant', 'personnelServiceCostPerUnit', 'equipmentReservationCostPerUnit', 'venueReservationCostPerUnit'].every((key) =>
    typeof value[key] === 'number' && Number.isSafeInteger(value[key]) && (value[key] as number) >= 0 && (value[key] as number) <= 1_000_000,
  );

const isResourceUsageAssessment = (value: unknown): value is ContestResourceUsageAssessment => {
  if (!isRecord(value) || !hasExactKeys(value, ['source', 'participants', 'reservationUnits', 'staffingServiceUnits', 'costBreakdown'])) return false;
  const reservationUnits = value.reservationUnits;
  const costBreakdown = value.costBreakdown;
  if (!['simulated', 'historical-unavailable'].includes(String(value.source)) ||
      (value.participants !== null && (typeof value.participants !== 'number' || !Number.isSafeInteger(value.participants) || value.participants < 0 || value.participants > 1_000_000)) ||
      !isRecord(reservationUnits) ||
      !hasExactKeys(reservationUnits, ['personnel', 'equipment', 'venue']) ||
      !['personnel', 'equipment', 'venue'].every((key) => typeof reservationUnits[key] === 'number' && Number.isSafeInteger(reservationUnits[key]) && (reservationUnits[key] as number) >= 0) ||
      typeof value.staffingServiceUnits !== 'number' || !Number.isSafeInteger(value.staffingServiceUnits) || value.staffingServiceUnits < 0 ||
      !isRecord(costBreakdown) ||
      !hasExactKeys(costBreakdown, ['fixed', 'participation', 'personnel', 'equipment', 'venue', 'total']) ||
      !['fixed', 'participation', 'personnel', 'equipment', 'venue', 'total'].every((key) => typeof costBreakdown[key] === 'number' && Number.isSafeInteger(costBreakdown[key]) && (costBreakdown[key] as number) >= 0)) {
    return false;
  }
  const costs = costBreakdown as {
    readonly fixed: number;
    readonly participation: number;
    readonly personnel: number;
    readonly equipment: number;
    readonly venue: number;
    readonly total: number;
  };
  const expectedTotal = costs.fixed + costs.participation + costs.personnel + costs.equipment + costs.venue;
  if (!Number.isSafeInteger(expectedTotal) || costs.total !== expectedTotal) return false;
  return value.source === 'historical-unavailable'
    ? value.participants === null && value.staffingServiceUnits === 0 &&
      Object.values(reservationUnits).every((units) => units === 0) &&
      Object.values(costs).every((amount) => amount === 0)
    : value.participants !== null;
};

const historicalResourceUsage = {
  source: 'historical-unavailable',
  participants: null,
  reservationUnits: { personnel: 0, equipment: 0, venue: 0 },
  staffingServiceUnits: 0,
  costBreakdown: { fixed: 0, participation: 0, personnel: 0, equipment: 0, venue: 0, total: 0 },
} as const;

const defaultOperatingCostRules = {
  fixedCost: 0,
  costPerParticipant: 0,
  personnelServiceCostPerUnit: 0,
  equipmentReservationCostPerUnit: 0,
  venueReservationCostPerUnit: 0,
} as const;

const isContestResourceRequirement = (value: unknown): value is ContestResourceRequirement =>
  isRecord(value) &&
  hasExactKeys(value, ['kind', 'units']) &&
  ['personnel', 'equipment', 'venue'].includes(String(value.kind)) &&
  typeof value.units === 'number' &&
  Number.isSafeInteger(value.units) &&
  value.units > 0;

const isEvaluationDimensionDefinition = (
  value: unknown,
): value is ContestEvaluationDimensionDefinition =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'label', 'source']) &&
  isNonEmptyString(value.id) &&
  isNonEmptyString(value.label) &&
  evaluationSources.includes(value.source as (typeof evaluationSources)[number]);

const isValidExternalImpactRules = (value: unknown): value is ContestExternalImpactRules =>
  isRecord(value) &&
  hasExactKeys(value, ['qualityBaseline', 'qualityWeight', 'completedBonus', 'degradedPenalty', 'notHeldPenalty', 'incidentPenaltyPerImpact', 'maxChange', 'cooperationOpportunityThreshold']) &&
  typeof value.qualityBaseline === 'number' && Number.isFinite(value.qualityBaseline) && value.qualityBaseline >= 0 && value.qualityBaseline <= 100 &&
  typeof value.qualityWeight === 'number' && Number.isFinite(value.qualityWeight) && value.qualityWeight >= 0 && value.qualityWeight <= 1 &&
  typeof value.completedBonus === 'number' && Number.isFinite(value.completedBonus) && value.completedBonus >= 0 && value.completedBonus <= 10 &&
  typeof value.degradedPenalty === 'number' && Number.isFinite(value.degradedPenalty) && value.degradedPenalty >= 0 && value.degradedPenalty <= 10 &&
  typeof value.notHeldPenalty === 'number' && Number.isFinite(value.notHeldPenalty) && value.notHeldPenalty >= 0 && value.notHeldPenalty <= 10 &&
  typeof value.incidentPenaltyPerImpact === 'number' && Number.isFinite(value.incidentPenaltyPerImpact) && value.incidentPenaltyPerImpact >= 0 && value.incidentPenaltyPerImpact <= 10 &&
  typeof value.maxChange === 'number' && Number.isSafeInteger(value.maxChange) && value.maxChange >= 1 && value.maxChange <= 10 &&
  typeof value.cooperationOpportunityThreshold === 'number' && Number.isSafeInteger(value.cooperationOpportunityThreshold) && value.cooperationOpportunityThreshold >= 1 && value.cooperationOpportunityThreshold <= value.maxChange;

export const isValidContestDefinition = (value: unknown): value is ContestDefinition => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'id', 'name', 'calendarEntryId', 'resourceRequirements', 'demandRules', 'operatingCostRules', 'evaluationDimensions', 'riskRules', 'experienceRules', 'externalImpactRules',
    ]) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name) ||
    !isNonEmptyString(value.calendarEntryId) ||
    !isValidContestDemandRules(value.demandRules) ||
    !isValidOperatingCostRules(value.operatingCostRules) ||
    !isValidRiskRules(value.riskRules) ||
    !isValidExperienceRules(value.experienceRules) ||
    !isValidExternalImpactRules(value.externalImpactRules) ||
    !isDenseArray(value.resourceRequirements) ||
    !value.resourceRequirements.every(isContestResourceRequirement) ||
    !isDenseArray(value.evaluationDimensions) ||
    value.evaluationDimensions.length < 2 ||
    !value.evaluationDimensions.every(isEvaluationDimensionDefinition)
  ) {
    return false;
  }

  const dimensions = value.evaluationDimensions as ContestEvaluationDimensionDefinition[];
  const resourceRequirements = value.resourceRequirements as ContestResourceRequirement[];
  return (
    new Set(resourceRequirements.map((requirement) => requirement.kind)).size === resourceRequirements.length &&
    new Set(dimensions.map((dimension) => dimension.id)).size === dimensions.length &&
    new Set(dimensions.map((dimension) => dimension.source)).size === dimensions.length
  );
};

const isContestStaffingAssignment = (value: unknown): boolean =>
  isRecord(value) && hasExactKeys(value, ['personnelId', 'examSiteId', 'role', 'units', 'assignedAt']) &&
  isNonEmptyString(value.personnelId) && (value.examSiteId === null || isNonEmptyString(value.examSiteId)) && CONTEST_PERSONNEL_ROLES.includes(value.role as (typeof CONTEST_PERSONNEL_ROLES)[number]) &&
  typeof value.units === 'number' && Number.isSafeInteger(value.units) && value.units > 0 && isIsoTimestamp(value.assignedAt);

const isContestInstance = (value: unknown): value is ContestInstance => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'id',
      'definitionId',
      'definitionSnapshot',
      'seasonId',
      'seasonStartYear',
      'calendarEntryId',
      'scheduledAt',
      'problemSettingProjectId',
      'staffingAssignments',
      'status',
      'resultReportId',
    ]) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.definitionId) ||
    !isValidContestDefinition(value.definitionSnapshot) ||
    value.definitionSnapshot.id !== value.definitionId ||
    value.definitionSnapshot.calendarEntryId !== value.calendarEntryId ||
    !isNonEmptyString(value.seasonId) ||
    typeof value.seasonStartYear !== 'number' ||
    !Number.isSafeInteger(value.seasonStartYear) ||
    value.seasonStartYear < 1 ||
    !isNonEmptyString(value.calendarEntryId) ||
    !isGameTime(value.scheduledAt) ||
    !isNonEmptyString(value.problemSettingProjectId) ||
    !isDenseArray(value.staffingAssignments) || !value.staffingAssignments.every(isContestStaffingAssignment) ||
    new Set(value.staffingAssignments.map((item) => JSON.stringify([(item as { personnelId: string }).personnelId, (item as { role: string }).role, (item as { examSiteId: string | null }).examSiteId]))).size !== value.staffingAssignments.length ||
    !['planned', 'completed', 'degraded', 'not-held'].includes(String(value.status)) ||
    (value.resultReportId !== null && !isNonEmptyString(value.resultReportId))
  ) {
    return false;
  }

  const calendarEntry = getCoreOiCalendar(value.seasonStartYear).find(
    (entry) => entry.id === value.calendarEntryId,
  );
  return (
    value.seasonId === `${value.seasonStartYear}-${value.seasonStartYear + 1}` &&
    calendarEntry !== undefined &&
    calendarEntry.year === value.scheduledAt.year &&
    calendarEntry.month === value.scheduledAt.month &&
    (value.status === 'planned' ? value.resultReportId === null : value.resultReportId !== null)
  );
};

const isProblemSettingSnapshot = (value: unknown): value is ProblemSettingSnapshot => {
  if (!isRecord(value) || !hasExactKeys(value, [
    'projectId',
    'qualityScore',
    'difficultyDistribution',
    'defects',
    'verificationStatus',
    'resourceCostUnits',
  ])) {
    return false;
  }

  const distribution = value.difficultyDistribution;
  const defects = value.defects;
  if (
    !isNonEmptyString(value.projectId) ||
    typeof value.qualityScore !== 'number' ||
    !Number.isFinite(value.qualityScore) ||
    value.qualityScore < 0 ||
    value.qualityScore > 100 ||
    !isRecord(distribution) ||
    !hasExactKeys(distribution, ['easy', 'medium', 'hard']) ||
    !isDenseArray(defects) ||
    !defects.every((defect: unknown) =>
      isRecord(defect) &&
      hasExactKeys(defect, ['id', 'type', 'severity', 'status']) &&
      isNonEmptyString(defect.id) &&
      ['data', 'statement', 'difficulty', 'quality'].includes(String(defect.type)) &&
      ['low', 'medium', 'high'].includes(String(defect.severity)) &&
      ['latent', 'discovered', 'fixed'].includes(String(defect.status)),
    ) ||
    !['not-started', 'completed', 'skipped'].includes(String(value.verificationStatus)) ||
    typeof value.resourceCostUnits !== 'number' ||
    !Number.isFinite(value.resourceCostUnits) ||
    value.resourceCostUnits < 0
  ) {
    return false;
  }

  const difficulty = distribution as Record<string, unknown>;
  if (!['easy', 'medium', 'hard'].every((key) =>
    typeof difficulty[key] === 'number' &&
    Number.isSafeInteger(difficulty[key]) &&
    (difficulty[key] as number) >= 0,
  )) {
    return false;
  }

  if (
    (difficulty.easy as number) +
      (difficulty.medium as number) +
      (difficulty.hard as number) !== 100
  ) {
    return false;
  }

  const defectList = defects as readonly { readonly id: string }[];
  return new Set(defectList.map((defect) => defect.id)).size === defectList.length;
};

const isQualityDimension = (value: unknown): value is ContestQualityDimension => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['id', 'label', 'evidence']) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.label) ||
    !isRecord(value.evidence)
  ) {
    return false;
  }

  const evidence = value.evidence;
  if (evidence.kind === 'score') {
    return hasExactKeys(evidence, ['kind', 'value']) &&
      typeof evidence.value === 'number' &&
      Number.isFinite(evidence.value) &&
      evidence.value >= 0 &&
      evidence.value <= 100;
  }
  if (evidence.kind === 'status') {
    return hasExactKeys(evidence, ['kind', 'value']) && isNonEmptyString(evidence.value);
  }
  if (evidence.kind !== 'defect-counts' || !hasExactKeys(evidence, ['kind', 'latent', 'discovered', 'fixed'])) {
    return false;
  }
  return ['latent', 'discovered', 'fixed'].every((key) =>
    typeof evidence[key] === 'number' &&
    Number.isSafeInteger(evidence[key]) &&
    (evidence[key] as number) >= 0,
  );
};

const isQualityAssessment = (value: unknown): value is ContestQualityAssessment => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['dimensions', 'overview']) ||
    !isDenseArray(value.dimensions) ||
    value.dimensions.length < 2 ||
    !value.dimensions.every(isQualityDimension) ||
    !isNonEmptyString(value.overview)
  ) {
    return false;
  }

  const dimensions = value.dimensions as readonly ContestQualityDimension[];
  return new Set(dimensions.map((dimension) => dimension.id)).size === dimensions.length;
};

const isRiskAssessment = (value: unknown): value is ContestRiskAssessment => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['evaluations', 'actualIncidents', 'potentialDefectCount', 'unexposedDefectCount', 'applicableExperienceUnits', 'experienceRiskMultiplier', 'totalImpact']) ||
    !isDenseArray(value.evaluations) ||
    !isDenseArray(value.actualIncidents) ||
    typeof value.potentialDefectCount !== 'number' || !Number.isSafeInteger(value.potentialDefectCount) || value.potentialDefectCount < 0 ||
    typeof value.unexposedDefectCount !== 'number' || !Number.isSafeInteger(value.unexposedDefectCount) || value.unexposedDefectCount < 0 ||
    value.unexposedDefectCount > value.potentialDefectCount ||
    typeof value.applicableExperienceUnits !== 'number' || !Number.isSafeInteger(value.applicableExperienceUnits) || value.applicableExperienceUnits < 0 ||
    typeof value.experienceRiskMultiplier !== 'number' || !Number.isFinite(value.experienceRiskMultiplier) || value.experienceRiskMultiplier < 0.5 || value.experienceRiskMultiplier > 1 ||
    (value.applicableExperienceUnits === 0 && value.experienceRiskMultiplier !== 1) ||
    typeof value.totalImpact !== 'number' || !Number.isFinite(value.totalImpact) || value.totalImpact < 0
  ) return false;

  const validEvaluation = (entry: unknown): boolean =>
    isRecord(entry) &&
    hasExactKeys(entry, ['defectId', 'defectType', 'severity', 'sourceStatus', 'probability', 'outcome']) &&
    isNonEmptyString(entry.defectId) &&
    ['data', 'statement', 'difficulty', 'quality'].includes(String(entry.defectType)) &&
    ['low', 'medium', 'high'].includes(String(entry.severity)) &&
    ['latent', 'discovered', 'fixed'].includes(String(entry.sourceStatus)) &&
    typeof entry.probability === 'number' && Number.isFinite(entry.probability) &&
    entry.probability >= 0 && entry.probability <= 1 &&
    ['prevented', 'occurred', 'not-occurred'].includes(String(entry.outcome));
  const validIncident = (entry: unknown): boolean =>
    isRecord(entry) &&
    hasExactKeys(entry, ['id', 'defectId', 'defectType', 'severity', 'impact']) &&
    isNonEmptyString(entry.id) && isNonEmptyString(entry.defectId) &&
    ['data', 'statement', 'difficulty', 'quality'].includes(String(entry.defectType)) &&
    ['low', 'medium', 'high'].includes(String(entry.severity)) &&
    typeof entry.impact === 'number' && Number.isFinite(entry.impact) && entry.impact >= 0;

  if (!value.evaluations.every(validEvaluation) || !value.actualIncidents.every(validIncident)) return false;
  const evaluations = value.evaluations as Array<Record<string, unknown>>;
  const incidents = value.actualIncidents as Array<Record<string, unknown>>;
  return evaluations.length === value.potentialDefectCount &&
    value.unexposedDefectCount === evaluations.filter((item) => item.sourceStatus === 'fixed').length &&
    new Set(evaluations.map((item) => item.defectId)).size === evaluations.length &&
    new Set(incidents.map((item) => item.id)).size === incidents.length &&
    incidents.every((incident) => evaluations.some((evaluation) =>
      evaluation.defectId === incident.defectId && evaluation.outcome === 'occurred',
    )) &&
    incidents.length === evaluations.filter((evaluation) => evaluation.outcome === 'occurred').length &&
    incidents.reduce((sum, incident) => sum + Number(incident.impact), 0) === value.totalImpact;
};

const isParticipationResult = (value: unknown): value is ContestParticipationResult => {
  if (!isRecord(value) || !hasExactKeys(value, ['source', 'expectedDemand', 'minimumDemand', 'maximumDemand', 'registeredParticipants'])) return false;
  if (!['simulated', 'historical-unavailable'].includes(String(value.source))) return false;
  const expected = value.expectedDemand;
  const minimum = value.minimumDemand;
  const maximum = value.maximumDemand;
  const registered = value.registeredParticipants;
  if (![expected, minimum, maximum].every((count) => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && count <= 1_000_000)) return false;
  if (typeof expected !== 'number' || typeof minimum !== 'number' || typeof maximum !== 'number' || minimum > expected || expected > maximum) return false;
  if (registered !== null && (typeof registered !== 'number' || !Number.isSafeInteger(registered) || registered < minimum || registered > maximum)) return false;
  return value.source !== 'historical-unavailable' || (expected === 0 && minimum === 0 && maximum === 0 && registered === null);
};

const isSiteReadinessCoverage = (value: unknown, staffing: boolean): boolean => {
  if (!isRecord(value)) return false;
  const keys = staffing
    ? ['requiredUnits', 'assignedUnits', 'shortfall']
    : ['requiredUnits', 'allocatedUnits', 'availableUnits', 'reservedUnits', 'shortfall'];
  if (!hasExactKeys(value, keys)) return false;
  const counts = keys.map((key) => value[key]);
  if (!counts.every((item) => typeof item === 'number' && Number.isSafeInteger(item) && item >= 0 && item <= 1_000_000)) return false;
  const required = value.requiredUnits as number;
  const reserved = (staffing ? value.assignedUnits : value.reservedUnits) as number;
  const shortfall = value.shortfall as number;
  if (shortfall !== Math.max(0, required - reserved)) return false;
  return staffing || ((value.availableUnits as number) <= (value.allocatedUnits as number) &&
    (value.reservedUnits as number) <= (value.availableUnits as number));
};

const isSiteReadinessSnapshot = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, [
    'assignmentId', 'examSiteId', 'provinceId', 'provinceName', 'cityId', 'cityName',
    'hostSchoolName', 'role', 'supportedStage', 'expectedParticipants', 'allocatedCapacity',
    'siteCapacitySnapshot', 'siteAvailableCapacitySnapshot', 'siteOperationalConditionSnapshot',
    'staffingReadinessSnapshot', 'partnershipStatusSnapshot', 'networkReliabilitySnapshot',
    'equipmentReliabilitySnapshot', 'staffingCoverage', 'equipmentCoverage', 'venueCoverage',
  ]) &&
  ['assignmentId', 'examSiteId', 'provinceId', 'provinceName', 'cityId', 'cityName', 'hostSchoolName'].every((key) => isNonEmptyString(value[key])) &&
  ['primary', 'additional'].includes(String(value.role)) &&
  ['csp-preliminary', 'csp-semifinal', 'noip', 'provincial-selection', 'noi', 'noi-summer-camp'].includes(String(value.supportedStage)) &&
  ['expectedParticipants', 'allocatedCapacity', 'siteCapacitySnapshot', 'siteAvailableCapacitySnapshot'].every((key) =>
    typeof value[key] === 'number' && Number.isSafeInteger(value[key]) && (value[key] as number) >= 0 && (value[key] as number) <= 1_000_000) &&
  (value.expectedParticipants as number) <= (value.allocatedCapacity as number) &&
  (value.allocatedCapacity as number) <= (value.siteAvailableCapacitySnapshot as number) &&
  (value.siteAvailableCapacitySnapshot as number) <= (value.siteCapacitySnapshot as number) &&
  ['unassessed', 'ready', 'restricted', 'suspended'].includes(String(value.siteOperationalConditionSnapshot)) &&
  ['unknown', 'adequate', 'shortfall'].includes(String(value.staffingReadinessSnapshot)) &&
  ['active', 'paused', 'unconfirmed'].includes(String(value.partnershipStatusSnapshot)) &&
  ['networkReliabilitySnapshot', 'equipmentReliabilitySnapshot'].every((key) =>
    typeof value[key] === 'number' && Number.isSafeInteger(value[key]) && (value[key] as number) >= 0 && (value[key] as number) <= 100) &&
  isSiteReadinessCoverage(value.staffingCoverage, true) &&
  isSiteReadinessCoverage(value.equipmentCoverage, false) &&
  isSiteReadinessCoverage(value.venueCoverage, false);

const isContestReport = (value: unknown): value is ContestPostmortemReport => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'id',
      'contestInstanceId',
      'definitionId',
      'generatedAt',
      'problemSettingProjectId',
      'problemSettingStatus',
      'problemSettingSnapshot',
      'performance',
      'participation',
      'resourceUsage',
      'siteReadinessSnapshot',
      'qualityAssessment',
      'riskAssessment',
      'experienceImpact',
      'externalImpact',
      'financialSettlementId',
      'longTermImpacts',
      'notes',
    ]) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.contestInstanceId) ||
    !isNonEmptyString(value.definitionId) ||
    !isIsoTimestamp(value.generatedAt) ||
    !isNonEmptyString(value.problemSettingProjectId) ||
    !['planned', 'working', 'awaiting-verification', 'awaiting-corrections', 'ready'].includes(String(value.problemSettingStatus)) ||
    (value.problemSettingSnapshot !== null && !isProblemSettingSnapshot(value.problemSettingSnapshot)) ||
    !isParticipationResult(value.participation) ||
    (value.resourceUsage !== null && !isResourceUsageAssessment(value.resourceUsage)) ||
    !isDenseArray(value.siteReadinessSnapshot) || !value.siteReadinessSnapshot.every(isSiteReadinessSnapshot) ||
    new Set((value.siteReadinessSnapshot as readonly Record<string, unknown>[]).map((item) => item.assignmentId)).size !== value.siteReadinessSnapshot.length ||
    new Set((value.siteReadinessSnapshot as readonly Record<string, unknown>[]).map((item) => item.examSiteId)).size !== value.siteReadinessSnapshot.length ||
    !isRecord(value.performance) ||
    !hasExactKeys(value.performance, ['status', 'scheduledAt', 'completedAt', 'issueCodes']) ||
    !['completed', 'degraded', 'not-held'].includes(String(value.performance.status)) ||
    !isGameTime(value.performance.scheduledAt) ||
    !isGameTime(value.performance.completedAt) ||
    !isDenseArray(value.performance.issueCodes) ||
    !value.performance.issueCodes.every(isNonEmptyString) ||
    new Set(value.performance.issueCodes).size !== value.performance.issueCodes.length ||
    (value.qualityAssessment !== null && !isQualityAssessment(value.qualityAssessment)) ||
    (value.riskAssessment !== null && !isRiskAssessment(value.riskAssessment)) ||
    (value.financialSettlementId !== null && !isNonEmptyString(value.financialSettlementId)) ||
    (value.externalImpact !== null && (
      !isRecord(value.externalImpact) ||
      !hasExactKeys(value.externalImpact, ['recognitionValue', 'opportunityGenerated']) ||
      typeof value.externalImpact.recognitionValue !== 'number' || !Number.isSafeInteger(value.externalImpact.recognitionValue) || value.externalImpact.recognitionValue < -10 || value.externalImpact.recognitionValue > 10 ||
      typeof value.externalImpact.opportunityGenerated !== 'boolean'
    )) ||
    (value.experienceImpact !== null && (
      !isRecord(value.experienceImpact) ||
      !hasExactKeys(value.experienceImpact, ['units', 'qualityScore', 'scale', 'complexity', 'outcomeMultiplier']) ||
      typeof value.experienceImpact.units !== 'number' || !Number.isSafeInteger(value.experienceImpact.units) || value.experienceImpact.units <= 0 ||
      typeof value.experienceImpact.qualityScore !== 'number' || !Number.isFinite(value.experienceImpact.qualityScore) || value.experienceImpact.qualityScore < 0 || value.experienceImpact.qualityScore > 100 ||
      typeof value.experienceImpact.scale !== 'number' || !Number.isFinite(value.experienceImpact.scale) || value.experienceImpact.scale < 1 || value.experienceImpact.scale > 10 ||
      typeof value.experienceImpact.complexity !== 'number' || !Number.isFinite(value.experienceImpact.complexity) || value.experienceImpact.complexity < 0 || value.experienceImpact.complexity > 1 ||
      typeof value.experienceImpact.outcomeMultiplier !== 'number' || !Number.isFinite(value.experienceImpact.outcomeMultiplier) || value.experienceImpact.outcomeMultiplier < 0 || value.experienceImpact.outcomeMultiplier > 2
    )) ||
    !isDenseArray(value.longTermImpacts) ||
    !value.longTermImpacts.every((impact: unknown) =>
      isRecord(impact) &&
      hasExactKeys(impact, ['id', 'category', 'description', 'value']) &&
      isNonEmptyString(impact.id) &&
      ['organizational-experience', 'external-recognition', 'cooperation-opportunity'].includes(String(impact.category)) &&
      isNonEmptyString(impact.description) &&
      typeof impact.value === 'number' &&
      Number.isFinite(impact.value),
    ) ||
    !isDenseArray(value.notes) ||
    value.notes.length === 0 ||
    !value.notes.every((note: unknown) =>
      isRecord(note) &&
      hasExactKeys(note, ['kind', 'text']) &&
      ['fact', 'assessment', 'inference'].includes(String(note.kind)) &&
      isNonEmptyString(note.text),
    )
  ) {
    return false;
  }

  const status = value.performance.status;
  const participation = value.participation as ContestParticipationResult;
  if (participation.source === 'simulated' && ((status === 'not-held' && participation.registeredParticipants !== null) || ((status === 'completed' || status === 'degraded') && participation.registeredParticipants === null))) return false;
  if ((status === 'not-held' && value.resourceUsage !== null &&
       (value.resourceUsage as ContestResourceUsageAssessment).source !== 'historical-unavailable') ||
      ((status === 'completed' || status === 'degraded') && value.resourceUsage === null)) return false;
  const hasAssessment = value.qualityAssessment !== null;
  const hasSnapshot = value.problemSettingSnapshot !== null;
  const experienceImpacts = (value.longTermImpacts as readonly Record<string, unknown>[]).filter(
    (impact) => impact.category === 'organizational-experience',
  );
  const recognitionImpacts = (value.longTermImpacts as readonly Record<string, unknown>[]).filter(
    (impact) => impact.category === 'external-recognition',
  );
  const opportunityImpacts = (value.longTermImpacts as readonly Record<string, unknown>[]).filter(
    (impact) => impact.category === 'cooperation-opportunity',
  );
  if (
    (value.externalImpact === null && (recognitionImpacts.length !== 0 || opportunityImpacts.length !== 0)) ||
    (value.externalImpact !== null && (recognitionImpacts.length !== 1 || recognitionImpacts[0]?.value !== (value.externalImpact as Record<string, unknown>).recognitionValue ||
      opportunityImpacts.length !== ((value.externalImpact as Record<string, unknown>).opportunityGenerated ? 1 : 0))) ||
    (value.experienceImpact === null && experienceImpacts.length !== 0) ||
    (value.experienceImpact !== null &&
      (experienceImpacts.length !== 1 ||
        experienceImpacts[0]?.value !== (value.experienceImpact as Record<string, unknown>).units))
  ) return false;
  return (
    (status === 'not-held' && !hasAssessment && !hasSnapshot &&
      (value.problemSettingStatus !== 'ready' || value.performance.issueCodes.includes('resources-not-ready') || value.performance.issueCodes.includes('exam-sites-not-ready')) &&
      value.riskAssessment === null && value.experienceImpact === null) ||
    ((status === 'completed' || status === 'degraded') && hasAssessment && hasSnapshot &&
      value.problemSettingStatus === 'ready')
  );
};

export const isValidContestState = (value: unknown): value is ContestState => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['instances', 'reports']) ||
    !isDenseArray(value.instances) ||
    !value.instances.every(isContestInstance) ||
    !isDenseArray(value.reports) ||
    !value.reports.every(isContestReport)
  ) {
    return false;
  }

  const instances = value.instances as readonly ContestInstance[];
  const reports = value.reports as readonly ContestPostmortemReport[];
  return (
    new Set(instances.map((instance) => instance.id)).size === instances.length &&
    new Set(instances.map((instance) => `${instance.definitionId}:${instance.seasonId}`)).size === instances.length &&
    new Set(reports.map((report) => report.id)).size === reports.length &&
    new Set(reports.map((report) => report.contestInstanceId)).size === reports.length &&
    reports.every((report) => {
      const instance = instances.find((item) => item.id === report.contestInstanceId);
      if (!instance) return false;
      const rules = instance.definitionSnapshot.demandRules;
      const usage = report.resourceUsage;
      if (report.participation.expectedDemand !== rules.expectedParticipants ||
          report.participation.minimumDemand !== Math.max(0, rules.expectedParticipants - rules.maxDeviation) ||
          report.participation.maximumDemand !== rules.expectedParticipants + rules.maxDeviation) return false;
      if (report.performance.status === 'not-held') return usage === null || usage.source === 'historical-unavailable';
      if (!usage || usage.source === 'historical-unavailable') return usage !== null;
      if (usage.participants === null ||
          usage.participants !== report.participation.registeredParticipants ||
          usage.staffingServiceUnits !== instance.staffingAssignments.reduce((sum, assignment) => sum + assignment.units, 0)) return false;
      const costs = instance.definitionSnapshot.operatingCostRules;
      const expectedCosts = {
        fixed: costs.fixedCost,
        participation: usage.participants * costs.costPerParticipant,
        personnel: usage.staffingServiceUnits * costs.personnelServiceCostPerUnit,
        equipment: usage.reservationUnits.equipment * costs.equipmentReservationCostPerUnit,
        venue: usage.reservationUnits.venue * costs.venueReservationCostPerUnit,
      };
      const expectedTotal = expectedCosts.fixed + expectedCosts.participation + expectedCosts.personnel + expectedCosts.equipment + expectedCosts.venue;
      return Number.isSafeInteger(expectedTotal) &&
        usage.costBreakdown.fixed === expectedCosts.fixed &&
        usage.costBreakdown.participation === expectedCosts.participation &&
        usage.costBreakdown.personnel === expectedCosts.personnel &&
        usage.costBreakdown.equipment === expectedCosts.equipment &&
        usage.costBreakdown.venue === expectedCosts.venue &&
        usage.costBreakdown.total === expectedTotal;
    })
  );
};


const defaultExternalImpactRules = {
  qualityBaseline: 70, qualityWeight: 0.1, completedBonus: 1, degradedPenalty: 1,
  notHeldPenalty: 2, incidentPenaltyPerImpact: 0.5, maxChange: 5, cooperationOpportunityThreshold: 3,
} as const;

/** Validate v5 contest data after adding neutral v6 experience metadata and v7 defaults. */
export const isValidContestStateV5 = (value: unknown): boolean => {
  if (!isRecord(value) || !hasExactKeys(value, ['instances', 'reports']) ||
      !isDenseArray(value.instances) || !isDenseArray(value.reports)) return false;
  const instances = value.instances.map((instance) => {
    if (!isRecord(instance) || !isRecord(instance.definitionSnapshot) ||
        !isRecord(instance.definitionSnapshot.experienceRules)) return instance;
    return {
      ...instance,
      staffingAssignments: [],
      definitionSnapshot: {
        ...instance.definitionSnapshot,
        resourceRequirements: [],
        demandRules: { expectedParticipants: 0, maxDeviation: 0 },
        operatingCostRules: defaultOperatingCostRules,
        experienceRules: { ...instance.definitionSnapshot.experienceRules, riskReductionPerUnit: 0.005, maxRiskReduction: 0.25 },
        externalImpactRules: defaultExternalImpactRules,
      },
    };
  });
  const reports = value.reports.map((report) => {
    if (!isRecord(report)) return report;
    if (report.riskAssessment === null || !isRecord(report.riskAssessment)) {
      return { ...report, participation: { source: 'historical-unavailable', expectedDemand: 0, minimumDemand: 0, maximumDemand: 0, registeredParticipants: null }, resourceUsage: historicalResourceUsage, siteReadinessSnapshot: [], externalImpact: null, financialSettlementId: null };
    }
    return {
      ...report,
      riskAssessment: { ...report.riskAssessment, applicableExperienceUnits: 0, experienceRiskMultiplier: 1 },
      participation: { source: 'historical-unavailable', expectedDemand: 0, minimumDemand: 0, maximumDemand: 0, registeredParticipants: null },
      resourceUsage: historicalResourceUsage,
      siteReadinessSnapshot: [],
      externalImpact: null,
      financialSettlementId: null,
    };
  });
  return isValidContestState({ instances, reports });
};

/** Validate the pre-risk schema used by version 4 save files. */
export const isValidContestStateV4 = (value: unknown): boolean => {
  if (!isRecord(value) || !hasExactKeys(value, ['instances', 'reports']) ||
      !isDenseArray(value.instances) || !isDenseArray(value.reports)) return false;
  const instances = value.instances.map((instance) => {
    if (!isRecord(instance) || !isRecord(instance.definitionSnapshot)) return instance;
    return {
      ...instance,
      staffingAssignments: [],
      definitionSnapshot: {
        ...instance.definitionSnapshot,
        resourceRequirements: [],
        demandRules: { expectedParticipants: 0, maxDeviation: 0 },
        operatingCostRules: defaultOperatingCostRules,
        riskRules: {
          probabilityBySeverity: { low: 0.08, medium: 0.2, high: 0.4 },
          verifiedMultiplier: 0.65, skippedMultiplier: 1,
          impactBySeverity: { low: 1, medium: 3, high: 6 },
        },
        experienceRules: {
          baseUnits: 4, scale: 3, scaleWeight: 2, complexityWeight: 3,
          qualityWeight: 5, completedMultiplier: 1, degradedMultiplier: 0.75,
          riskReductionPerUnit: 0.005, maxRiskReduction: 0.25,
        },
        externalImpactRules: defaultExternalImpactRules,
      },
    };
  });
  const reports = value.reports.map((report) =>
    isRecord(report) ? { ...report, participation: { source: 'historical-unavailable', expectedDemand: 0, minimumDemand: 0, maximumDemand: 0, registeredParticipants: null }, resourceUsage: historicalResourceUsage, siteReadinessSnapshot: [], riskAssessment: null, experienceImpact: null, externalImpact: null, financialSettlementId: null } : report,
  );
  return isValidContestState({ instances, reports });
};
