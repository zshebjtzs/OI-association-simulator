import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  recordContestSettlement,
  type ContestSettlementError,
} from '../../domain/finance/ledger';

export interface ContestFinancialSettlementCommand {
  readonly type: 'contest.settle-finances';
  readonly reportId: string;
  readonly revenue: number;
  readonly directCosts: number;
  readonly occurredAt: string;
}

export type ContestFinancialSettlementCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | ContestSettlementError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

/** Settles one persisted contest report using externally supplied actual totals. */
export const executeContestFinancialSettlementCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, ContestFinancialSettlementCommandError> => {
  if (!isRecord(input) ||
      !hasExactKeys(input, ['type', 'reportId', 'revenue', 'directCosts', 'occurredAt']) ||
      input.type !== 'contest.settle-finances' ||
      typeof input.reportId !== 'string' ||
      typeof input.revenue !== 'number' ||
      typeof input.directCosts !== 'number' ||
      typeof input.occurredAt !== 'string') {
    return err({
      code: 'invalid-command',
      message: 'contest.settle-finances requires a report ID, revenue, direct costs, and occurredAt.',
    });
  }

  return recordContestSettlement(state, {
    reportId: input.reportId,
    revenue: input.revenue,
    directCosts: input.directCosts,
    occurredAt: input.occurredAt,
  });
};
