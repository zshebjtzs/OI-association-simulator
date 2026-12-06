import type { OrganizationState, PersonnelMember } from './types';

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

export const isValidPersonnelMember = (value: unknown): value is PersonnelMember =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'name', 'problemSettingSkill', 'stability']) &&
  typeof value.id === 'string' &&
  value.id.trim().length > 0 &&
  typeof value.name === 'string' &&
  value.name.trim().length > 0 &&
  typeof value.problemSettingSkill === 'number' &&
  Number.isFinite(value.problemSettingSkill) &&
  value.problemSettingSkill >= 0 &&
  value.problemSettingSkill <= 100 &&
  typeof value.stability === 'number' &&
  Number.isFinite(value.stability) &&
  value.stability >= 0 &&
  value.stability <= 100;

export const isValidOrganizationState = (value: unknown): value is OrganizationState =>
  isRecord(value) &&
  hasExactKeys(value, ['personnel']) &&
  isDenseArray(value.personnel) &&
  value.personnel.every(isValidPersonnelMember) &&
  new Set(value.personnel.map((person) => person.id)).size === value.personnel.length;
