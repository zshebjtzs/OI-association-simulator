import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { isValidGameTime } from '../shared/game-time';
import type {
  ScheduledTask,
  ScheduledTaskInput,
  TaskDependency,
} from './types';
import { isJsonValue, isValidScheduledTask } from './validation';

export type ScheduleError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-task'; readonly message: string }
  | { readonly code: 'duplicate-task-id'; readonly message: string }
  | { readonly code: 'missing-dependency'; readonly message: string }
  | { readonly code: 'invalid-hard-dependency'; readonly message: string }
  | { readonly code: 'dependency-cycle'; readonly message: string }
  | { readonly code: 'task-in-past'; readonly message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const monthIndex = (time: { readonly year: number; readonly month: number }): number =>
  time.year * 12 + time.month;

const compareTaskPriority = (left: ScheduledTask, right: ScheduledTask): number =>
  right.priority - left.priority || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

const cloneJson = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map((item) => cloneJson(item)) as T;
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneJson(item)])) as T;
  }
  return value;
};

const isTaskInput = (value: unknown): value is ScheduledTaskInput => {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 6 ||
    !['id', 'due', 'kind', 'priority', 'dependencies', 'payload'].every((key) => key in value)
  ) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    isValidGameTime(value.due) &&
    typeof value.kind === 'string' &&
    value.kind.trim().length > 0 &&
    typeof value.priority === 'number' &&
    Number.isFinite(value.priority) &&
    Array.isArray(value.dependencies) &&
    value.dependencies.every((dependency: unknown) =>
      isRecord(dependency) &&
      Object.keys(dependency).length === 2 &&
      typeof dependency.taskId === 'string' &&
      dependency.taskId.length > 0 &&
      (dependency.kind === 'hard' || dependency.kind === 'soft'),
    ) &&
    isJsonValue(value.payload)
  );
};

export const getStableTaskOrder = (
  tasks: readonly ScheduledTask[],
  allTasks: readonly ScheduledTask[] = tasks,
): Result<readonly string[], ScheduleError> => {
  const taskIds = new Set(tasks.map((task) => task.id));
  const indegree = new Map(tasks.map((task) => [task.id, 0]));
  const outgoing = new Map(tasks.map((task) => [task.id, [] as string[]]));
  const allById = new Map(allTasks.map((task) => [task.id, task]));

  for (const task of tasks) {
    for (const dependency of task.dependencies) {
      if (dependency.kind !== 'hard') continue;

      const prerequisite = allById.get(dependency.taskId);
      if (!prerequisite) {
        return err({
          code: 'missing-dependency',
          message: `Task "${task.id}" depends on missing task "${dependency.taskId}".`,
        });
      }

      if (taskIds.has(prerequisite.id) && prerequisite.status === 'planned') {
        indegree.set(task.id, (indegree.get(task.id) ?? 0) + 1);
        outgoing.get(prerequisite.id)?.push(task.id);
      }
    }
  }

  const ready = tasks.filter((task) => indegree.get(task.id) === 0).sort(compareTaskPriority);
  const ordered: string[] = [];

  while (ready.length > 0) {
    const current = ready.shift();
    if (!current) break;
    ordered.push(current.id);

    for (const dependentId of outgoing.get(current.id) ?? []) {
      const nextDegree = (indegree.get(dependentId) ?? 0) - 1;
      indegree.set(dependentId, nextDegree);
      if (nextDegree === 0) {
        const dependent = tasks.find((task) => task.id === dependentId);
        if (dependent) {
          ready.push(dependent);
          ready.sort(compareTaskPriority);
        }
      }
    }
  }

  if (ordered.length !== tasks.length) {
    return err({
      code: 'dependency-cycle',
      message: 'Hard task dependencies contain a cycle.',
    });
  }

  return ok(ordered);
};

const validatePlan = (tasks: readonly ScheduledTask[]): Result<void, ScheduleError> => {
  const byId = new Map(tasks.map((task) => [task.id, task]));

  if (byId.size !== tasks.length) {
    return err({ code: 'duplicate-task-id', message: 'Scheduled task IDs must be unique.' });
  }

  for (const task of tasks) {
    if (task.status !== 'planned') continue;
    for (const dependency of task.dependencies as readonly TaskDependency[]) {
      const prerequisite = byId.get(dependency.taskId);
      if (!prerequisite) {
        return err({
          code: 'missing-dependency',
          message: `Task "${task.id}" depends on missing task "${dependency.taskId}".`,
        });
      }
      if (dependency.taskId === task.id) {
        return err({
          code: 'dependency-cycle',
          message: `Task "${task.id}" cannot depend on itself.`,
        });
      }
      if (dependency.kind === 'hard' && monthIndex(prerequisite.due) > monthIndex(task.due)) {
        return err({
          code: 'invalid-hard-dependency',
          message: `Hard prerequisite "${prerequisite.id}" is scheduled after "${task.id}".`,
        });
      }
    }
  }

  const months = new Map<string, ScheduledTask[]>();
  for (const task of tasks) {
    if (task.status !== 'planned') continue;
    const key = `${task.due.year}-${task.due.month}`;
    const group = months.get(key) ?? [];
    group.push(task);
    months.set(key, group);
  }

  for (const group of months.values()) {
    const order = getStableTaskOrder(group, tasks);
    if (!order.ok) return order;
  }

  return ok(undefined);
};


export const addSystemScheduledTask = (
  state: GameState,
  input: ScheduledTaskInput,
  occurredAt: string,
): Result<GameState, ScheduleError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'System tasks can only be scheduled during free management.' });
  }

  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  if (
    !isTaskInput(input) ||
    !input.kind.startsWith('system.') ||
    monthIndex(input.due) < monthIndex(state.time)
  ) {
    return err({
      code: 'invalid-task',
      message: 'A system task must use the reserved system.* kind namespace and a valid non-past due month.',
    });
  }

  const task: ScheduledTask = {
    id: input.id,
    due: { ...input.due },
    kind: input.kind,
    priority: input.priority,
    dependencies: input.dependencies.map((dependency) => ({ ...dependency })),
    payload: cloneJson(input.payload),
    status: 'planned',
    outcome: null,
  };

  if (!isValidScheduledTask(task)) {
    return err({ code: 'invalid-task', message: `System task "${input.id}" is not valid.` });
  }

  const combined = [...state.timeline.scheduledTasks, task];
  const validation = validatePlan(combined);
  if (!validation.ok) return validation;

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    timeline: { ...state.timeline, scheduledTasks: combined },
  });
};

export const replaceFutureSchedule = (
  state: GameState,
  inputs: readonly ScheduledTaskInput[],
  occurredAt: string,
): Result<GameState, ScheduleError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Future plans can only be changed during free management.' });
  }

  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  if (!Array.isArray(inputs)) {
    return err({ code: 'invalid-task', message: 'Scheduled tasks must be an array.' });
  }

  const historical = state.timeline.scheduledTasks.filter((task) => task.status !== 'planned');
  const preservedSystemTasks = state.timeline.scheduledTasks.filter(
    (task) => task.status === 'planned' && task.kind.startsWith('system.'),
  );
  const planned: ScheduledTask[] = [];

  for (const input of inputs as readonly unknown[]) {
    if (
      !isTaskInput(input) ||
      input.kind.startsWith('system.') ||
      monthIndex(input.due) < monthIndex(state.time)
    ) {
      return err({
        code: 'invalid-task',
        message: 'Each planned task must have a valid shape and a due month that is not in the past.',
      });
    }

    const task: ScheduledTask = {
      id: input.id,
      due: { ...input.due },
      kind: input.kind,
      priority: input.priority,
      dependencies: input.dependencies.map((dependency) => ({ ...dependency })),
      payload: cloneJson(input.payload),
      status: 'planned',
      outcome: null,
    };

    if (!isValidScheduledTask(task)) {
      return err({ code: 'invalid-task', message: `Task "${input.id}" is not valid.` });
    }
    planned.push(task);
  }

  // System-owned tasks are preserved when the player replaces their future plan.
  const combined = [...historical, ...preservedSystemTasks, ...planned];
  const validation = validatePlan(combined);
  if (!validation.ok) return validation;

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    timeline: { ...state.timeline, scheduledTasks: combined },
  });
};
