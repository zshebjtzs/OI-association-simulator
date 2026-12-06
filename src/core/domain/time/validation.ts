import { isValidGameTime } from '../shared/game-time';
import type {
  DecisionChoice,
  MonthlyReport,
  MonthlyResolution,
  PendingDecision,
  ScheduledTask,
  SeasonArchive,
  TaskExecutionRecord,
  TimeEngineState,
} from './types';

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const isJsonValue = (value: unknown, seen = new Set<object>()): boolean => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;

  if (seen.has(value)) return false;
  seen.add(value);

  if (Array.isArray(value)) {
    const valid = value.every((item) => isJsonValue(item, seen));
    seen.delete(value);
    return valid;
  }

  if (!isPlainRecord(value)) return false;
  const valid = Reflect.ownKeys(value).every(
    (key) => typeof key === 'string' && isJsonValue(value[key], seen),
  );
  seen.delete(value);
  return valid;
};

const isString = (value: unknown): value is string => typeof value === 'string';
const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isString);

const isDecisionChoice = (value: unknown): value is DecisionChoice =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'label']) &&
  isString(value.id) &&
  value.id.length > 0 &&
  isString(value.label) &&
  value.label.length > 0;

const isPendingDecision = (value: unknown): value is PendingDecision =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'taskId', 'title', 'description', 'choices']) &&
  isString(value.id) &&
  value.id.length > 0 &&
  isString(value.taskId) &&
  value.taskId.length > 0 &&
  isString(value.title) &&
  isString(value.description) &&
  Array.isArray(value.choices) &&
  value.choices.length > 0 &&
  value.choices.every(isDecisionChoice) &&
  new Set(value.choices.map((choice) => choice.id)).size === value.choices.length;

const isTaskOutcome = (value: unknown): boolean => {
  if (!isPlainRecord(value) || !hasExactKeys(value, ['kind', 'code', 'message'])) return false;
  return (
    (value.kind === 'completed' || value.kind === 'business-failed') &&
    (value.code === null || isString(value.code)) &&
    isString(value.message)
  );
};

const isTaskDependency = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['taskId', 'kind']) &&
  isString(value.taskId) &&
  value.taskId.length > 0 &&
  (value.kind === 'hard' || value.kind === 'soft');

export const isValidScheduledTask = (value: unknown): value is ScheduledTask => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['id', 'due', 'kind', 'priority', 'dependencies', 'payload', 'status', 'outcome'])
  ) {
    return false;
  }

  const validStatus = value.status === 'planned' || value.status === 'completed' || value.status === 'business-failed';
  const validOutcome = value.outcome === null || isTaskOutcome(value.outcome);
  const consistent = (value.status === 'planned') === (value.outcome === null);

  return (
    isString(value.id) &&
    value.id.length > 0 &&
    isValidGameTime(value.due) &&
    isString(value.kind) &&
    value.kind.length > 0 &&
    typeof value.priority === 'number' &&
    Number.isFinite(value.priority) &&
    Array.isArray(value.dependencies) &&
    value.dependencies.every(isTaskDependency) &&
    new Set(value.dependencies.map((dependency) => dependency.taskId)).size === value.dependencies.length &&
    isJsonValue(value.payload) &&
    validStatus &&
    validOutcome &&
    consistent
  );
};

const isTaskExecutionRecord = (value: unknown): value is TaskExecutionRecord =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['taskId', 'status', 'message', 'code']) &&
  isString(value.taskId) &&
  value.taskId.length > 0 &&
  (value.status === 'completed' || value.status === 'business-failed') &&
  isString(value.message) &&
  (value.code === null || isString(value.code));

const isMonthlyResolution = (value: unknown): value is MonthlyResolution => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, [
      'id',
      'targetTime',
      'planSnapshot',
      'taskOrder',
      'nextTaskIndex',
      'results',
      'pendingDecision',
      'decisionResponse',
      'error',
    ])
  ) {
    return false;
  }

  const validDecisionResponse =
    value.decisionResponse === null ||
    (isPlainRecord(value.decisionResponse) &&
      hasExactKeys(value.decisionResponse, ['decisionId', 'choiceId']) &&
      isString(value.decisionResponse.decisionId) &&
      isString(value.decisionResponse.choiceId));

  const validError =
    value.error === null ||
    (isPlainRecord(value.error) &&
      hasExactKeys(value.error, ['taskId', 'message']) &&
      isString(value.error.taskId) &&
      isString(value.error.message));

  return (
    isString(value.id) &&
    value.id.length > 0 &&
    isValidGameTime(value.targetTime) &&
    Array.isArray(value.planSnapshot) &&
    value.planSnapshot.every(isValidScheduledTask) &&
    Array.isArray(value.taskOrder) &&
    value.taskOrder.every(isString) &&
    new Set(value.taskOrder).size === value.taskOrder.length &&
    typeof value.nextTaskIndex === 'number' &&
    Number.isInteger(value.nextTaskIndex) &&
    value.nextTaskIndex >= 0 &&
    value.nextTaskIndex <= value.taskOrder.length &&
    Array.isArray(value.results) &&
    value.results.every(isTaskExecutionRecord) &&
    new Set(value.results.map((result) => result.taskId)).size === value.results.length &&
    (value.pendingDecision === null || isPendingDecision(value.pendingDecision)) &&
    validDecisionResponse &&
    validError
  );
};

const isMonthlyReport = (value: unknown): value is MonthlyReport =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'year', 'month', 'completedTaskIds', 'businessFailedTaskIds', 'summary']) &&
  isString(value.id) &&
  Number.isInteger(value.year) &&
  typeof value.year === 'number' &&
  value.year >= 1 &&
  Number.isInteger(value.month) &&
  typeof value.month === 'number' &&
  value.month >= 1 &&
  value.month <= 12 &&
  isStringArray(value.completedTaskIds) &&
  isStringArray(value.businessFailedTaskIds) &&
  isString(value.summary);

const isSeasonArchive = (value: unknown): value is SeasonArchive =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'startYear', 'endYear', 'monthlyReportIds']) &&
  isString(value.id) &&
  Number.isInteger(value.startYear) &&
  typeof value.startYear === 'number' &&
  value.startYear >= 1 &&
  Number.isInteger(value.endYear) &&
  typeof value.endYear === 'number' &&
  value.endYear === value.startYear + 1 &&
  isStringArray(value.monthlyReportIds) &&
  new Set(value.monthlyReportIds).size === value.monthlyReportIds.length;

export const isValidTimeEngineState = (value: unknown): value is TimeEngineState => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['phase', 'scheduledTasks', 'resolution', 'monthlyReports', 'seasonArchives'])
  ) {
    return false;
  }

  const validPhase =
    value.phase === 'free' ||
    value.phase === 'resolving' ||
    value.phase === 'awaiting-decision' ||
    value.phase === 'error-paused';

  const resolutionValid = value.resolution === null || isMonthlyResolution(value.resolution);
  const resolution = value.resolution;
  const hasPendingDecision = resolution !== null && isMonthlyResolution(resolution) && resolution.pendingDecision !== null;
  const hasError = resolution !== null && isMonthlyResolution(resolution) && resolution.error !== null;
  const phaseConsistent =
    (value.phase === 'free') === (resolution === null) &&
    (value.phase === 'awaiting-decision') === hasPendingDecision &&
    (value.phase === 'error-paused') === hasError &&
    (value.phase === 'resolving') === (resolution !== null && !hasPendingDecision && !hasError);

  return (
    validPhase &&
    Array.isArray(value.scheduledTasks) &&
    value.scheduledTasks.every(isValidScheduledTask) &&
    new Set(value.scheduledTasks.map((task) => task.id)).size === value.scheduledTasks.length &&
    resolutionValid &&
    phaseConsistent &&
    Array.isArray(value.monthlyReports) &&
    value.monthlyReports.every(isMonthlyReport) &&
    new Set(value.monthlyReports.map((report) => report.id)).size === value.monthlyReports.length &&
    Array.isArray(value.seasonArchives) &&
    value.seasonArchives.every(isSeasonArchive) &&
    new Set(value.seasonArchives.map((archive) => archive.id)).size === value.seasonArchives.length
  );
};
