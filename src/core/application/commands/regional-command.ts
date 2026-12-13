import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { assignExamSiteToContest, createExamSite, createProvincialOrganization, removeExamSiteAssignment, updateExamSite, updateExamSiteOperations, updateExamSitePartnership, updateProvincialOrganization, type RegionalError } from '../../domain/resources/regional-engine';
import type { RegionalContestStage, ExamSiteRole, SiteOperationalCondition, SiteStaffingReadiness, SitePartnershipStatus } from '../../domain/resources/regional-types';

export type RegionalCommandError = { readonly code: 'invalid-command'; readonly message: string } | RegionalError;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executeRegionalCommand = (state: GameState, input: unknown): Result<GameState, RegionalCommandError> => {
  if (!isRecord(input) || typeof input.type !== 'string') return err({ code: 'invalid-command', message: 'Regional command must be an object with a type.' });
  if (input.type === 'regional.create-province' && hasKeys(input, ['type', 'id', 'name', 'commissionerName', 'occurredAt']) &&
      typeof input.id === 'string' && typeof input.name === 'string' && typeof input.commissionerName === 'string' && typeof input.occurredAt === 'string') {
    return createProvincialOrganization(state, { id: input.id, name: input.name, commissionerName: input.commissionerName }, input.occurredAt);
  }
  if (input.type === 'regional.update-province' && hasKeys(input, ['type', 'provinceId', 'name', 'commissionerName', 'status', 'occurredAt']) &&
      typeof input.provinceId === 'string' && typeof input.name === 'string' && typeof input.commissionerName === 'string' &&
      (input.status === 'active' || input.status === 'inactive') && typeof input.occurredAt === 'string') {
    return updateProvincialOrganization(state, { provinceId: input.provinceId, name: input.name, commissionerName: input.commissionerName, status: input.status }, input.occurredAt);
  }
  if (input.type === 'regional.create-site' && hasKeys(input, ['type', 'id', 'provinceId', 'cityId', 'cityName', 'hostSchoolName', 'supportedStages', 'operationalCapacity', 'networkReliability', 'equipmentReliability', 'occurredAt']) &&
      typeof input.id === 'string' && typeof input.provinceId === 'string' && typeof input.cityId === 'string' && typeof input.cityName === 'string' &&
      typeof input.hostSchoolName === 'string' && Array.isArray(input.supportedStages) && typeof input.operationalCapacity === 'number' &&
      typeof input.networkReliability === 'number' && typeof input.equipmentReliability === 'number' && typeof input.occurredAt === 'string') {
    return createExamSite(state, { id: input.id, provinceId: input.provinceId, cityId: input.cityId, cityName: input.cityName, hostSchoolName: input.hostSchoolName, supportedStages: input.supportedStages as RegionalContestStage[], operationalCapacity: input.operationalCapacity, networkReliability: input.networkReliability, equipmentReliability: input.equipmentReliability }, input.occurredAt);
  }
  if (input.type === 'regional.update-site' && hasKeys(input, ['type', 'siteId', 'hostSchoolName', 'operationalCapacity', 'networkReliability', 'equipmentReliability', 'status', 'occurredAt']) &&
      typeof input.siteId === 'string' && typeof input.hostSchoolName === 'string' && typeof input.operationalCapacity === 'number' &&
      typeof input.networkReliability === 'number' && typeof input.equipmentReliability === 'number' &&
      (input.status === 'active' || input.status === 'suspended') && typeof input.occurredAt === 'string') {
    return updateExamSite(state, { siteId: input.siteId, hostSchoolName: input.hostSchoolName, operationalCapacity: input.operationalCapacity, networkReliability: input.networkReliability, equipmentReliability: input.equipmentReliability, status: input.status }, input.occurredAt);
  }

  if (input.type === 'regional.update-site-operations' && hasKeys(input, ['type', 'siteId', 'condition', 'availableCapacity', 'staffingReadiness', 'note', 'occurredAt']) &&
      typeof input.siteId === 'string' && typeof input.availableCapacity === 'number' && typeof input.note === 'string' &&
      ['unassessed', 'ready', 'restricted', 'suspended'].includes(String(input.condition)) &&
      ['unknown', 'adequate', 'shortfall'].includes(String(input.staffingReadiness)) && typeof input.occurredAt === 'string') {
    return updateExamSiteOperations(state, { siteId: input.siteId, condition: input.condition as SiteOperationalCondition,
      availableCapacity: input.availableCapacity, staffingReadiness: input.staffingReadiness as SiteStaffingReadiness,
      note: input.note }, input.occurredAt);
  }
  if (input.type === 'regional.update-site-partnership' && hasKeys(input, ['type', 'siteId', 'status', 'note', 'occurredAt']) &&
      typeof input.siteId === 'string' && typeof input.note === 'string' &&
      (input.status === 'active' || input.status === 'paused') && typeof input.occurredAt === 'string') {
    return updateExamSitePartnership(state, { siteId: input.siteId, status: input.status as SitePartnershipStatus,
      note: input.note }, input.occurredAt);
  }
  if (input.type === 'regional.assign-site' &&
      (hasKeys(input, ['type', 'assignmentId', 'contestInstanceId', 'examSiteId', 'expectedParticipants', 'allocatedCapacity', 'role', 'occurredAt']) ||
       hasKeys(input, ['type', 'assignmentId', 'contestInstanceId', 'examSiteId', 'expectedParticipants', 'allocatedCapacity', 'requiredStaffingUnits', 'role', 'occurredAt']) ||
       hasKeys(input, ['type', 'assignmentId', 'contestInstanceId', 'examSiteId', 'expectedParticipants', 'allocatedCapacity', 'requiredStaffingUnits', 'requiredEquipmentUnits', 'requiredVenueUnits', 'role', 'occurredAt'])) &&
      typeof input.assignmentId === 'string' && typeof input.contestInstanceId === 'string' && typeof input.examSiteId === 'string' &&
      typeof input.expectedParticipants === 'number' && typeof input.allocatedCapacity === 'number' &&
      (input.requiredStaffingUnits === undefined || typeof input.requiredStaffingUnits === 'number') &&
      (input.requiredEquipmentUnits === undefined || typeof input.requiredEquipmentUnits === 'number') &&
      (input.requiredVenueUnits === undefined || typeof input.requiredVenueUnits === 'number') &&
      (input.role === 'primary' || input.role === 'additional') && typeof input.occurredAt === 'string') {
    return assignExamSiteToContest(state, { assignmentId: input.assignmentId, contestInstanceId: input.contestInstanceId, examSiteId: input.examSiteId, expectedParticipants: input.expectedParticipants, allocatedCapacity: input.allocatedCapacity, requiredStaffingUnits: input.requiredStaffingUnits as number | undefined, requiredEquipmentUnits: input.requiredEquipmentUnits as number | undefined,
      requiredVenueUnits: input.requiredVenueUnits as number | undefined, role: input.role as ExamSiteRole }, input.occurredAt);
  }
  if (input.type === 'regional.remove-site-assignment' && hasKeys(input, ['type', 'contestInstanceId', 'examSiteId', 'occurredAt']) &&
      typeof input.contestInstanceId === 'string' && typeof input.examSiteId === 'string' && typeof input.occurredAt === 'string') {
    return removeExamSiteAssignment(state, input.contestInstanceId, input.examSiteId, input.occurredAt);
  }
  return err({ code: 'invalid-command', message: 'Regional command type or payload is invalid.' });
};
