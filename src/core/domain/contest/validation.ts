import { isValidGameTime } from '../shared/game-time';
import { getCoreOiCalendar } from '../time/types';
import type {
  ContestEvaluationDimensionDefinition,
  ContestDefinition,
  ContestInstance,
  ContestPostmortemReport,
  ContestQualityAssessment,
  ContestQualityDimension,
  ContestState,
  ProblemSettingSnapshot,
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

const isEvaluationDimensionDefinition = (
  value: unknown,
): value is ContestEvaluationDimensionDefinition =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'label', 'source']) &&
  isNonEmptyString(value.id) &&
  isNonEmptyString(value.label) &&
  evaluationSources.includes(value.source as (typeof evaluationSources)[number]);

export const isValidContestDefinition = (value: unknown): value is ContestDefinition => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['id', 'name', 'calendarEntryId', 'evaluationDimensions']) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name) ||
    !isNonEmptyString(value.calendarEntryId) ||
    !isDenseArray(value.evaluationDimensions) ||
    value.evaluationDimensions.length < 2 ||
    !value.evaluationDimensions.every(isEvaluationDimensionDefinition)
  ) {
    return false;
  }

  const dimensions = value.evaluationDimensions as ContestEvaluationDimensionDefinition[];
  return (
    new Set(dimensions.map((dimension) => dimension.id)).size === dimensions.length &&
    new Set(dimensions.map((dimension) => dimension.source)).size === dimensions.length
  );
};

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
      'qualityAssessment',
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
    !isRecord(value.performance) ||
    !hasExactKeys(value.performance, ['status', 'scheduledAt', 'completedAt', 'issueCodes']) ||
    !['completed', 'degraded', 'not-held'].includes(String(value.performance.status)) ||
    !isGameTime(value.performance.scheduledAt) ||
    !isGameTime(value.performance.completedAt) ||
    !isDenseArray(value.performance.issueCodes) ||
    !value.performance.issueCodes.every(isNonEmptyString) ||
    new Set(value.performance.issueCodes).size !== value.performance.issueCodes.length ||
    (value.qualityAssessment !== null && !isQualityAssessment(value.qualityAssessment)) ||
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
  const hasAssessment = value.qualityAssessment !== null;
  const hasSnapshot = value.problemSettingSnapshot !== null;
  return (
    (status === 'not-held' && !hasAssessment && !hasSnapshot && value.problemSettingStatus !== 'ready') ||
    ((status === 'completed' || status === 'degraded') && hasAssessment && hasSnapshot && value.problemSettingStatus === 'ready')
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
    new Set(reports.map((report) => report.contestInstanceId)).size === reports.length
  );
};
