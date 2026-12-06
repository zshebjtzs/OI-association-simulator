import { executeContestInstance } from '../../domain/contest/engine';
import type { TaskExecutor } from '../../domain/time/engine';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const createContestTaskExecutor = (
  fallback?: TaskExecutor,
): TaskExecutor => (state, task, context) => {
  if (task.kind !== 'system.contest.execute') {
    if (fallback) return fallback(state, task, context);
    throw new Error(`No task handler registered for "${task.kind}".`);
  }

  const payload = task.payload;
  if (!isRecord(payload) || !hasExactKeys(payload, ['contestInstanceId']) || typeof payload.contestInstanceId !== 'string') {
    throw new Error('Contest task payload must contain a contestInstanceId.');
  }

  const instance = state.contests.instances.find(
    (item) => item.id === payload.contestInstanceId,
  );
  if (!instance) throw new Error('The scheduled contest instance does not exist.');

  const result = executeContestInstance(state, instance.id, instance.definitionSnapshot, state.meta.updatedAt);
  if (!result.ok) throw new Error(result.error.message);

  const report = result.value.contests.reports.find(
    (item) => item.contestInstanceId === instance.id,
  );
  if (!report) throw new Error('Contest execution did not produce a postmortem report.');

  if (report.performance.status === 'not-held') {
    return {
      kind: 'business-failure',
      nextState: result.value,
      code: 'contest-not-held',
      message: '赛事未能正常举办，已生成未能举办的赛后记录。',
    };
  }

  return {
    kind: 'completed',
    nextState: result.value,
    message: report.performance.status === 'degraded'
      ? '赛事已降级完成，赛后报告已归档。'
      : '赛事已完成，赛后报告已归档。',
  };
};
