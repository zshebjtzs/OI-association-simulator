import { completeProblemSettingProject } from '../../domain/competition/problem-setting/engine';
import type { TaskExecutor } from '../../domain/time/engine';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const createProblemSettingTaskExecutor = (fallback?: TaskExecutor): TaskExecutor =>
  (state, task, context) => {
    if (task.kind !== 'system.problem-setting.complete') {
      if (fallback) return fallback(state, task, context);
      throw new Error(`No task handler registered for "${task.kind}".`);
    }

    if (!isRecord(task.payload) || typeof task.payload.projectId !== 'string') {
      throw new Error('Problem-setting task payload must contain a projectId.');
    }

    const result = completeProblemSettingProject(state, task.payload.projectId);
    if (!result.ok) throw new Error(result.error.message);

    return {
      kind: 'completed',
      nextState: result.value,
      message: '命题工作完成，等待验题决策',
    };
  };
