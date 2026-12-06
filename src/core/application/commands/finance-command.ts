import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  recordPartnershipCashFlow,
  type PartnershipCashFlowError,
} from '../../domain/finance/ledger';
import type { CashFlowDirection } from '../../domain/finance/types';

export interface PartnershipCashFlowCommand {
  readonly type: 'finance.record-partnership-cash-flow';
  readonly transactionId: string;
  readonly partnershipId: string;
  readonly direction: CashFlowDirection;
  readonly amount: number;
  readonly occurredAt: string;
}

export type FinanceCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | PartnershipCashFlowError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

/** Records an external partnership cash-flow result, not a player-created reward. */
export const executeFinanceCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, FinanceCommandError> => {
  if (!isRecord(input) ||
      !hasExactKeys(input, ['type', 'transactionId', 'partnershipId', 'direction', 'amount', 'occurredAt']) ||
      input.type !== 'finance.record-partnership-cash-flow' ||
      typeof input.transactionId !== 'string' ||
      typeof input.partnershipId !== 'string' ||
      (input.direction !== 'inflow' && input.direction !== 'outflow') ||
      typeof input.amount !== 'number' ||
      typeof input.occurredAt !== 'string') {
    return err({
      code: 'invalid-command',
      message: 'finance.record-partnership-cash-flow requires a transaction, partnership, direction, amount, and timestamp.',
    });
  }

  return recordPartnershipCashFlow(state, {
    transactionId: input.transactionId,
    partnershipId: input.partnershipId,
    direction: input.direction,
    amount: input.amount,
    occurredAt: input.occurredAt,
  });
};
