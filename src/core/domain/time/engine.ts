import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { getNextMonth, getSeasonIdentity } from './types';
import type {
  DecisionResponse,
  MonthlyResolution,
  PendingDecision,
  ScheduledTask,
  TaskExecutionRecord,
  TaskOutcome,
  TaskStatus,
} from './types';
import { getStableTaskOrder } from './schedule';
import { assessMonthlyResourceMaintenance } from '../resources/engine';
import { getNextInterruptingEvent, isBlockingEventPending } from '../event/engine';

export type TimeEngineError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'no-active-resolution'; readonly message: string }
  | { readonly code: 'decision-not-pending'; readonly message: string }
  | { readonly code: 'decision-not-found'; readonly message: string }
  | { readonly code: 'invalid-choice'; readonly message: string }
  | { readonly code: 'error-not-paused'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-resolution'; readonly message: string };

export interface TaskDependencyStatus {
  readonly taskId: string;
  readonly kind: 'hard' | 'soft';
  readonly status: TaskStatus;
}

export interface TaskExecutionContext {
  readonly dependencies: readonly TaskDependencyStatus[];
  readonly decision: DecisionResponse | null;
}

export type TaskExecutionResult =
  | {
      readonly kind: 'completed';
      readonly nextState: GameState;
      readonly message: string;
    }
  | {
      readonly kind: 'business-failure';
      readonly nextState: GameState;
      readonly code: string;
      readonly message: string;
    }
  | {
      readonly kind: 'decision-required';
      readonly decision: PendingDecision;
    };

export type TaskExecutor = (
  state: GameState,
  task: ScheduledTask,
  context: TaskExecutionContext,
) => TaskExecutionResult;

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const sameMonth = (
  left: { readonly year: number; readonly month: number },
  right: { readonly year: number; readonly month: number },
): boolean => left.year === right.year && left.month === right.month;

const cloneTask = (task: ScheduledTask): ScheduledTask => ({
  ...task,
  due: { ...task.due },
  dependencies: task.dependencies.map((dependency) => ({ ...dependency })),
  payload: JSON.parse(JSON.stringify(task.payload)) as ScheduledTask['payload'],
  outcome: task.outcome ? { ...task.outcome } : null,
});

const isValidDecision = (value: unknown, taskId: string): value is PendingDecision => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const decision = value as PendingDecision;
  return (
    decision.taskId === taskId &&
    typeof decision.id === 'string' &&
    decision.id.trim().length > 0 &&
    typeof decision.title === 'string' &&
    decision.title.trim().length > 0 &&
    typeof decision.description === 'string' &&
    Array.isArray(decision.choices) &&
    decision.choices.length > 0 &&
    decision.choices.every((choice: unknown) =>
      typeof choice === 'object' &&
      choice !== null &&
      !Array.isArray(choice) &&
      'id' in choice &&
      'label' in choice &&
      typeof choice.id === 'string' &&
      choice.id.trim().length > 0 &&
      typeof choice.label === 'string' &&
      choice.label.trim().length > 0,
    ) &&
    new Set(decision.choices.map((choice) => choice.id)).size === decision.choices.length
  );
};

const pauseForError = (
  state: GameState,
  taskId: string,
  message: string,
  occurredAt: string,
): GameState => {
  const resolution = state.timeline.resolution;
  if (!resolution) return state;

  return {
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    timeline: {
      ...state.timeline,
      phase: 'error-paused',
      resolution: {
        ...resolution,
        pendingDecision: null,
        error: { taskId, message },
      },
    },
  };
};

const completeMonth = (state: GameState, occurredAt: string): Result<GameState, TimeEngineError> => {
  const resolution = state.timeline.resolution;
  if (!resolution) {
    return err({ code: 'no-active-resolution', message: 'There is no monthly resolution to complete.' });
  }

  const { targetTime, results } = resolution;
  const reportId = `report-${targetTime.year}-${String(targetTime.month).padStart(2, '0')}`;
  if (state.timeline.monthlyReports.some((report) => report.id === reportId)) {
    return err({
      code: 'invalid-resolution',
      message: `Monthly report "${reportId}" already exists; refusing to resolve the same month twice.`,
    });
  }

  const completedTaskIds = results
    .filter((result) => result.status === 'completed')
    .map((result) => result.taskId);
  const businessFailedTaskIds = results
    .filter((result) => result.status === 'business-failed')
    .map((result) => result.taskId);

  const maintenance = state.resources.maintenanceAssessments.find((item) => item.year === targetTime.year && item.month === targetTime.month);
  const maintenanceSummary = maintenance
    ? `资源维护：应付 ${maintenance.totalDue}，已支付 ${maintenance.paidAmount}，未支付 ${maintenance.shortfall}；设备与场地容量系数 ${Math.round(maintenance.capacityFactor * 100)}%。`
    : '资源维护：本月没有可结算的维护记录。';
  const report = {
    id: reportId,
    year: targetTime.year,
    month: targetTime.month,
    completedTaskIds,
    businessFailedTaskIds,
    taskResults: results.map((result) => ({ ...result })),
    summary: `本月结算完成：完成 ${completedTaskIds.length} 项，业务未能正常完成 ${businessFailedTaskIds.length} 项。 ${maintenanceSummary}`,
  };

  const monthlyReports = [...state.timeline.monthlyReports, report];
  let seasonArchives = [...state.timeline.seasonArchives];

  if (targetTime.month === 8) {
    const season = getSeasonIdentity(targetTime);
    const monthlyReportIds = monthlyReports
      .filter((item) =>
        (item.year === season.startYear && item.month >= 9) ||
        (item.year === season.endYear && item.month <= 8),
      )
      .map((item) => item.id);

    if (!seasonArchives.some((archive) => archive.id === season.id)) {
      seasonArchives = [
        ...seasonArchives,
        {
          id: season.id,
          startYear: season.startYear,
          endYear: season.endYear,
          monthlyReportIds,
        },
      ];
    }
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    time: getNextMonth(targetTime),
    timeline: {
      ...state.timeline,
      phase: 'free',
      resolution: null,
      monthlyReports,
      seasonArchives,
    },
  });
};

const runResolution = (
  initialState: GameState,
  occurredAt: string,
  executor: TaskExecutor,
): Result<GameState, TimeEngineError> => {
  let state = initialState;

  while (true) {
    const resolution = state.timeline.resolution;
    if (!resolution || state.timeline.phase !== 'resolving') {
      return err({
        code: 'no-active-resolution',
        message: 'The monthly resolution is not in a runnable state.',
      });
    }

    if (resolution.nextTaskIndex >= resolution.taskOrder.length) {
      return completeMonth(state, occurredAt);
    }

    const taskId = resolution.taskOrder[resolution.nextTaskIndex];
    if (typeof taskId !== 'string') {
      return err({ code: 'invalid-resolution', message: 'The current task index is outside the frozen task order.' });
    }
    const task = resolution.planSnapshot.find((item) => item.id === taskId);
    if (!task) {
      return ok(pauseForError(state, taskId, 'The current task is missing from the frozen plan snapshot.', occurredAt));
    }

    const allTasks = new Map(state.timeline.scheduledTasks.map((item) => [item.id, item]));
    let dependencies: TaskDependencyStatus[];
    try {
      dependencies = task.dependencies.map((dependency) => {
        const prerequisite = allTasks.get(dependency.taskId);
        if (!prerequisite) throw new Error(`Missing prerequisite task "${dependency.taskId}".`);
        return {
          taskId: dependency.taskId,
          kind: dependency.kind,
          status: prerequisite.status,
        };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid task dependency state.';
      return ok(pauseForError(state, task.id, message, occurredAt));
    }

    const decision = resolution.decisionResponse;

    let execution: TaskExecutionResult;
    try {
      // Task executors must be deterministic and side-effect-free. State changes are committed only after a typed result returns.
      execution = executor(state, task, { dependencies, decision });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown task execution error.';
      return ok(pauseForError(state, task.id, message, occurredAt));
    }

    if (!execution || typeof execution !== 'object' || !('kind' in execution)) {
      return ok(pauseForError(state, task.id, 'Task executor returned an invalid result.', occurredAt));
    }

    if (execution.kind === 'decision-required') {
      if (!isValidDecision(execution.decision, task.id)) {
        return ok(pauseForError(state, task.id, 'Task returned an invalid player decision request.', occurredAt));
      }

      return ok({
        ...state,
        meta: { ...state.meta, updatedAt: occurredAt },
        timeline: {
          ...state.timeline,
          phase: 'awaiting-decision',
          resolution: {
            ...resolution,
            pendingDecision: execution.decision,
            decisionResponse: null,
            error: null,
          },
        },
      });
    }

    if (
      (execution.kind !== 'completed' && execution.kind !== 'business-failure') ||
      typeof execution.message !== 'string' ||
      (execution.kind === 'business-failure' &&
        (typeof execution.code !== 'string' || execution.code.trim().length === 0)) ||
      !execution.nextState ||
      !execution.nextState.meta ||
      !execution.nextState.time ||
      execution.nextState.meta.id !== state.meta.id ||
      !sameMonth(execution.nextState.time, state.time)
    ) {
      return ok(pauseForError(
        state,
        task.id,
        'Task handlers must preserve the game identity and current month.',
        occurredAt,
      ));
    }

    const status: TaskStatus = execution.kind === 'completed' ? 'completed' : 'business-failed';
    const code = execution.kind === 'completed' ? null : execution.code;
    const outcome: TaskOutcome = { kind: status, code, message: execution.message };
    const updatedTasks: readonly ScheduledTask[] = state.timeline.scheduledTasks.map((item) =>
      item.id === task.id ? { ...item, status, outcome } : item,
    );
    const record: TaskExecutionRecord = {
      taskId: task.id,
      status,
      message: execution.message,
      code,
    };
    const nextResolution: MonthlyResolution = {
      ...resolution,
      nextTaskIndex: resolution.nextTaskIndex + 1,
      results: [...resolution.results, record],
      pendingDecision: null,
      decisionResponse: null,
      error: null,
    };

    state = {
      ...execution.nextState,
      time: state.time,
      meta: { ...execution.nextState.meta, updatedAt: occurredAt },
      timeline: {
        ...state.timeline,
        phase: 'resolving',
        scheduledTasks: updatedTasks,
        resolution: nextResolution,
      },
    };

    const interruptingEvent = getNextInterruptingEvent(state);
    const nextTaskId = nextResolution.taskOrder[nextResolution.nextTaskIndex];
    if (interruptingEvent && nextTaskId !== undefined) {
      const pendingDecision: PendingDecision = {
        id: interruptingEvent.id,
        taskId: nextTaskId,
        title: interruptingEvent.title,
        description: interruptingEvent.details,
        choices: interruptingEvent.choices.map((choice) => ({ id: choice.id, label: choice.label })),
      };
      state = {
        ...state,
        events: {
          ...state.events,
          activeEventId: interruptingEvent.id,
          instances: state.events.instances.map((event) => event.id === interruptingEvent.id
            ? { ...event, status: 'active' }
            : event),
        },
        timeline: {
          ...state.timeline,
          phase: 'awaiting-decision',
          resolution: {
            ...nextResolution,
            pendingDecision,
            decisionResponse: null,
          },
        },
      };
      return ok(state);
    }
  }
};

export const advanceMonth = (
  state: GameState,
  occurredAt: string,
  executor: TaskExecutor,
): Result<GameState, TimeEngineError> => {
  if (state.timeline.phase !== 'free' || state.timeline.resolution !== null) {
    return err({ code: 'time-not-free', message: 'A new month can only begin during free management.' });
  }
  if (isBlockingEventPending(state)) {
    return err({ code: 'time-not-free', message: 'Resolve pending major events before advancing to another month.' });
  }

  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  const reportId = `report-${state.time.year}-${String(state.time.month).padStart(2, '0')}`;
  if (state.timeline.monthlyReports.some((report) => report.id === reportId)) {
    return err({
      code: 'invalid-resolution',
      message: `Monthly report "${reportId}" already exists for the current month.`,
    });
  }

  const maintenance = assessMonthlyResourceMaintenance(state, state.time, occurredAt);
  if (!maintenance.ok) return err({ code: 'invalid-resolution', message: maintenance.error.message });
  const preparedState = maintenance.value;
  const dueTasks = preparedState.timeline.scheduledTasks.filter(
    (task) => task.status === 'planned' && sameMonth(task.due, preparedState.time),
  );
  const order = getStableTaskOrder(dueTasks, preparedState.timeline.scheduledTasks);
  if (!order.ok) {
    return err({ code: 'invalid-resolution', message: order.error.message });
  }

  const resolution: MonthlyResolution = {
    id: `month-${state.time.year}-${String(state.time.month).padStart(2, '0')}`,
    targetTime: { ...state.time },
    planSnapshot: dueTasks.map(cloneTask),
    taskOrder: order.value,
    nextTaskIndex: 0,
    results: [],
    pendingDecision: null,
    decisionResponse: null,
    error: null,
  };

  const resolvingState: GameState = {
    ...preparedState,
    meta: { ...preparedState.meta, updatedAt: occurredAt },
    timeline: { ...preparedState.timeline, phase: 'resolving', resolution },
  };

  return runResolution(resolvingState, occurredAt, executor);
};

export const resolveMonthlyDecision = (
  state: GameState,
  decisionId: string,
  choiceId: string,
  occurredAt: string,
  executor: TaskExecutor,
): Result<GameState, TimeEngineError> => {
  const resolution = state.timeline.resolution;
  if (state.timeline.phase !== 'awaiting-decision' || !resolution?.pendingDecision) {
    return err({ code: 'decision-not-pending', message: 'There is no player decision waiting.' });
  }

  if (resolution.pendingDecision.id !== decisionId) {
    return err({ code: 'decision-not-found', message: 'The requested decision is not active.' });
  }

  if (!resolution.pendingDecision.choices.some((choice) => choice.id === choiceId)) {
    return err({ code: 'invalid-choice', message: 'The selected choice is not available for this decision.' });
  }

  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  const resumedState: GameState = {
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    timeline: {
      ...state.timeline,
      phase: 'resolving',
      resolution: {
        ...resolution,
        pendingDecision: null,
        decisionResponse: { decisionId, choiceId },
      },
    },
  };

  return runResolution(resumedState, occurredAt, executor);
};

export const retryPausedResolution = (
  state: GameState,
  occurredAt: string,
  executor: TaskExecutor,
): Result<GameState, TimeEngineError> => {
  const resolution = state.timeline.resolution;
  if (state.timeline.phase !== 'error-paused' || !resolution?.error) {
    return err({ code: 'error-not-paused', message: 'There is no program error waiting for recovery.' });
  }

  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  const resumedState: GameState = {
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    timeline: {
      ...state.timeline,
      phase: 'resolving',
      resolution: { ...resolution, error: null },
    },
  };

  return runResolution(resumedState, occurredAt, executor);
};
