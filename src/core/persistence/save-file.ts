import { err, ok, type Result } from '../shared/result';
import type { GameState } from '../domain/game-state';
import { isValidGameTime } from '../domain/shared/game-time';
import type { GameTime } from '../domain/shared/game-time';
import type { TimeEngineState } from '../domain/time/types';
import { isValidRngState } from '../domain/shared/rng';
import { createInitialCompetitionState } from '../domain/competition/problem-setting/types';
import { isValidCompetitionState } from '../domain/competition/problem-setting/validation';
import { createInitialOrganizationState } from '../domain/organization/types';
import { isValidOrganizationState } from '../domain/organization/validation';
import { createInitialTimeEngineState } from '../domain/time/types';
import { isValidTimeEngineState } from '../domain/time/validation';

export const CURRENT_SAVE_SCHEMA_VERSION = 3;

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
  return actual.length === expected.length &&
    actual.every((key) => typeof key === 'string' && expected.includes(key));
};

const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const hasValidCoreFields = (value: Record<string, unknown>): boolean =>
  isPlainRecord(value.meta) &&
  hasExactKeys(value.meta, ['id', 'createdAt', 'updatedAt']) &&
  typeof value.meta.id === 'string' &&
  value.meta.id.trim().length > 0 &&
  isIsoDate(value.meta.createdAt) &&
  isIsoDate(value.meta.updatedAt) &&
  isPlainRecord(value.time) &&
  hasExactKeys(value.time, ['year', 'month']) &&
  isValidGameTime(value.time) &&
  isPlainRecord(value.association) &&
  hasExactKeys(value.association, ['name']) &&
  typeof value.association.name === 'string' &&
  value.association.name.trim().length > 0 &&
  isPlainRecord(value.rng) &&
  hasExactKeys(value.rng, ['algorithm', 'seed', 'state', 'draws']) &&
  isValidRngState(value.rng);

const isValidGameStateV1 = (value: unknown): boolean =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['meta', 'time', 'association', 'rng']) &&
  hasValidCoreFields(value);

const isValidGameStateV2 = (value: unknown): boolean => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['meta', 'time', 'timeline', 'association', 'rng']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline)
  ) {
    return false;
  }

  const timeline = value.timeline as TimeEngineState;
  const gameTime = value.time as GameTime;
  const resolution = timeline.resolution;
  return (
    resolution === null ||
    (resolution.targetTime.year === gameTime.year &&
      resolution.targetTime.month === gameTime.month)
  );
};

const hasConsistentProblemSettingTasks = (gameState: GameState): boolean => {
  const personnelIds = new Set(gameState.organization.personnel.map((person) => person.id));

  for (const project of gameState.competition.problemSettingProjects) {
    if (project.teamMemberIds.some((id) => !personnelIds.has(id))) return false;

    const relatedTasks = gameState.timeline.scheduledTasks.filter((task) => {
      if (
        task.kind !== 'system.problem-setting.complete' ||
        typeof task.payload !== 'object' ||
        task.payload === null ||
        Array.isArray(task.payload)
      ) {
        return false;
      }
      return (task.payload as { readonly projectId?: unknown }).projectId === project.id;
    });

    if (project.status === 'planned') {
      if (relatedTasks.length !== 0) return false;
      continue;
    }

    if (relatedTasks.length !== 1) return false;
    const task = relatedTasks[0];
    if (
      !task ||
      task.id !== `problem-setting:${project.id}` ||
      project.dueAt === null ||
      task.due.year !== project.dueAt.year ||
      task.due.month !== project.dueAt.month
    ) {
      return false;
    }

    if (project.status === 'working') {
      if (task.status !== 'planned' || task.outcome !== null) return false;
    } else if (
      task.status !== 'completed' ||
      task.outcome?.kind !== 'completed'
    ) {
      return false;
    }
  }

  for (const task of gameState.timeline.scheduledTasks) {
    if (task.kind !== 'system.problem-setting.complete') continue;
    if (
      typeof task.payload !== 'object' ||
      task.payload === null ||
      Array.isArray(task.payload)
    ) {
      return false;
    }
    const projectId = (task.payload as { readonly projectId?: unknown }).projectId;
    if (
      typeof projectId !== 'string' ||
      !gameState.competition.problemSettingProjects.some((project) => project.id === projectId) ||
      task.id !== `problem-setting:${projectId}`
    ) {
      return false;
    }
  }

  return true;
};

export const isValidGameState = (value: unknown): value is GameState => {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['meta', 'time', 'timeline', 'association', 'organization', 'competition', 'rng']) ||
    !hasValidCoreFields(value) ||
    !isValidTimeEngineState(value.timeline) ||
    !isValidOrganizationState(value.organization) ||
    !isValidCompetitionState(value.competition)
  ) {
    return false;
  }

  const gameState = value as unknown as GameState;
  const timeline = gameState.timeline;
  const gameTime = gameState.time;
  const resolution = timeline.resolution;
  const timelineMatchesGameTime =
    resolution === null ||
    (resolution.targetTime.year === gameTime.year &&
      resolution.targetTime.month === gameTime.month);

  return timelineMatchesGameTime && hasConsistentProblemSettingTasks(gameState);
};

const isValidSaveEnvelope = (value: unknown, version: number): value is Record<string, unknown> =>
  isPlainRecord(value) &&
  hasExactKeys(value, ['schemaVersion', 'savedAt', 'gameState']) &&
  value.schemaVersion === version &&
  isIsoDate(value.savedAt);

const isValidSaveFileV1 = (value: unknown): value is {
  readonly schemaVersion: 1;
  readonly savedAt: string;
  readonly gameState: {
    readonly meta: GameState['meta'];
    readonly time: GameState['time'];
    readonly association: GameState['association'];
    readonly rng: GameState['rng'];
  };
} => isValidSaveEnvelope(value, 1) && isValidGameStateV1(value.gameState);

const isValidSaveFileV2 = (value: unknown): value is {
  readonly schemaVersion: 2;
  readonly savedAt: string;
  readonly gameState: Omit<GameState, 'organization' | 'competition'>;
} => isValidSaveEnvelope(value, 2) && isValidGameStateV2(value.gameState);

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
 * Ordered migrations:
 * v1 adds the monthly timeline; v2 adds empty organization and competition roots.
 * No initial personnel, resources, or business projects are invented.
 */
export const migrateSaveFile = (value: unknown): Result<SaveFile, SaveError> => {
  if (!isPlainRecord(value) || typeof value.schemaVersion !== 'number') {
    return err({ code: 'invalid-save', message: 'Save data has no valid schema version.' });
  }

  let current: unknown = value;

  if (isPlainRecord(current) && current.schemaVersion === 1) {
    if (!isValidSaveFileV1(current)) {
      return err({ code: 'invalid-save', message: 'Version 1 save data does not match its schema.' });
    }

    current = {
      schemaVersion: 2,
      savedAt: current.savedAt,
      gameState: {
        ...current.gameState,
        timeline: createInitialTimeEngineState(),
      },
    };
  }

  if (isPlainRecord(current) && current.schemaVersion === 2) {
    if (!isValidSaveFileV2(current)) {
      return err({ code: 'invalid-save', message: 'Version 2 save data does not match its schema.' });
    }

    current = {
      schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      savedAt: current.savedAt,
      gameState: {
        ...current.gameState,
        organization: createInitialOrganizationState(),
        competition: createInitialCompetitionState(),
      },
    };
  }

  if (!isPlainRecord(current) || current.schemaVersion !== CURRENT_SAVE_SCHEMA_VERSION) {
    const version = isPlainRecord(current) ? current.schemaVersion : 'unknown';
    return err({
      code: 'unsupported-version',
      message: `Save schema version ${String(version)} is not supported.`,
    });
  }

  if (!isValidSaveFile(current)) {
    return err({ code: 'invalid-save', message: 'Save data does not match the current schema.' });
  }

  return ok(current);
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
