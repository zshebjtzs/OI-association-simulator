import { err, ok, type Result } from '../shared/result';
import type { GameState } from '../domain/game-state';
import { isValidGameTime } from '../domain/shared/game-time';
import { isValidRngState } from '../domain/shared/rng';

export const CURRENT_SAVE_SCHEMA_VERSION = 1;

export interface SaveFile {
  readonly schemaVersion: typeof CURRENT_SAVE_SCHEMA_VERSION;
  readonly savedAt: string;
  readonly gameState: GameState;
}

export type SaveError =
  | { readonly code: 'invalid-save'; readonly message: string }
  | { readonly code: 'invalid-json'; readonly message: string }
  | { readonly code: 'unsupported-version'; readonly message: string };

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const hasExactKeys = (value: Record<string, unknown>, expected: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return (
    actual.length === expected.length &&
    actual.every((key) => typeof key === 'string' && expected.includes(key))
  );
};

const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

export const isValidGameState = (value: unknown): value is GameState => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['meta', 'time', 'association', 'rng']) ||
    !isPlainRecord(value.meta) ||
    !hasExactKeys(value.meta, ['id', 'createdAt', 'updatedAt']) ||
    !isPlainRecord(value.time) ||
    !hasExactKeys(value.time, ['year', 'month']) ||
    !isPlainRecord(value.rng) ||
    !hasExactKeys(value.rng, ['algorithm', 'seed', 'state', 'draws']) ||
    !isPlainRecord(value.association) ||
    !hasExactKeys(value.association, ['name'])
  ) {
    return false;
  }

  return (
    typeof value.meta.id === 'string' &&
    value.meta.id.trim().length > 0 &&
    isIsoDate(value.meta.createdAt) &&
    isIsoDate(value.meta.updatedAt) &&
    isValidGameTime(value.time) &&
    typeof value.association.name === 'string' &&
    value.association.name.trim().length > 0 &&
    isValidRngState(value.rng)
  );
};

export const isValidSaveFile = (value: unknown): value is SaveFile => {
  if (!isPlainRecord(value) || !hasExactKeys(value, ['schemaVersion', 'savedAt', 'gameState'])) {
    return false;
  }

  return (
    value.schemaVersion === CURRENT_SAVE_SCHEMA_VERSION &&
    isIsoDate(value.savedAt) &&
    isValidGameState(value.gameState)
  );
};

export const createSaveFile = (gameState: GameState, savedAt: string): Result<SaveFile, SaveError> => {
  const candidate: SaveFile = {
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    savedAt,
    gameState,
  };

  if (!isValidSaveFile(candidate)) {
    return err({ code: 'invalid-save', message: 'Game state or save timestamp is invalid.' });
  }

  return ok(candidate);
};

/**
 * Central migration entry point. Version 1 is the first persisted schema,
 * so there are currently no historical migrations to apply.
 */
export const migrateSaveFile = (value: unknown): Result<SaveFile, SaveError> => {
  if (!isPlainRecord(value) || typeof value.schemaVersion !== 'number') {
    return err({ code: 'invalid-save', message: 'Save data has no valid schema version.' });
  }

  if (value.schemaVersion !== CURRENT_SAVE_SCHEMA_VERSION) {
    return err({
      code: 'unsupported-version',
      message: `Save schema version ${value.schemaVersion} is not supported.`,
    });
  }

  if (!isValidSaveFile(value)) {
    return err({ code: 'invalid-save', message: 'Save data does not match the current schema.' });
  }

  return ok(value);
};

export const serializeSaveFile = (saveFile: SaveFile): Result<string, SaveError> => {
  if (!isValidSaveFile(saveFile)) {
    return err({ code: 'invalid-save', message: 'Cannot serialize an invalid save file.' });
  }

  return ok(JSON.stringify(saveFile));
};

export const deserializeSaveFile = (serialized: string): Result<SaveFile, SaveError> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return err({ code: 'invalid-json', message: 'Save data is not valid JSON.' });
  }

  return migrateSaveFile(parsed);
};
