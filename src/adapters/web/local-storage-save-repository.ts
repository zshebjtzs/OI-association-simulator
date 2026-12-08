import { err, ok } from '../../core/shared/result';
import type { Result } from '../../core/shared/result';
import type { SaveError, SaveFile } from '../../core/persistence/save-file';
import { deserializeSaveFile, serializeSaveFile } from '../../core/persistence/save-file';
import type { SaveRepository } from '../../core/persistence/save-repository';

export const WEB_SAVE_PREFIX = 'oi-association-simulator:save:';

/** Browser persistence adapter. The core save format remains platform-independent. */
export class LocalStorageSaveRepository implements SaveRepository {
  constructor(private readonly storage: Storage) {}

  async save(slotId: string, saveFile: SaveFile): Promise<Result<void, SaveError>> {
    if (slotId.trim().length === 0) {
      return err({ code: 'invalid-save', message: 'Save slot ID must not be empty.' });
    }
    const serialized = serializeSaveFile(saveFile);
    if (!serialized.ok) return serialized;
    try {
      this.storage.setItem(`${WEB_SAVE_PREFIX}${slotId}`, serialized.value);
      return ok(undefined);
    } catch {
      return err({ code: 'invalid-save', message: 'The browser could not persist this save. Check available storage space and permissions.' });
    }
  }

  async load(slotId: string): Promise<Result<SaveFile | null, SaveError>> {
    try {
      const serialized = this.storage.getItem(`${WEB_SAVE_PREFIX}${slotId}`);
      return serialized === null ? ok(null) : deserializeSaveFile(serialized);
    } catch {
      return err({ code: 'invalid-save', message: 'The browser could not read this save. Check storage permissions.' });
    }
  }

  async listSlots(): Promise<readonly string[]> {
    try {
      const slots: string[] = [];
      for (let index = 0; index < this.storage.length; index += 1) {
        const key = this.storage.key(index);
        if (key?.startsWith(WEB_SAVE_PREFIX)) slots.push(key.slice(WEB_SAVE_PREFIX.length));
      }
      return slots.sort();
    } catch {
      return [];
    }
  }
}
