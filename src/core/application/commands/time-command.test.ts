import { describe, expect, it } from 'vitest';
import { createNewGame } from '../../domain/new-game';
import type { GameState } from '../../domain/game-state';
import type { TaskExecutor } from '../../domain/time/engine';
import { executeTimeCommand } from './time-command';

const createState = (): GameState => {
  const result = createNewGame({
    id: 'time-command-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '时间命令测试协会',
    rngSeed: 9,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const executor: TaskExecutor = (state) => ({
  kind: 'completed',
  nextState: state,
  message: '完成',
});

describe('time application commands', () => {
  it('routes explicit month advancement through the application boundary', () => {
    const state = createState();
    const result = executeTimeCommand(state, {
      type: 'time.advance-month',
      occurredAt: '2026-12-06T01:00:00.000Z',
    }, executor);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.time).toEqual({ year: 2027, month: 10 });
    expect(state.time).toEqual({ year: 2027, month: 9 });
  });

  it('rejects unknown and malformed commands without mutating state', () => {
    const state = createState();

    expect(executeTimeCommand(state, { type: 'time.skip-year' }, executor)).toMatchObject({
      ok: false,
      error: { code: 'invalid-command' },
    });
    expect(executeTimeCommand(state, { type: 'time.advance-month' }, executor)).toMatchObject({
      ok: false,
      error: { code: 'invalid-command' },
    });
    expect(state.time).toEqual({ year: 2027, month: 9 });
  });
});
