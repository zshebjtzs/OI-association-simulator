import type { FinanceState, PartnershipCashTransaction } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const isPartnershipCashTransaction = (value: unknown): value is PartnershipCashTransaction =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'partnershipId', 'direction', 'amount', 'occurredAt']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.partnershipId === 'string' && value.partnershipId.trim().length > 0 &&
  (value.direction === 'inflow' || value.direction === 'outflow') &&
  typeof value.amount === 'number' && Number.isSafeInteger(value.amount) && value.amount > 0 &&
  isIsoTimestamp(value.occurredAt);

export const isValidFinanceState = (value: unknown): value is FinanceState => {
  if (!isRecord(value) ||
      !hasExactKeys(value, ['openingBalance', 'transactions']) ||
      typeof value.openingBalance !== 'number' ||
      !Number.isSafeInteger(value.openingBalance) ||
      value.openingBalance < 0 ||
      !isDenseArray(value.transactions) ||
      !value.transactions.every(isPartnershipCashTransaction) ||
      new Set(value.transactions.map((item) => (item as PartnershipCashTransaction).id)).size !== value.transactions.length) {
    return false;
  }

  let balance = value.openingBalance;
  let previousTimestamp = Number.NEGATIVE_INFINITY;
  for (const transaction of value.transactions as readonly PartnershipCashTransaction[]) {
    const timestamp = Date.parse(transaction.occurredAt);
    if (timestamp < previousTimestamp) return false;
    previousTimestamp = timestamp;
    if (transaction.direction === 'inflow') {
      balance += transaction.amount;
      if (!Number.isSafeInteger(balance)) return false;
    } else {
      if (transaction.amount > balance) return false;
      balance -= transaction.amount;
    }
  }
  return true;
};
