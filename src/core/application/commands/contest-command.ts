import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { createContestInstance } from '../../domain/contest/engine';
import type { ContestInstanceInput } from '../../domain/contest/types';
import type { ContestError } from '../../domain/contest/engine';
import { isValidContestDefinition } from '../../domain/contest/validation';
import { noipContestDefinition } from '../../../data/competitions/noip';

export type ContestCommand = {
  readonly type: 'contest.create-instance';
  readonly definitionId: string;
  readonly instance: ContestInstanceInput;
  readonly occurredAt: string;
};

export type ContestCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | ContestError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executeContestCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, ContestCommandError> => {
  if (
    !isRecord(input) ||
    input.type !== 'contest.create-instance' ||
    typeof input.definitionId !== 'string' ||
    typeof input.occurredAt !== 'string' ||
    !isRecord(input.instance) ||
    !hasExactKeys(input.instance, ['id', 'seasonStartYear', 'problemSettingProjectId']) ||
    typeof input.instance.id !== 'string' ||
    typeof input.instance.seasonStartYear !== 'number' ||
    !Number.isSafeInteger(input.instance.seasonStartYear) ||
    typeof input.instance.problemSettingProjectId !== 'string'
  ) {
    return err({
      code: 'invalid-command',
      message: 'contest.create-instance requires a definition ID, instance details, and occurredAt.',
    });
  }

  const definitions = [noipContestDefinition];
  const definition = definitions.find((item) => item.id === input.definitionId);
  if (!definition || !isValidContestDefinition(definition)) {
    return err({
      code: 'invalid-command',
      message: `Contest definition "${input.definitionId}" is not registered.`,
    });
  }

  return createContestInstance(
    state,
    definition,
    input.instance as unknown as ContestInstanceInput,
    input.occurredAt,
  );
};
