import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  setPersonnelMonthlyAvailability,
  setPersonnelServiceCapacity,
  type PersonnelCapacityError,
} from '../../domain/organization/personnel-capacity';
import type { GameTime } from '../../domain/shared/game-time';

export type PersonnelCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | { readonly code: 'time-not-free'; readonly message: string }
  | PersonnelCapacityError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executePersonnelCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, PersonnelCommandError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Personnel management commands are unavailable during monthly resolution.' });
  }
  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-command', message: 'Personnel command must be an object with a type.' });
  }
  if (input.type === 'personnel.set-service-capacity') {
    if (!hasExactKeys(input, ['type', 'personnelId', 'capacityUnits', 'occurredAt']) ||
        typeof input.personnelId !== 'string' || typeof input.capacityUnits !== 'number' ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'personnel.set-service-capacity requires personnelId, capacityUnits, and occurredAt.' });
    }
    return setPersonnelServiceCapacity(state, {
      personnelId: input.personnelId,
      capacityUnits: input.capacityUnits,
    }, input.occurredAt);
  }
  if (input.type === 'personnel.set-monthly-availability') {
    if (!hasExactKeys(input, ['type', 'personnelId', 'effectiveAt', 'capacityUnits', 'occurredAt']) ||
        typeof input.personnelId !== 'string' ||
        typeof input.effectiveAt !== 'object' || input.effectiveAt === null || Array.isArray(input.effectiveAt) ||
        !hasExactKeys(input.effectiveAt as Record<string, unknown>, ['year', 'month']) ||
        typeof input.capacityUnits !== 'number' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'personnel.set-monthly-availability requires personnelId, effectiveAt, capacityUnits, and occurredAt.' });
    }
    return setPersonnelMonthlyAvailability(state, {
      personnelId: input.personnelId,
      effectiveAt: input.effectiveAt as GameTime,
      capacityUnits: input.capacityUnits,
    }, input.occurredAt);
  }
  return err({ code: 'invalid-command', message: 'Unknown personnel command: ' + input.type });
};
