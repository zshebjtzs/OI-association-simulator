import { err, ok } from '../shared/result';
import type { Result } from '../shared/result';
import type { SaveError, SaveFile } from './save-file';
import { deserializeSaveFile, serializeSaveFile } from './save-file';
import type { SaveRepository } from './save-repository';

export class MemorySaveRepository implements SaveRepository {
  readonly #records = new Map<string, string>();

  async save(slotId: string, saveFile: SaveFile): Promise<Result<void, SaveError>> {
    if (slotId.trim().length === 0) {
      return err({ code: 'invalid-save', message: 'Save slot ID must not be empty.' });
    }

    const serialized = serializeSaveFile(saveFile);
    if (!serialized.ok) return serialized;

    this.#records.set(slotId, serialized.value);
    return ok(undefined);
  }

  async load(slotId: string): Promise<Result<SaveFile | null, SaveError>> {
    const serialized = this.#records.get(slotId);
    if (serialized === undefined) return ok(null);
    return deserializeSaveFile(serialized);
  }

  async listSlots(): Promise<readonly string[]> {
    return [...this.#records.keys()].sort();
  }
}
