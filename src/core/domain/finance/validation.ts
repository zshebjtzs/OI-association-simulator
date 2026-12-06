import type { ContestSettlementTransaction, FinanceState, PartnershipCashTransaction, ResourceMaintenanceTransaction } from './types';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};
const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) && Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);
const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const isPartnershipCashTransaction = (value: unknown): value is PartnershipCashTransaction =>
  isRecord(value) && hasExactKeys(value, ['id', 'partnershipId', 'direction', 'amount', 'occurredAt']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.partnershipId === 'string' && value.partnershipId.trim().length > 0 &&
  (value.direction === 'inflow' || value.direction === 'outflow') &&
  typeof value.amount === 'number' && Number.isSafeInteger(value.amount) && value.amount > 0 &&
  isIsoTimestamp(value.occurredAt);
const isContestSettlementTransaction = (value: unknown): value is ContestSettlementTransaction =>
  isRecord(value) && hasExactKeys(value, ['kind', 'id', 'contestInstanceId', 'reportId', 'revenue', 'directCosts', 'occurredAt']) &&
  value.kind === 'contest-settlement' &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  typeof value.revenue === 'number' && Number.isSafeInteger(value.revenue) && value.revenue >= 0 &&
  typeof value.directCosts === 'number' && Number.isSafeInteger(value.directCosts) && value.directCosts >= 0 &&
  (value.revenue > 0 || value.directCosts > 0) && isIsoTimestamp(value.occurredAt);
const isResourceMaintenanceTransaction = (value: unknown): value is ResourceMaintenanceTransaction =>
  isRecord(value) && hasExactKeys(value, ['kind', 'id', 'assessmentId', 'year', 'month', 'amount', 'occurredAt']) &&
  value.kind === 'resource-maintenance' &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.assessmentId === 'string' && value.assessmentId.trim().length > 0 &&
  typeof value.year === 'number' && Number.isSafeInteger(value.year) && value.year >= 1 &&
  typeof value.month === 'number' && Number.isInteger(value.month) && value.month >= 1 && value.month <= 12 &&
  typeof value.amount === 'number' && Number.isSafeInteger(value.amount) && value.amount > 0 &&
  value.id === `resource-maintenance:${value.year}-${String(value.month).padStart(2, '0')}` &&
  value.assessmentId === value.id && isIsoTimestamp(value.occurredAt);
const isFinanceTransaction = (value: unknown): value is FinanceState['transactions'][number] =>
  isPartnershipCashTransaction(value) || isContestSettlementTransaction(value) || isResourceMaintenanceTransaction(value);
export const isValidFinanceState = (value: unknown): value is FinanceState => {
  if (!isRecord(value) || !hasExactKeys(value, ['openingBalance', 'transactions']) ||
      typeof value.openingBalance !== 'number' || !Number.isSafeInteger(value.openingBalance) || value.openingBalance < 0 ||
      !isDenseArray(value.transactions) || !value.transactions.every(isFinanceTransaction) ||
      new Set(value.transactions.map((item) => (item as PartnershipCashTransaction).id)).size !== value.transactions.length) return false;
  let balance = value.openingBalance;
  let previousTimestamp = Number.NEGATIVE_INFINITY;
  for (const transaction of value.transactions as FinanceState['transactions']) {
    const timestamp = Date.parse(transaction.occurredAt);
    if (timestamp < previousTimestamp) return false;
    previousTimestamp = timestamp;
    if ('kind' in transaction && transaction.kind === 'contest-settlement') {
      const availableAfterRevenue = balance + transaction.revenue;
      if (!Number.isSafeInteger(availableAfterRevenue) || transaction.directCosts > availableAfterRevenue) return false;
      balance = availableAfterRevenue - transaction.directCosts;
    } else if ('kind' in transaction && transaction.kind === 'resource-maintenance') {
      if (transaction.amount > balance) return false;
      balance -= transaction.amount;
    } else if (transaction.direction === 'inflow') {
      balance += transaction.amount;
      if (!Number.isSafeInteger(balance)) return false;
    } else {
      if (transaction.amount > balance) return false;
      balance -= transaction.amount;
    }
  }
  return true;
};
