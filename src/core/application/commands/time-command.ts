import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { advanceMonth, resolveMonthlyDecision, retryPausedResolution } from '../../domain/time/engine';
import type { TaskExecutor, TimeEngineError } from '../../domain/time/engine';
import { replaceFutureSchedule } from '../../domain/time/schedule';
import type { ScheduleError } from '../../domain/time/schedule';
import type { ScheduledTaskInput } from '../../domain/time/types';
import { evaluateDateTriggers, publishInternalGameEvent } from '../../domain/event/engine';
import { coreEventDefinitions } from '../../../data/events/core';

export type TimeCommand =
  | {
      readonly type: 'time.replace-future-schedule';
      readonly tasks: readonly ScheduledTaskInput[];
      readonly occurredAt: string;
    }
  | { readonly type: 'time.advance-month'; readonly occurredAt: string }
  | {
      readonly type: 'time.resolve-decision';
      readonly decisionId: string;
      readonly choiceId: string;
      readonly occurredAt: string;
    }
  | { readonly type: 'time.retry-paused-resolution'; readonly occurredAt: string };

export type TimeCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | ScheduleError
  | TimeEngineError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const applyCalendarEvents = (
  previous: GameState,
  result: Result<GameState, TimeCommandError>,
  occurredAt: string,
): Result<GameState, TimeCommandError> => {
  if (!result.ok) return result;
  let next = result.value;
  const previousAssessmentIds = new Set(previous.resources.maintenanceAssessments.map((item) => item.id));
  for (const assessment of next.resources.maintenanceAssessments) {
    if (previousAssessmentIds.has(assessment.id) || assessment.shortfall <= 0) continue;
    next = publishInternalGameEvent(next, {
      id: 'maintenance:' + assessment.year + '-' + assessment.month,
      type: 'resource.maintenance.shortfall',
      payload: {
        year: assessment.year,
        month: assessment.month,
        shortfall: assessment.shortfall,
      },
      occurredAt,
      gameTime: { year: assessment.year, month: assessment.month },
    }, coreEventDefinitions);
  }
  if (previous.time.year !== next.time.year || previous.time.month !== next.time.month) {
    next = evaluateDateTriggers(next, next.time, coreEventDefinitions, occurredAt);
  }
  return { ok: true, value: next };
};

export const executeTimeCommand = (
  state: GameState,
  input: unknown,
  executor: TaskExecutor,
): Result<GameState, TimeCommandError> => {
  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-command', message: 'Time command must be an object with a string type.' });
  }

  switch (input.type) {
    case 'time.replace-future-schedule':
      if (!Array.isArray(input.tasks) || typeof input.occurredAt !== 'string') {
        return err({
          code: 'invalid-command',
          message: 'time.replace-future-schedule requires a task array and occurredAt timestamp.',
        });
      }
      return replaceFutureSchedule(state, input.tasks as readonly ScheduledTaskInput[], input.occurredAt);

    case 'time.advance-month':
      if (typeof input.occurredAt !== 'string') {
        return err({ code: 'invalid-command', message: 'time.advance-month requires occurredAt.' });
      }
      return applyCalendarEvents(state, advanceMonth(state, input.occurredAt, executor), input.occurredAt);

    case 'time.resolve-decision':
      if (
        typeof input.decisionId !== 'string' ||
        typeof input.choiceId !== 'string' ||
        typeof input.occurredAt !== 'string'
      ) {
        return err({
          code: 'invalid-command',
          message: 'time.resolve-decision requires decisionId, choiceId, and occurredAt.',
        });
      }
      return applyCalendarEvents(state, resolveMonthlyDecision(
        state,
        input.decisionId,
        input.choiceId,
        input.occurredAt,
        executor,
      ), input.occurredAt);

    case 'time.retry-paused-resolution':
      if (typeof input.occurredAt !== 'string') {
        return err({
          code: 'invalid-command',
          message: 'time.retry-paused-resolution requires occurredAt.',
        });
      }
      return applyCalendarEvents(state, retryPausedResolution(state, input.occurredAt, executor), input.occurredAt);

    default:
      return err({
        code: 'invalid-command',
        message: `Unknown time command: ${input.type}`,
      });
  }
};
