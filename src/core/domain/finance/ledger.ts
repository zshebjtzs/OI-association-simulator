import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { isValidFinanceState } from './validation';
import type { CashFlowDirection, FinanceState } from './types';

export interface PartnershipCashFlowInput {
  readonly transactionId: string;
  readonly partnershipId: string;
  readonly direction: CashFlowDirection;
  readonly amount: number;
  readonly occurredAt: string;
}

export type PartnershipCashFlowError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-finance-state'; readonly message: string }
  | { readonly code: 'invalid-transaction-id'; readonly message: string }
  | { readonly code: 'invalid-amount'; readonly message: string }
  | { readonly code: 'invalid-direction'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'partnership-not-found'; readonly message: string }
  | { readonly code: 'transaction-already-exists'; readonly message: string }
  | { readonly code: 'insufficient-funds'; readonly message: string };

export const calculateCashBalance = (finance: FinanceState): number =>
  finance.transactions.reduce(
    (balance, transaction) =>
      balance + (transaction.direction === 'inflow' ? transaction.amount : -transaction.amount),
    finance.openingBalance,
  );

const isIsoTimestamp = (value: string): boolean =>
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

/** Records an externally supplied cash transfer; it does not create or predict a payment. */
export const recordPartnershipCashFlow = (
  state: GameState,
  input: PartnershipCashFlowInput,
): Result<GameState, PartnershipCashFlowError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Partnership cash flows cannot be recorded during monthly resolution.' });
  }
  if (!isValidFinanceState(state.finance)) {
    return err({ code: 'invalid-finance-state', message: 'Finance ledger is invalid.' });
  }
  if (typeof input.transactionId !== 'string' || input.transactionId.trim().length === 0) {
    return err({ code: 'invalid-transaction-id', message: 'Transaction ID must not be empty.' });
  }
  if (typeof input.amount !== 'number' || !Number.isSafeInteger(input.amount) || input.amount <= 0) {
    return err({ code: 'invalid-amount', message: 'Cash-flow amount must be a positive safe integer.' });
  }
  if (input.direction !== 'inflow' && input.direction !== 'outflow') {
    return err({ code: 'invalid-direction', message: 'Direction must be inflow or outflow.' });
  }
  if (!isIsoTimestamp(input.occurredAt) || Date.parse(input.occurredAt) < Date.parse(state.meta.updatedAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be a canonical timestamp no earlier than the latest game update.' });
  }

  const partnership = state.organization.partnerships.find((item) => item.id === input.partnershipId);
  if (!partnership || partnership.status !== 'active') {
    return err({ code: 'partnership-not-found', message: 'An active partnership is required for a cash-flow transaction.' });
  }
  if (Date.parse(input.occurredAt) < Date.parse(partnership.formedAt)) {
    return err({ code: 'invalid-timestamp', message: 'A cash flow cannot precede the partnership formation.' });
  }
  if (state.finance.transactions.some((item) => item.id === input.transactionId)) {
    return err({ code: 'transaction-already-exists', message: 'Transaction ID has already been recorded.' });
  }

  const balance = calculateCashBalance(state.finance);
  if (input.direction === 'outflow' && input.amount > balance) {
    return err({ code: 'insufficient-funds', message: 'Cash outflow exceeds the available balance.' });
  }
  const nextBalance = balance + (input.direction === 'inflow' ? input.amount : -input.amount);
  if (!Number.isSafeInteger(nextBalance) || nextBalance < 0) {
    return err({ code: 'invalid-amount', message: 'Cash-flow would produce an invalid balance.' });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: input.occurredAt },
    finance: {
      ...state.finance,
      transactions: [...state.finance.transactions, {
        id: input.transactionId,
        partnershipId: partnership.id,
        direction: input.direction,
        amount: input.amount,
        occurredAt: input.occurredAt,
      }],
    },
  });
};
