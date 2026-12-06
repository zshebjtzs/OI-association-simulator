import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  recordCooperationOutcome,
  type CooperationOutcome,
  type CooperationOutcomeError,
} from '../../domain/organization/cooperation';

export interface CooperationOutcomeCommand {
  readonly type: 'cooperation-opportunity.record-outcome';
  readonly opportunityId: string;
  readonly outcome: CooperationOutcome;
  readonly occurredAt: string;
}

export type CooperationOutcomeCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | CooperationOutcomeError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

/** Accepts a result from the external negotiation simulation, not a player-selected outcome. */
export const executeCooperationOutcomeCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, CooperationOutcomeCommandError> => {
  if (!isRecord(input) ||
      !hasExactKeys(input, ['type', 'opportunityId', 'outcome', 'occurredAt']) ||
      input.type !== 'cooperation-opportunity.record-outcome' ||
      typeof input.opportunityId !== 'string' || input.opportunityId.trim().length === 0 ||
      (input.outcome !== 'established' && input.outcome !== 'unsuccessful') ||
      typeof input.occurredAt !== 'string') {
    return err({
      code: 'invalid-command',
      message: 'cooperation-opportunity.record-outcome requires opportunityId, an external outcome, and occurredAt.',
    });
  }

  return recordCooperationOutcome(state, input.opportunityId, input.outcome, input.occurredAt);
};
