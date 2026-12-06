import { isValidGameTime } from '../shared/game-time';
import type { GameTime } from '../shared/game-time';
import type {
  DecisionChoice,
  DecisionResponse,
  MonthlyReport,
  MonthlyResolution,
  PendingDecision,
  ResolutionError,
  ScheduledTask,
  SeasonArchive,
  TaskExecutionRecord,
  TaskOutcome,
  TaskDependency,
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

const isDenseArray = (value: unknown): value is unknown[] => {
  if (!Array.isArray(value)) return false;
  const keys = Reflect.ownKeys(value);
  return (
    keys.length === value.length + 1 &&
    keys.includes('length') &&
    Object.keys(value).length === value.length &&
    Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean)
  );
};

const isStrictGameTime = (value: unknown): value is GameTime =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['year', 'month']) &&
  isValidGameTime(value);

export const isJsonValue = (value: unknown, seen = new Set<object>()): boolean => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;

  if (seen.has(value)) return false;
  seen.add(value);

  if (Array.isArray(value)) {
    const valid = isDenseArray(value) && value.every((item) => isJsonValue(item, seen));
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
  isDenseArray(value) && value.every(isString);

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
  isDenseArray(value.choices) &&
  value.choices.length > 0 &&
  value.choices.every(isDecisionChoice) &&
  new Set(value.choices.map((choice) => choice.id)).size === value.choices.length;

const isTaskOutcome = (value: unknown): value is TaskOutcome => {
  if (!isPlainRecord(value) || !hasExactKeys(value, ['kind', 'code', 'message'])) return false;
  return (
    (value.kind === 'completed' || value.kind === 'business-failed') &&
    (value.kind === 'completed'
      ? value.code === null
      : isString(value.code) && value.code.trim().length > 0) &&
    isString(value.message)
  );
};

const isTaskDependency = (value: unknown): value is TaskDependency =>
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
    isStrictGameTime(value.due) &&
    isString(value.kind) &&
    value.kind.trim().length > 0 &&
    typeof value.priority === 'number' &&
    Number.isFinite(value.priority) &&
    isDenseArray(value.dependencies) &&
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
  ((value.status === 'completed' && value.code === null) ||
    (value.status === 'business-failed' && isString(value.code) && value.code.trim().length > 0));

const isDecisionResponse = (value: unknown): value is DecisionResponse =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['decisionId', 'choiceId']) &&
  isString(value.decisionId) &&
  value.decisionId.trim().length > 0 &&
  isString(value.choiceId) &&
  value.choiceId.trim().length > 0;

const isResolutionError = (value: unknown): value is ResolutionError =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['taskId', 'message']) &&
  isString(value.taskId) &&
  value.taskId.trim().length > 0 &&
  isString(value.message);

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
    ]) ||
    !isString(value.id) ||
    value.id.trim().length === 0 ||
    !isStrictGameTime(value.targetTime) ||
    !isDenseArray(value.planSnapshot) ||
    !value.planSnapshot.every(isValidScheduledTask) ||
    !isDenseArray(value.taskOrder) ||
    !value.taskOrder.every(isString) ||
    new Set(value.taskOrder).size !== value.taskOrder.length ||
    typeof value.nextTaskIndex !== 'number' ||
    !Number.isInteger(value.nextTaskIndex) ||
    value.nextTaskIndex < 0 ||
    value.nextTaskIndex > value.taskOrder.length ||
    !isDenseArray(value.results) ||
    !value.results.every(isTaskExecutionRecord) ||
    new Set(value.results.map((result) => result.taskId)).size !== value.results.length ||
    (value.pendingDecision !== null && !isPendingDecision(value.pendingDecision)) ||
    (value.decisionResponse !== null && !isDecisionResponse(value.decisionResponse)) ||
    (value.error !== null && !isResolutionError(value.error))
  ) {
    return false;
  }

  const planSnapshot = value.planSnapshot as readonly ScheduledTask[];
  const taskOrder = value.taskOrder as readonly string[];
  const results = value.results as readonly TaskExecutionRecord[];
  const targetTime = value.targetTime as GameTime;
  const pendingDecision = value.pendingDecision as PendingDecision | null;
  const decisionResponse = value.decisionResponse as DecisionResponse | null;
  const error = value.error as ResolutionError | null;

  const snapshotIds = planSnapshot.map((task) => task.id);
  const orderedPrefix = taskOrder.slice(0, value.nextTaskIndex);
  const resultIds = results.map((result) => result.taskId);
  const activeTaskId = taskOrder[value.nextTaskIndex];

  return (
    snapshotIds.length === taskOrder.length &&
    snapshotIds.every((id) => taskOrder.includes(id)) &&
    planSnapshot.every((task) =>
      task.status === 'planned' &&
      task.due.year === targetTime.year &&
      task.due.month === targetTime.month,
    ) &&
    resultIds.length === value.nextTaskIndex &&
    resultIds.every((id, index) => id === orderedPrefix[index]) &&
    (pendingDecision === null || pendingDecision.taskId === activeTaskId) &&
    (error === null || error.taskId === activeTaskId) &&
    (decisionResponse === null || activeTaskId !== undefined)
  );
};

const isMonthlyReport = (value: unknown): value is MonthlyReport => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['id', 'year', 'month', 'completedTaskIds', 'businessFailedTaskIds', 'taskResults', 'summary']) ||
    !isString(value.id) ||
    typeof value.year !== 'number' ||
    !Number.isInteger(value.year) ||
    value.year < 1 ||
    typeof value.month !== 'number' ||
    !Number.isInteger(value.month) ||
    value.month < 1 ||
    value.month > 12 ||
    !isStringArray(value.completedTaskIds) ||
    !isStringArray(value.businessFailedTaskIds) ||
    !isDenseArray(value.taskResults) ||
    !value.taskResults.every(isTaskExecutionRecord) ||
    !isString(value.summary)
  ) {
    return false;
  }

  const completedTaskIds = value.completedTaskIds as readonly string[];
  const businessFailedTaskIds = value.businessFailedTaskIds as readonly string[];
  const taskResults = value.taskResults as readonly TaskExecutionRecord[];

  return (
    new Set(completedTaskIds).size === completedTaskIds.length &&
    new Set(businessFailedTaskIds).size === businessFailedTaskIds.length &&
    completedTaskIds.every((id) => !businessFailedTaskIds.includes(id)) &&
    taskResults.length === completedTaskIds.length + businessFailedTaskIds.length &&
    taskResults.every((result) =>
      result.status === 'completed'
        ? completedTaskIds.includes(result.taskId)
        : businessFailedTaskIds.includes(result.taskId),
    ) &&
    value.id === `report-${value.year}-${String(value.month).padStart(2, '0')}`
  );
};

const isSeasonArchive = (value: unknown): value is SeasonArchive =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['id', 'startYear', 'endYear', 'monthlyReportIds']) &&
  isString(value.id) &&
  typeof value.startYear === 'number' &&
  Number.isInteger(value.startYear) &&
  value.startYear >= 0 &&
  typeof value.endYear === 'number' &&
  Number.isInteger(value.endYear) &&
  value.endYear === value.startYear + 1 &&
  value.id === `${value.startYear}-${value.endYear}` &&
  isStringArray(value.monthlyReportIds) &&
  new Set(value.monthlyReportIds).size === value.monthlyReportIds.length;

export const isValidTimeEngineState = (value: unknown): value is TimeEngineState => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['phase', 'scheduledTasks', 'resolution', 'monthlyReports', 'seasonArchives']) ||
    (value.phase !== 'free' &&
      value.phase !== 'resolving' &&
      value.phase !== 'awaiting-decision' &&
      value.phase !== 'error-paused') ||
    !isDenseArray(value.scheduledTasks) ||
    !value.scheduledTasks.every(isValidScheduledTask) ||
    !isDenseArray(value.monthlyReports) ||
    !value.monthlyReports.every(isMonthlyReport) ||
    !isDenseArray(value.seasonArchives) ||
    !value.seasonArchives.every(isSeasonArchive) ||
    (value.resolution !== null && !isMonthlyResolution(value.resolution))
  ) {
    return false;
  }

  const phase = value.phase;
  const scheduledTasks = value.scheduledTasks as readonly ScheduledTask[];
  const monthlyReports = value.monthlyReports as readonly MonthlyReport[];
  const seasonArchives = value.seasonArchives as readonly SeasonArchive[];
  const resolution = value.resolution as MonthlyResolution | null;

  if (
    new Set(scheduledTasks.map((task) => task.id)).size !== scheduledTasks.length ||
    new Set(monthlyReports.map((report) => report.id)).size !== monthlyReports.length ||
    new Set(seasonArchives.map((archive) => archive.id)).size !== seasonArchives.length
  ) {
    return false;
  }

  if (phase === 'free') {
    if (resolution !== null) return false;
  } else {
    if (resolution === null) return false;
    if (
      (phase === 'awaiting-decision' && resolution.pendingDecision === null) ||
      (phase !== 'awaiting-decision' && resolution.pendingDecision !== null) ||
      (phase === 'error-paused' && resolution.error === null) ||
      (phase !== 'error-paused' && resolution.error !== null) ||
      (phase === 'resolving' &&
        (resolution.pendingDecision !== null || resolution.error !== null))
    ) {
      return false;
    }
  }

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

  const reportIds = new Set(monthlyReports.map((report) => report.id));
  if (seasonArchives.some((archive) => archive.monthlyReportIds.some((id) => !reportIds.has(id)))) {
    return false;
  }

  if (resolution !== null) {
    if (resolution.planSnapshot.some((task) => !taskById.has(task.id))) return false;
    if (resolution.results.some((result) => {
      const task = taskById.get(result.taskId);
      return !task || task.status !== result.status;
    })) return false;
  }

  return true;
};
