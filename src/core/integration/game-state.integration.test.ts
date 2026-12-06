import { describe, expect, it } from 'vitest';
import { executeCommand } from '../application/commands/game-command';
import { getGameOverview } from '../application/queries/game-query';
import { createNewGame } from '../domain/new-game';
import { nextUint32 } from '../domain/shared/rng';
import { MemorySaveRepository } from '../persistence/memory-save-repository';
import { createSaveFile } from '../persistence/save-file';

describe('core game state integration', () => {
  it('initializes, mutates, saves, restores, queries, and resumes deterministic randomness', async () => {
    const initialized = createNewGame({
      id: 'integration-game',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '初始协会',
      rngSeed: 20261206,
    });
    expect(initialized.ok).toBe(true);
    if (!initialized.ok) return;

    const renamed = executeCommand(initialized.value, {
      type: 'association.rename',
      name: '重建中的协会',
      occurredAt: '2026-12-06T00:05:00.000Z',
    });
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;

    const randomStep = nextUint32(renamed.value.rng);
    const stateBeforeSave = { ...renamed.value, rng: randomStep.rng };
    const save = createSaveFile(stateBeforeSave, '2026-12-06T00:10:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;

    const repository = new MemorySaveRepository();
    const saved = await repository.save('main', save.value);
    expect(saved.ok).toBe(true);

    const loaded = await repository.load('main');
    expect(loaded.ok).toBe(true);
    if (!loaded.ok || loaded.value === null) return;

    expect(loaded.value.gameState).toEqual(stateBeforeSave);
    expect(getGameOverview(loaded.value.gameState)).toMatchObject({
      gameId: 'integration-game',
      associationName: '重建中的协会',
      year: 2027,
      month: 9,
      randomDrawCount: 1,
    });
    expect(nextUint32(loaded.value.gameState.rng)).toEqual(nextUint32(stateBeforeSave.rng));
  });
});
