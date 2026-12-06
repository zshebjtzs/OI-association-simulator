import { describe, expect, it } from 'vitest';
import { createNewGame } from '../../domain/new-game';
import { executeCommand } from './game-command';
import { getGameOverview } from '../queries/game-query';

const createState = () => {
  const result = createNewGame({
    id: 'game-001',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '初始协会',
    rngSeed: 7,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

describe('game command boundary', () => {
  it('returns a new state without mutating the previous state', () => {
    const state = createState();
    const result = executeCommand(state, {
      type: 'association.rename',
      name: '  新协会  ',
      occurredAt: '2026-12-07T00:00:00.000Z',
    });

    expect(result.ok).toBe(true);
    expect(state.association.name).toBe('初始协会');
    if (!result.ok) return;
    expect(result.value.association.name).toBe('新协会');
    expect(result.value.meta.updatedAt).toBe('2026-12-07T00:00:00.000Z');
  });

  it('rejects invalid commands without changing the input state', () => {
    const state = createState();
    const result = executeCommand(state, {
      type: 'association.rename',
      name: '   ',
      occurredAt: '2026-12-07T00:00:00.000Z',
    });

    expect(result.ok).toBe(false);
    expect(state.association.name).toBe('初始协会');
  });

  it('provides a read-only query projection', () => {
    const state = createState();
    expect(getGameOverview(state)).toEqual({
      gameId: 'game-001',
      associationName: '初始协会',
      year: 2027,
      month: 9,
      randomDrawCount: 0,
      timePhase: 'free',
    });
  });
  it('blocks free-management commands while the monthly engine is resolving', () => {
    const state = createState();
    const lockedState = {
      ...state,
      timeline: {
        ...state.timeline,
        phase: 'resolving',
        resolution: {},
      },
    } as unknown as typeof state;

    const result = executeCommand(lockedState, {
      type: 'association.rename',
      name: '不应修改',
      occurredAt: '2026-12-07T00:00:00.000Z',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'time-not-free' },
    });
    expect(state.association.name).toBe('初始协会');
  });

});
