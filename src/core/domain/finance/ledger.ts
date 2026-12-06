import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { isValidFinanceState } from './validation';
import type { CashFlowDirection, ContestSettlementTransaction, FinanceState } from './types';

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
  finance.transactions.reduce((balance, transaction) => {
    if ('kind' in transaction && transaction.kind === 'contest-settlement') return balance + transaction.revenue - transaction.directCosts;
    if ('kind' in transaction && transaction.kind === 'resource-maintenance') return balance - transaction.amount;
    return balance + (transaction.direction === 'inflow' ? transaction.amount : -transaction.amount);
  }, finance.openingBalance);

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


export interface ContestSettlementInput {
  readonly reportId: string;
  readonly revenue: number;
  readonly directCosts: number;
  readonly occurredAt: string;
}

export type ContestSettlementError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-finance-state'; readonly message: string }
  | { readonly code: 'invalid-settlement'; readonly message: string }
  | { readonly code: 'report-not-found'; readonly message: string }
  | { readonly code: 'settlement-already-recorded'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'insufficient-funds'; readonly message: string };

/** Atomically records a contest's actual revenue and direct costs against its postmortem report. */
export const recordContestSettlement = (
  state: GameState,
  input: ContestSettlementInput,
): Result<GameState, ContestSettlementError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Contest finances can only be settled during free management.' });
  }
  if (!isValidFinanceState(state.finance)) {
    return err({ code: 'invalid-finance-state', message: 'Finance ledger is invalid.' });
  }
  if (typeof input.reportId !== 'string' || input.reportId.trim().length === 0 ||
      !Number.isSafeInteger(input.revenue) || input.revenue < 0 ||
      !Number.isSafeInteger(input.directCosts) || input.directCosts < 0 ||
      (input.revenue === 0 && input.directCosts === 0)) {
    return err({ code: 'invalid-settlement', message: 'A settlement requires a report ID and non-negative safe-integer revenue/costs, with at least one non-zero amount.' });
  }
  if (!isIsoTimestamp(input.occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be a canonical ISO timestamp.' });
  }

  const report = state.contests.reports.find((item) => item.id === input.reportId);
  const instance = report
    ? state.contests.instances.find((item) => item.id === report.contestInstanceId)
    : undefined;
  if (!report || !instance || instance.resultReportId !== report.id || instance.status === 'planned') {
    return err({ code: 'report-not-found', message: 'A completed contest instance with its persisted postmortem report is required.' });
  }
  if (report.financialSettlementId !== null) {
    return err({ code: 'settlement-already-recorded', message: 'This contest report has already been financially settled.' });
  }
  if (report.resourceUsage?.source === 'simulated' && input.directCosts < report.resourceUsage.costBreakdown.total) {
    return err({ code: 'invalid-settlement', message: 'Direct costs must include the resource operating cost calculated in the postmortem report.' });
  }
  if (Date.parse(input.occurredAt) < Math.max(Date.parse(state.meta.updatedAt), Date.parse(report.generatedAt))) {
    return err({ code: 'invalid-timestamp', message: 'Settlement time cannot precede the latest game update or report generation.' });
  }

  const settlementId = `contest-settlement:${report.id}`;
  if (state.finance.transactions.some((item) => item.id === settlementId)) {
    return err({ code: 'settlement-already-recorded', message: 'A settlement transaction already exists for this report.' });
  }

  const balance = calculateCashBalance(state.finance);
  const availableAfterRevenue = balance + input.revenue;
  const nextBalance = availableAfterRevenue - input.directCosts;
  if (!Number.isSafeInteger(availableAfterRevenue) || !Number.isSafeInteger(nextBalance)) {
    return err({ code: 'invalid-settlement', message: 'Settlement amounts exceed the safe integer range.' });
  }
  if (input.directCosts > availableAfterRevenue || nextBalance < 0) {
    return err({ code: 'insufficient-funds', message: 'Contest direct costs exceed available funds plus this contest revenue.' });
  }

  const transaction: ContestSettlementTransaction = {
    kind: 'contest-settlement',
    id: settlementId,
    contestInstanceId: instance.id,
    reportId: report.id,
    revenue: input.revenue,
    directCosts: input.directCosts,
    occurredAt: input.occurredAt,
  };
  const netCashFlow = input.revenue - input.directCosts;
  const updatedReport = {
    ...report,
    financialSettlementId: settlementId,
    notes: [
      ...report.notes,
      { kind: 'fact' as const, text: `赛事实际收入为 ${input.revenue}，直接支出为 ${input.directCosts}。` },
      { kind: 'assessment' as const, text: netCashFlow >= 0
        ? `本场赛事净现金流为 +${netCashFlow}。`
        : `本场赛事净现金流为 ${netCashFlow}。` },
    ],
  };

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: input.occurredAt },
    finance: { ...state.finance, transactions: [...state.finance.transactions, transaction] },
    contests: {
      ...state.contests,
      reports: state.contests.reports.map((item) => item.id === report.id ? updatedReport : item),
    },
  });
};
