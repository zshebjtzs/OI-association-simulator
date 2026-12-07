import { describe, expect, it } from 'vitest';
import { createSaveFile } from '../../core/persistence/save-file';
import { createNewGame } from '../../core/domain/new-game';
import { LocalStorageSaveRepository, WEB_SAVE_PREFIX } from './local-storage-save-repository';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length(): number { return this.values.size; }
  clear(): void { this.values.clear(); }
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string): void { this.values.delete(key); }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}

describe('LocalStorageSaveRepository', () => {
  it('round-trips a validated save and lists slots', async () => {
    const state = createNewGame({
      id: 'web-save-test',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '浏览器存档测试',
      rngSeed: 20261207,
      initialFunds: 1000,
    });
    expect(state.ok).toBe(true);
    if (!state.ok) return;
    const save = createSaveFile(state.value, '2026-12-07T00:01:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;

    const storage = new MemoryStorage();
    const repository = new LocalStorageSaveRepository(storage);
    expect((await repository.save('autosave', save.value)).ok).toBe(true);
    expect(storage.getItem(`${WEB_SAVE_PREFIX}autosave`)).not.toBeNull();
    expect(await repository.listSlots()).toEqual(['autosave']);
    const loaded = await repository.load('autosave');
    expect(loaded).toMatchObject({ ok: true, value: { gameState: state.value } });
  });

  it('reports corrupted saves instead of replacing them with a new game', async () => {
    const storage = new MemoryStorage();
    storage.setItem(`${WEB_SAVE_PREFIX}broken`, '{invalid json');
    const repository = new LocalStorageSaveRepository(storage);
    expect(await repository.load('broken')).toMatchObject({
      ok: false,
      error: { code: 'invalid-json' },
    });
  });

  it('does not silently overwrite data when browser storage throws', async () => {
    const storage = new MemoryStorage();
    storage.setItem = () => { throw new Error('quota exceeded'); };
    const repository = new LocalStorageSaveRepository(storage);
    const state = createNewGame({
      id: 'storage-error-test',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '存储错误测试',
      rngSeed: 1,
    });
    expect(state.ok).toBe(true);
    if (!state.ok) return;
    const save = createSaveFile(state.value, '2026-12-07T00:01:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    expect(await repository.save('autosave', save.value)).toMatchObject({
      ok: false,
      error: { code: 'invalid-save' },
    });
  });
});
