import { isValidGameTime } from '../shared/game-time';
import type {
  DecisionChoice,
  MonthlyReport,
  MonthlyResolution,
  PendingDecision,
  ScheduledTask,
  SeasonArchive,
  TaskOutcome,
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
    const keys = Reflect.ownKeys(value);
    const hasOnlyIndicesAndLength =
      keys.length === value.length + 1 &&
      keys.includes('length') &&
      Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);
    const valid = hasOnlyIndicesAndLength && value.every((item) => isJsonValue(item, seen));
    seen.delete(value);
    return valid;
  }

  if (!isPlainRecord(value)) return false;
  const keys = Reflect.ownKeys(value);
  const valid = keys.length === Object.keys(value).length && keys.every((key) => {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return Boolean(descriptor?.enumerable && 'value' in descriptor && isJsonValue(descriptor.value, seen));
  });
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
  value.id.trim().length > 0 &&
  isString(value.label) &&
  value.label.trim().length > 0;

const isPendingDecision = (value: unknown): value is PendingDecision =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'taskId', 'title', 'description', 'choices']) &&
  isString(value.id) &&
  value.id.trim().length > 0 &&
  isString(value.taskId) &&
  value.taskId.trim().length > 0 &&
  isString(value.title) &&
  value.title.trim().length > 0 &&
  isString(value.description) &&
  Array.isArray(value.choices) &&
  value.choices.length > 0 &&
  value.choices.every(isDecisionChoice) &&
  new Set(value.choices.map((choice) => choice.id)).size === value.choices.length;

const isTaskOutcome = (value: unknown): value is TaskOutcome => {
  if (!isPlainRecord(value) || !hasExactKeys(value, ['kind', 'code', 'message'])) return false;
  return (
    (value.kind === 'completed' || value.kind === 'business-failed') &&
    (value.kind === 'completed' ? value.code === null : isString(value.code) && value.code.length > 0) &&
    isString(value.message)
  );
};

const isTaskDependency = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['taskId', 'kind']) &&
  isString(value.taskId) &&
  value.taskId.trim().length > 0 &&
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
  const consistent =
    (value.status === 'planned' && value.outcome === null) ||
    (value.status === 'completed' && isTaskOutcome(value.outcome) && value.outcome.kind === 'completed') ||
    (value.status === 'business-failed' && isTaskOutcome(value.outcome) && value.outcome.kind === 'business-failed');

  return (
    isString(value.id) &&
    value.id.trim().length > 0 &&
    isValidGameTime(value.due) &&
    isString(value.kind) &&
    value.kind.trim().length > 0 &&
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
  value.taskId.trim().length > 0 &&
  (value.status === 'completed' || value.status === 'business-failed') &&
  isString(value.message) &&
  (value.code === null || isString(value.code)) &&
  ((value.status === 'completed' && value.code === null) ||
    (value.status === 'business-failed' && isString(value.code) && value.code.trim().length > 0));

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
      value.decisionResponse.decisionId.trim().length > 0 &&
      isString(value.decisionResponse.choiceId) &&
      value.decisionResponse.choiceId.trim().length > 0);

  const validError =
    value.error === null ||
    (isPlainRecord(value.error) &&
      hasExactKeys(value.error, ['taskId', 'message']) &&
      isString(value.error.taskId) &&
      value.error.taskId.trim().length > 0 &&
      isString(value.error.message));

  if (
    !isString(value.id) ||
    value.id.trim().length === 0 ||
    !isValidGameTime(value.targetTime) ||
    !Array.isArray(value.planSnapshot) ||
    !value.planSnapshot.every(isValidScheduledTask) ||
    !Array.isArray(value.taskOrder) ||
    !value.taskOrder.every(isString) ||
    new Set(value.taskOrder).size !== value.taskOrder.length ||
    typeof value.nextTaskIndex !== 'number' ||
    !Number.isInteger(value.nextTaskIndex) ||
    value.nextTaskIndex < 0 ||
    value.nextTaskIndex > value.taskOrder.length ||
    !Array.isArray(value.results) ||
    !value.results.every(isTaskExecutionRecord) ||
    new Set(value.results.map((result) => result.taskId)).size !== value.results.length ||
    (value.pendingDecision !== null && !isPendingDecision(value.pendingDecision)) ||
    !validDecisionResponse ||
    !validError
  ) {
    return false;
  }

  const snapshotIds = value.planSnapshot.map((task) => task.id);
  const orderedPrefix = value.taskOrder.slice(0, value.nextTaskIndex);
  const resultIds = value.results.map((result) => result.taskId);
  const activeTaskId = value.taskOrder[value.nextTaskIndex];

  return (
    snapshotIds.length === value.taskOrder.length &&
    snapshotIds.every((id) => value.taskOrder.includes(id)) &&
    value.planSnapshot.every((task) =>
      task.status === 'planned' &&
      task.due.year === value.targetTime.year &&
      task.due.month === value.targetTime.month,
    ) &&
    resultIds.length === value.nextTaskIndex &&
    resultIds.every((id, index) => id === orderedPrefix[index]) &&
    (value.pendingDecision === null || value.pendingDecision.taskId === activeTaskId) &&
    (value.error === null || value.error.taskId === activeTaskId) &&
    (value.decisionResponse === null || activeTaskId !== undefined)
  );
};

const isMonthlyReport = (value: unknown): value is MonthlyReport =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'year', 'month', 'completedTaskIds', 'businessFailedTaskIds', 'taskResults', 'summary']) &&
  isString(value.id) &&
  typeof value.year === 'number' &&
  Number.isInteger(value.year) &&
  value.year >= 1 &&
  typeof value.month === 'number' &&
  Number.isInteger(value.month) &&
  value.month >= 1 &&
  value.month <= 12 &&
  isStringArray(value.completedTaskIds) &&
  isStringArray(value.businessFailedTaskIds) &&
  Array.isArray(value.taskResults) &&
  value.taskResults.every(isTaskExecutionRecord) &&
  new Set(value.completedTaskIds).size === value.completedTaskIds.length &&
  new Set(value.businessFailedTaskIds).size === value.businessFailedTaskIds.length &&
  value.completedTaskIds.every((id) => !value.businessFailedTaskIds.includes(id)) &&
  value.taskResults.length === value.completedTaskIds.length + value.businessFailedTaskIds.length &&
  value.taskResults.every((result) =>
    result.status === 'completed'
      ? value.completedTaskIds.includes(result.taskId)
      : value.businessFailedTaskIds.includes(result.taskId),
  ) &&
  value.id === `report-${value.year}-${String(value.month).padStart(2, '0')}` &&
  isString(value.summary);

const isSeasonArchive = (value: unknown): value is SeasonArchive =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'startYear', 'endYear', 'monthlyReportIds']) &&
  isString(value.id) &&
  typeof value.startYear === 'number' &&
  Number.isInteger(value.startYear) &&
  value.startYear >= 1 &&
  typeof value.endYear === 'number' &&
  Number.isInteger(value.endYear) &&
  value.endYear === value.startYear + 1 &&
  value.id === `${value.startYear}-${value.endYear}` &&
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

  if (
    !validPhase ||
    !Array.isArray(value.scheduledTasks) ||
    !value.scheduledTasks.every(isValidScheduledTask) ||
    new Set(value.scheduledTasks.map((task) => task.id)).size !== value.scheduledTasks.length ||
    !resolutionValid ||
    !phaseConsistent ||
    !Array.isArray(value.monthlyReports) ||
    !value.monthlyReports.every(isMonthlyReport) ||
    new Set(value.monthlyReports.map((report) => report.id)).size !== value.monthlyReports.length ||
    !Array.isArray(value.seasonArchives) ||
    !value.seasonArchives.every(isSeasonArchive) ||
    new Set(value.seasonArchives.map((archive) => archive.id)).size !== value.seasonArchives.length
  ) {
    return false;
  }

  const scheduledTasks = value.scheduledTasks as readonly ScheduledTask[];
  const taskById = new Map(scheduledTasks.map((task) => [task.id, task]));
  for (const task of scheduledTasks) {
    if (task.status !== 'planned') continue;
    for (const dependency of task.dependencies) {
      const prerequisite = taskById.get(dependency.taskId);
      if (!prerequisite) return false;
      const taskMonth = task.due.year * 12 + task.due.month;
      const prerequisiteMonth = prerequisite.due.year * 12 + prerequisite.due.month;
      if (dependency.kind === 'hard' && prerequisiteMonth > taskMonth) return false;
    }
  }

  const reports = value.monthlyReports as readonly MonthlyReport[];
  const reportIds = new Set(reports.map((report) => report.id));
  const archives = value.seasonArchives as readonly SeasonArchive[];
  if (archives.some((archive) => archive.monthlyReportIds.some((id) => !reportIds.has(id)))) {
    return false;
  }

  if (resolution !== null && isMonthlyResolution(resolution)) {
    const snapshot = resolution.planSnapshot;
    const snapshotIds = new Set(snapshot.map((task) => task.id));
    if (snapshot.some((task) => !taskById.has(task.id))) return false;
    if (resolution.results.some((result) => {
      const task = taskById.get(result.taskId);
      return !task || task.status !== result.status;
    })) return false;
  }

  return true;
};
