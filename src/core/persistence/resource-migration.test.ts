import { describe, expect, it } from 'vitest';
import { createNewGame } from '../domain/new-game';
import { migrateSaveFile } from './save-file';

describe('resource ledger save migration', () => {
  it('migrates v11 saves by adding an empty resource ledger without inventing history', () => {
    const created = createNewGame({
      id: 'resource-migration',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '迁移测试协会',
      rngSeed: 20261206,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const { resources, ...legacyGameState } = created.value;
    void resources;
    const migrated = migrateSaveFile({
      schemaVersion: 11,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyGameState,
    });

    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(12);
    expect(migrated.value.gameState.resources).toEqual({ pools: [], reservations: [] });
  });
});
