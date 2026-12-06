import { err, ok, type Result } from '../shared/result';
import type { GameState } from '../domain/game-state';
import { isValidGameTime } from '../domain/shared/game-time';
import { isValidRngState } from '../domain/shared/rng';
import { createInitialTimeEngineState } from '../domain/time/types';
import { isValidTimeEngineState } from '../domain/time/validation';

export const CURRENT_SAVE_SCHEMA_VERSION = 2;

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

const isValidGameStateV1 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['meta', 'time', 'association', 'rng']) ||
    !isPlainRecord(value.meta) ||
    !hasExactKeys(value.meta, ['id', 'createdAt', 'updatedAt']) ||
    !isPlainRecord(value.time) ||
    !hasExactKeys(value.time, ['year', 'month']) ||
    !isPlainRecord(value.association) ||
    !hasExactKeys(value.association, ['name']) ||
    !isPlainRecord(value.rng) ||
    !hasExactKeys(value.rng, ['algorithm', 'seed', 'state', 'draws'])
  ) {
    return false;
  }

  if (!isValidTimeEngineState(value.timeline)) return false;
  const activeResolution = value.timeline.resolution;
  const resolutionMatchesCurrentMonth =
    activeResolution === null ||
    (activeResolution.targetTime.year === value.time.year &&
      activeResolution.targetTime.month === value.time.month);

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

export const isValidGameState = (value: unknown): value is GameState => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['meta', 'time', 'timeline', 'association', 'rng']) ||
    !isPlainRecord(value.meta) ||
    !hasExactKeys(value.meta, ['id', 'createdAt', 'updatedAt']) ||
    !isPlainRecord(value.time) ||
    !hasExactKeys(value.time, ['year', 'month']) ||
    !isPlainRecord(value.association) ||
    !hasExactKeys(value.association, ['name']) ||
    !isPlainRecord(value.rng) ||
    !hasExactKeys(value.rng, ['algorithm', 'seed', 'state', 'draws'])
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
    isValidRngState(value.rng) &&
    resolutionMatchesCurrentMonth
  );
};

const isValidSaveEnvelope = (value: unknown, version: number): value is Record<string, unknown> => {
  return (
    isPlainRecord(value) &&
    hasExactKeys(value, ['schemaVersion', 'savedAt', 'gameState']) &&
    value.schemaVersion === version &&
    isIsoDate(value.savedAt)
  );
};

const isValidSaveFileV1 = (value: unknown): value is {
  readonly schemaVersion: 1;
  readonly savedAt: string;
  readonly gameState: {
    readonly meta: GameState['meta'];
    readonly time: GameState['time'];
    readonly association: GameState['association'];
    readonly rng: GameState['rng'];
  };
} =>
  isValidSaveEnvelope(value, 1) && isValidGameStateV1(value.gameState);

export const isValidSaveFile = (value: unknown): value is SaveFile =>
  isValidSaveEnvelope(value, CURRENT_SAVE_SCHEMA_VERSION) && isValidGameState(value.gameState);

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
 * Ordered save migration entry point. Version 1 predates the persisted
 * time-engine state; migration adds an empty Free timeline without guessing
 * any game-specific schedule or business data.
 */
export const migrateSaveFile = (value: unknown): Result<SaveFile, SaveError> => {
  if (!isPlainRecord(value) || typeof value.schemaVersion !== 'number') {
    return err({ code: 'invalid-save', message: 'Save data has no valid schema version.' });
  }

  if (value.schemaVersion === 1) {
    if (!isValidSaveFileV1(value)) {
      return err({ code: 'invalid-save', message: 'Version 1 save data does not match its schema.' });
    }

    return ok({
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      savedAt: value.savedAt,
      gameState: {
        ...value.gameState,
        timeline: createInitialTimeEngineState(),
      },
    });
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
