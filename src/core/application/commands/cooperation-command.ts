import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { decideCooperationOpportunity, type CooperationDecision, type CooperationDecisionError } from '../../domain/organization/cooperation';

export type CooperationCommand = {
  readonly type: 'cooperation-opportunity.decide';
  readonly opportunityId: string;
  readonly decision: CooperationDecision;
  readonly occurredAt: string;
};

export type CooperationCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | CooperationDecisionError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executeCooperationCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, CooperationCommandError> => {
  if (!isRecord(input) ||
      !hasExactKeys(input, ['type', 'opportunityId', 'decision', 'occurredAt']) ||
      input.type !== 'cooperation-opportunity.decide' ||
      typeof input.opportunityId !== 'string' || input.opportunityId.trim().length === 0 ||
      (input.decision !== 'pursue' && input.decision !== 'decline') ||
      typeof input.occurredAt !== 'string') {
    return err({
      code: 'invalid-command',
      message: 'cooperation-opportunity.decide requires opportunityId, a pursue/decline decision, and occurredAt.',
    });
  }

  return decideCooperationOpportunity(state, input.opportunityId, input.decision, input.occurredAt);
};
