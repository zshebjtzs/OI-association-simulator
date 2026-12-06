import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';

export type GameCommand = {
  readonly type: 'association.rename';
  readonly name: string;
  readonly occurredAt: string;
};

export type CommandError =
  | { readonly code: 'unknown-command'; readonly message: string }
  | { readonly code: 'invalid-payload'; readonly message: string }
  | { readonly code: 'invalid-association-name'; readonly message: string }
  | { readonly code: 'time-not-free'; readonly message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

export const executeCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, CommandError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Player management commands are unavailable during monthly resolution.' });
  }

  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-payload', message: 'Command must be an object with a type.' });
  }

  if (input.type !== 'association.rename') {
    return err({ code: 'unknown-command', message: `Unknown command: ${input.type}` });
  }

  if (typeof input.name !== 'string' || !isIsoDate(input.occurredAt)) {
    return err({
      code: 'invalid-payload',
      message: 'association.rename requires a string name and ISO timestamp.',
    });
  }

  const name = input.name.trim();
  if (name.length === 0) {
    return err({
      code: 'invalid-association-name',
      message: 'Association name must not be empty.',
    });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: input.occurredAt },
    association: { ...state.association, name },
  });
};
