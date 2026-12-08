import { describe, expect, it } from 'vitest';
import { createEventAwareTaskExecutor } from '../../application/tasks/event-aware-task';
import { createNewGame } from '../new-game';
import { advanceMonth, resolveMonthlyDecision } from '../time/engine';
import { replaceFutureSchedule } from '../time/schedule';
import type { TaskExecutor } from '../time/engine';
import type { PlayerEvent } from './types';
import { createSaveFile, deserializeSaveFile, serializeSaveFile } from '../../persistence/save-file';

const createState = () => {
  const result = createNewGame({
    id: 'event-time-test',
    createdAt: '2026-12-08T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '事件时间测试协会',
    rngSeed: 20261208,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const interruptingEvent = (time: { year: number; month: number }): PlayerEvent => ({
  id: 'event:manual-review',
  definitionId: 'manual-review',
  handlerId: null,
  title: '需要玩家确认',
  category: 'major',
  priority: 'high',
  interruptPolicy: 'after-current-task',
  summary: '测试中断',
  details: '确认后继续下一个业务任务。',
  choices: [{ id: 'continue', label: '确认并继续', effects: [] }],
  createdAt: '2027-09-01T00:00:00.000Z',
  gameTime: time,
  status: 'pending',
  sourceInternalEventId: null,
  selectedChoiceId: null,
  resolvedAt: null,
  isRead: false,
});

describe('event and monthly resolution integration', () => {
  it('pauses after the producing task and resumes at the next task without replaying completed work', () => {
    const state = createState();
    const schedule = replaceFutureSchedule(state, [
      { id: 'first', due: state.time, kind: 'test.first', priority: 0, dependencies: [], payload: {} },
      { id: 'second', due: state.time, kind: 'test.second', priority: 0, dependencies: [], payload: {} },
    ], '2026-12-08T01:00:00.000Z');
    expect(schedule.ok).toBe(true);
    if (!schedule.ok) return;

    const executed: string[] = [];
    const base: TaskExecutor = (current, task) => {
      executed.push(task.id);
      const nextState = task.id === 'first'
        ? { ...current, events: { ...current.events, instances: [interruptingEvent(current.time)] } }
        : current;
      return { kind: 'completed', nextState, message: '完成' };
    };
    const executor = createEventAwareTaskExecutor(base, () => '2027-09-01T02:00:00.000Z');

    const paused = advanceMonth(schedule.value, '2026-12-08T02:00:00.000Z', executor);
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.value.timeline.phase).toBe('awaiting-decision');
    expect(paused.value.timeline.resolution?.nextTaskIndex).toBe(1);
    expect(paused.value.events.activeEventId).toBe('event:manual-review');
    expect(executed).toEqual(['first']);

    const save = createSaveFile(paused.value, '2027-09-01T02:30:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const restored = deserializeSaveFile(serialized.value);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    const resumed = resolveMonthlyDecision(
      restored.value.gameState,
      'event:manual-review',
      'continue',
      '2027-09-01T03:00:00.000Z',
      executor,
    );
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(executed).toEqual(['first', 'second']);
    expect(resumed.value.timeline.phase).toBe('free');
    expect(resumed.value.events.activeEventId).toBeNull();
    expect(resumed.value.events.instances[0]).toMatchObject({
      status: 'resolved',
      selectedChoiceId: 'continue',
    });
    expect(resumed.value.time).toEqual({ year: 2027, month: 10 });
  });
});
