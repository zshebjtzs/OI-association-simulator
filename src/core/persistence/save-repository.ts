import type { Result } from '../shared/result';
import type { SaveError, SaveFile } from './save-file';

export interface SaveRepository {
  save(slotId: string, saveFile: SaveFile): Promise<Result<void, SaveError>>;
  load(slotId: string): Promise<Result<SaveFile | null, SaveError>>;
  listSlots(): Promise<readonly string[]>;
}
