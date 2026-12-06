export type CashFlowDirection = 'inflow' | 'outflow';

export interface PartnershipCashTransaction {
  readonly id: string;
  readonly partnershipId: string;
  readonly direction: CashFlowDirection;
  readonly amount: number;
  readonly occurredAt: string;
}

export interface ContestSettlementTransaction {
  readonly kind: 'contest-settlement';
  readonly id: string;
  readonly contestInstanceId: string;
  readonly reportId: string;
  readonly revenue: number;
  readonly directCosts: number;
  readonly occurredAt: string;
}

export type FinanceTransaction = PartnershipCashTransaction | ContestSettlementTransaction;

export interface FinanceState {
  readonly openingBalance: number;
  readonly transactions: readonly FinanceTransaction[];
}

export const createInitialFinanceState = (openingBalance = 0): FinanceState => ({
  openingBalance,
  transactions: [],
});
