import { describe, expect, it } from 'vitest';
import { createNewGame } from '../new-game';
import { advanceMonth, resolveMonthlyDecision, retryPausedResolution } from './engine';
import type { TaskExecutor } from './engine';
import { replaceFutureSchedule } from './schedule';
import type { GameState } from '../game-state';
import type { ScheduledTaskInput } from './types';
import { getCoreOiCalendar, getSeasonIdentity } from './types';
import { createSaveFile, deserializeSaveFile, serializeSaveFile } from '../../persistence/save-file';

const createState = (year = 2027, month = 9): GameState => {
  const result = createNewGame({
    id: 'time-engine-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year, month },
    associationName: '时间引擎测试协会',
    rngSeed: 20261206,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const task = (
  id: string,
  due: { year: number; month: number },
  dependencies: ScheduledTaskInput['dependencies'] = [],
  priority = 0,
): ScheduledTaskInput => ({
  id,
  due,
  kind: 'test.task',
  priority,
  dependencies,
  payload: { source: 'test' },
});

const complete: TaskExecutor = (state) => ({
  kind: 'completed',
  nextState: state,
  message: '任务完成',
});

describe('monthly time engine', () => {
  it('orders hard dependencies deterministically and advances only after all tasks finish', () => {
    const state = createState();
    const planned = replaceFutureSchedule(state, [
      task('dependent', state.time, [{ taskId: 'prerequisite', kind: 'hard' }], 100),
      task('independent', state.time, [], 200),
      task('prerequisite', state.time, [], 0),
    ], '2026-12-06T01:00:00.000Z');
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const executed: string[] = [];
    const executor: TaskExecutor = (current, scheduledTask) => {
      executed.push(scheduledTask.id);
      return { kind: 'completed', nextState: current, message: '完成' };
    };

    const result = advanceMonth(planned.value, '2026-12-06T01:01:00.000Z', executor);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(executed).toEqual(['independent', 'prerequisite', 'dependent']);
    expect(result.value.time).toEqual({ year: 2027, month: 10 });
    expect(result.value.timeline.phase).toBe('free');
    expect(result.value.timeline.resolution).toBeNull();
    expect(result.value.timeline.monthlyReports[0]).toMatchObject({
      year: 2027,
      month: 9,
      completedTaskIds: ['independent', 'prerequisite', 'dependent'],
      businessFailedTaskIds: [],
    });
  });

  it('records business failures and lets dependent work choose its own fallback', () => {
    const state = createState();
    const planned = replaceFutureSchedule(state, [
      task('failed-preparation', state.time),
      task('competition', state.time, [{ taskId: 'failed-preparation', kind: 'hard' }]),
    ], '2026-12-06T01:00:00.000Z');
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const seenDependencyStatuses: string[] = [];
    const executor: TaskExecutor = (current, scheduledTask, context) => {
      if (scheduledTask.id === 'failed-preparation') {
        return {
          kind: 'business-failure',
          nextState: current,
          code: 'staff-unavailable',
          message: '正常筹备未完成',
        };
      }

      seenDependencyStatuses.push(context.dependencies[0]?.status ?? 'missing');
      return { kind: 'completed', nextState: current, message: '采用应急方案完成' };
    };

    const result = advanceMonth(planned.value, '2026-12-06T01:01:00.000Z', executor);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(seenDependencyStatuses).toEqual(['business-failed']);
    const report = result.value.timeline.monthlyReports[0];
    expect(report).toBeDefined();
    if (!report) return;
    expect(report.businessFailedTaskIds).toEqual(['failed-preparation']);
    expect(report.completedTaskIds).toEqual(['competition']);
  });

  it('pauses for a player decision and resumes the same resolution after save/load', () => {
    const state = createState();
    const planned = replaceFutureSchedule(state, [
      task('critical-decision', state.time),
      task('after-decision', state.time, [{ taskId: 'critical-decision', kind: 'hard' }]),
    ], '2026-12-06T01:00:00.000Z');
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const completed: string[] = [];
    const executor: TaskExecutor = (current, scheduledTask, context) => {
      if (scheduledTask.id === 'critical-decision' && context.decision === null) {
        return {
          kind: 'decision-required',
          decision: {
            id: 'decision-001',
            taskId: scheduledTask.id,
            title: '需要决策',
            description: '选择应急方案',
            choices: [
              { id: 'fast', label: '快速方案' },
              { id: 'safe', label: '稳妥方案' },
            ],
          },
        };
      }

      completed.push(scheduledTask.id);
      return {
        kind: 'completed',
        nextState: current,
        message: context.decision?.choiceId ?? '继续执行',
      };
    };

    const paused = advanceMonth(planned.value, '2026-12-06T01:01:00.000Z', executor);
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;

    expect(paused.value.timeline.phase).toBe('awaiting-decision');
    expect(paused.value.time).toEqual({ year: 2027, month: 9 });
    expect(paused.value.timeline.resolution?.nextTaskIndex).toBe(0);
    expect(replaceFutureSchedule(paused.value, [], '2026-12-06T01:01:30.000Z')).toMatchObject({
      ok: false,
      error: { code: 'time-not-free' },
    });

    const save = createSaveFile(paused.value, '2026-12-06T01:02:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const loaded = deserializeSaveFile(serialized.value);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    const resumed = resolveMonthlyDecision(
      loaded.value.gameState,
      'decision-001',
      'safe',
      '2026-12-06T01:03:00.000Z',
      executor,
    );
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;

    expect(completed).toEqual(['critical-decision', 'after-decision']);
    expect(resumed.value.time).toEqual({ year: 2027, month: 10 });
    expect(resumed.value.timeline.monthlyReports).toHaveLength(1);
  });

  it('does not repeat completed tasks after a program error and retry', () => {
    const state = createState();
    const planned = replaceFutureSchedule(state, [
      task('already-done', state.time, [], 10),
      task('throws-once', state.time, [], 0),
    ], '2026-12-06T01:00:00.000Z');
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    const executed: string[] = [];
    let shouldThrow = true;
    const executor: TaskExecutor = (current, scheduledTask) => {
      executed.push(scheduledTask.id);
      if (scheduledTask.id === 'throws-once' && shouldThrow) {
        throw new Error('simulated program error');
      }
      return { kind: 'completed', nextState: current, message: '完成' };
    };

    const paused = advanceMonth(planned.value, '2026-12-06T01:01:00.000Z', executor);
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.value.timeline.phase).toBe('error-paused');
    expect(paused.value.timeline.resolution?.nextTaskIndex).toBe(1);
    expect(paused.value.timeline.resolution?.results.map((item) => item.taskId)).toEqual(['already-done']);

    const save = createSaveFile(paused.value, '2026-12-06T01:02:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const loaded = deserializeSaveFile(serialized.value);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    shouldThrow = false;
    const resumed = retryPausedResolution(
      loaded.value.gameState,
      '2026-12-06T01:03:00.000Z',
      executor,
    );
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;

    expect(executed).toEqual(['already-done', 'throws-once', 'throws-once']);
    expect(resumed.value.time).toEqual({ year: 2027, month: 10 });
  });

  it('preserves a selected decision when the same task pauses on a program error', () => {
    const state = createState();
    const planned = replaceFutureSchedule(state, [task('decision-then-error', state.time)], '2026-12-06T01:00:00.000Z');
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;

    let shouldThrow = true;
    const observedDecisions: Array<string | null> = [];
    const executor: TaskExecutor = (current, scheduledTask, context) => {
      observedDecisions.push(context.decision?.choiceId ?? null);
      if (context.decision === null) {
        return {
          kind: 'decision-required',
          decision: {
            id: 'decision-before-error',
            taskId: scheduledTask.id,
            title: '选择方案',
            description: '先选择，再执行',
            choices: [{ id: 'continue', label: '继续' }],
          },
        };
      }
      if (shouldThrow) throw new Error('error after player choice');
      return { kind: 'completed', nextState: current, message: context.decision.choiceId };
    };

    const waiting = advanceMonth(planned.value, '2026-12-06T01:01:00.000Z', executor);
    expect(waiting.ok).toBe(true);
    if (!waiting.ok) return;

    const paused = resolveMonthlyDecision(
      waiting.value,
      'decision-before-error',
      'continue',
      '2026-12-06T01:02:00.000Z',
      executor,
    );
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.value.timeline.phase).toBe('error-paused');
    expect(paused.value.timeline.resolution?.decisionResponse).toEqual({
      decisionId: 'decision-before-error',
      choiceId: 'continue',
    });

    const save = createSaveFile(paused.value, '2026-12-06T01:03:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const loaded = deserializeSaveFile(serialized.value);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    shouldThrow = false;
    const resumed = retryPausedResolution(
      loaded.value.gameState,
      '2026-12-06T01:04:00.000Z',
      executor,
    );
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;

    expect(observedDecisions).toEqual([null, 'continue', 'continue']);
    expect(resumed.value.time).toEqual({ year: 2027, month: 10 });
  });

  it('rejects hard dependency cycles and plans that require a future prerequisite', () => {
    const state = createState();
    const cycle = replaceFutureSchedule(state, [
      task('a', state.time, [{ taskId: 'b', kind: 'hard' }]),
      task('b', state.time, [{ taskId: 'a', kind: 'hard' }]),
    ], '2026-12-06T01:00:00.000Z');
    expect(cycle).toMatchObject({ ok: false, error: { code: 'dependency-cycle' } });

    const futurePrerequisite = replaceFutureSchedule(state, [
      task('early', { year: 2027, month: 9 }, [{ taskId: 'later', kind: 'hard' }]),
      task('later', { year: 2027, month: 10 }),
    ], '2026-12-06T01:00:00.000Z');
    expect(futurePrerequisite).toMatchObject({
      ok: false,
      error: { code: 'invalid-hard-dependency' },
    });
  });

  it('archives the September-to-August season after August resolves', () => {
    const state = createState(2028, 8);
    const result = advanceMonth(state, '2026-12-06T01:00:00.000Z', complete);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.time).toEqual({ year: 2028, month: 9 });
    const report = result.value.timeline.monthlyReports[0];
    expect(report).toBeDefined();
    if (!report) return;
    expect(report.id).toBe('report-2028-08');
    expect(result.value.timeline.seasonArchives).toEqual([{
      id: '2027-2028',
      startYear: 2027,
      endYear: 2028,
      monthlyReportIds: ['report-2028-08'],
    }]);
  });

  it('keeps the calendar and season identity aligned with the OI season definition', () => {
    expect(getSeasonIdentity({ year: 2028, month: 8 })).toEqual({
      id: '2027-2028',
      startYear: 2027,
      endYear: 2028,
    });
    expect(getCoreOiCalendar(2027)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'noip', year: 2027, month: 11 }),
      expect.objectContaining({ id: 'ioi', year: 2028, month: 6, endMonth: 8 }),
      expect.objectContaining({ id: 'noi', year: 2028, month: 7 }),
    ]));
  });
});
