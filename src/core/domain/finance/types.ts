export type CashFlowDirection = 'inflow' | 'outflow';

export interface PartnershipCashTransaction {
  readonly id: string;
  readonly partnershipId: string;
  readonly direction: CashFlowDirection;
  readonly amount: number;
  readonly occurredAt: string;
}

export interface FinanceState {
  readonly openingBalance: number;
  readonly transactions: readonly PartnershipCashTransaction[];
}

export const createInitialFinanceState = (openingBalance = 0): FinanceState => ({
  openingBalance,
  transactions: [],
});
