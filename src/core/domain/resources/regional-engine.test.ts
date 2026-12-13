import { describe, expect, it } from 'vitest';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import type { ContestInstance } from '../contest/types';
import { noipContestDefinition } from '../../../data/competitions/noip';
import { executeRegionalCommand } from '../../application/commands/regional-command';
import { getContestSitePlan } from './regional-engine';
import { isValidRegionalNetworkState } from './regional-validation';

const createdAt = '2026-12-12T11:00:00.000Z';
const createState = (): GameState => {
  const result = createNewGame({
    id: 'regional-test',
    createdAt,
    initialTime: { year: 2027, month: 7 },
    associationName: '省级考点网络测试协会',
    rngSeed: 20261212,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const contest = (id: string, definitionId = 'noip'): ContestInstance => {
  const calendarEntryId = definitionId === 'noip' ? 'noip' :
    definitionId.startsWith('provincial-selection-') ? 'provincial-selection' :
      definitionId.endsWith('preliminary') ? 'csp-js-preliminary' : 'csp-js-semifinal';
  return {
    id,
    definitionId,
    definitionSnapshot: {
      ...noipContestDefinition,
      id: definitionId,
      name: definitionId,
      calendarEntryId,
      demandRules: { expectedParticipants: 80, maxDeviation: 20 },
    },
    seasonId: '2027-2028',
    seasonStartYear: 2027,
    calendarEntryId,
    scheduledAt: { year: calendarEntryId === 'provincial-selection' ? 2028 : 2027, month: calendarEntryId === 'noip' ? 11 : calendarEntryId === 'provincial-selection' ? 3 : calendarEntryId === 'csp-js-preliminary' ? 9 : 10 },
    problemSettingProjectId: 'project',
    staffingAssignments: [],
    status: 'planned',
    resultReportId: null,
  };
};

const createProvince = (state: GameState): GameState => {
  const result = executeRegionalCommand(state, {
    type: 'regional.create-province', id: 'province-a', name: '示例省',
    commissionerName: '省特派员 A', occurredAt: createdAt,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const createSite = (state: GameState, id = 'site-a', capacity = 100): GameState => {
  const result = executeRegionalCommand(state, {
    type: 'regional.create-site', id, provinceId: 'province-a', cityId: 'city-a',
    cityName: '示例市', hostSchoolName: '示例承办学校',
    supportedStages: ['noip', 'csp-preliminary', 'csp-semifinal', 'provincial-selection'],
    operationalCapacity: capacity, networkReliability: 95, equipmentReliability: 92,
    occurredAt: '2026-12-12T11:01:00.000Z',
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const withContests = (...instances: ContestInstance[]): GameState => ({
  ...createSite(createProvince(createState())),
  contests: { instances, reports: [] },

});

const assign = (state: GameState, contestInstanceId: string, examSiteId = 'site-a', capacity = 100, role: 'primary' | 'additional' = 'primary', expectedParticipants = Math.min(80, capacity), requiredStaffingUnits = 0) =>
  executeRegionalCommand(state, {
    type: 'regional.assign-site', assignmentId: `assignment-${contestInstanceId}-${examSiteId}`,
    contestInstanceId, examSiteId, expectedParticipants, allocatedCapacity: capacity, requiredStaffingUnits, role,
    occurredAt: '2026-12-12T11:02:00.000Z',
  });

describe('provincial organization and exam site network', () => {
  it('creates a province commissioner and a durable city exam site as separate records', () => {
    const state = createSite(createProvince(createState()));
    expect(state.resources.regional.provinces).toHaveLength(1);
    expect(state.resources.regional.provinces[0]).toMatchObject({ name: '示例省', commissionerName: '省特派员 A', status: 'active' });
    expect(state.resources.regional.examSites[0]).toMatchObject({
      provinceId: 'province-a', cityId: 'city-a', hostSchoolName: '示例承办学校',
      operationalCapacity: 100, networkReliability: 95, equipmentReliability: 92,
    });
    expect(isValidRegionalNetworkState(state.resources.regional, state.contests)).toBe(true);
  });

  it('assigns a primary site and reports planned capacity coverage', () => {
    const state = withContests(contest('noip-2027'));
    const assigned = assign(state, 'noip-2027');
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(getContestSitePlan(assigned.value, 'noip-2027')).toMatchObject({
      allocatedCapacity: 100, requiredCapacity: 100, sufficient: true,
    });
    expect(assigned.value.resources.regional.contestAssignments[0]).toMatchObject({
      provinceName: '示例省', commissionerName: '省特派员 A',
      cityName: '示例市', hostSchoolName: '示例承办学校', role: 'primary',
    });
    expect(isValidRegionalNetworkState(assigned.value.resources.regional, assigned.value.contests)).toBe(true);
  });

  it('requires the regional participant forecast to reconcile with the contest total', () => {
    const state = withContests(contest('noip-2027'));
    const partial = assign(state, 'noip-2027', 'site-a', 100, 'primary', 60);
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(getContestSitePlan(partial.value, 'noip-2027')).toMatchObject({
      sufficient: false,
      expectedParticipants: 60,
      requiredParticipants: 80,
    });
    const reconciled = assign(partial.value, 'noip-2027', 'site-a', 100, 'primary', 80);
    expect(reconciled.ok).toBe(true);
    if (!reconciled.ok) return;
    expect(getContestSitePlan(reconciled.value, 'noip-2027')).toMatchObject({
      sufficient: true,
      expectedParticipants: 80,
      requiredParticipants: 80,
    });
  });

  it('rejects unsupported stages, inactive provinces, and capacity over-allocation', () => {
    const state = withContests(contest('noip-2027'));
    const suspended = executeRegionalCommand(state, {
      type: 'regional.update-site', siteId: 'site-a', hostSchoolName: '示例承办学校',
      operationalCapacity: 100, networkReliability: 95, equipmentReliability: 92,
      status: 'suspended', occurredAt: '2026-12-12T11:02:00.000Z',
    });
    expect(suspended.ok).toBe(true);
    if (!suspended.ok) return;
    expect(assign(suspended.value, 'noip-2027')).toMatchObject({ ok: false, error: { code: 'site-inactive' } });
    expect(assign(state, 'noip-2027', 'site-a', 101)).toMatchObject({ ok: false, error: { code: 'capacity-exceeded' } });
  });

  it('prevents additional sites before a province primary site and protects planned assignments', () => {
    const state = withContests(contest('noip-2027'));
    expect(assign(state, 'noip-2027', 'site-a', 50, 'additional')).toMatchObject({
      ok: false, error: { code: 'assignment-conflict' },
    });
    const assigned = assign(state, 'noip-2027', 'site-a', 100);
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    const update = executeRegionalCommand(assigned.value, {
      type: 'regional.update-site', siteId: 'site-a', hostSchoolName: '新承办学校',
      operationalCapacity: 120, networkReliability: 90, equipmentReliability: 90,
      status: 'active', occurredAt: '2026-12-12T11:03:00.000Z',
    });
    expect(update).toMatchObject({ ok: false, error: { code: 'site-has-planned-assignments' } });
  });

  it('prevents two same-month contests from overbooking the same physical site', () => {
    const state = withContests(contest('noip-2027'), contest('another-noip'));
    const first = assign(state, 'noip-2027', 'site-a', 70);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(assign(first.value, 'another-noip', 'site-a', 40)).toMatchObject({
      ok: false, error: { code: 'capacity-exceeded' },
    });
  });

  it('allows the same physical site to be shared by independent CSP-J and CSP-S instances', () => {
    const state = withContests(contest('csp-j-preliminary', 'csp-j-preliminary'), contest('csp-s-preliminary', 'csp-s-preliminary'));
    const first = assign(state, 'csp-j-preliminary', 'site-a', 60);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = assign(first.value, 'csp-s-preliminary', 'site-a', 40);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.resources.regional.contestAssignments).toHaveLength(2);
    expect(isValidRegionalNetworkState(second.value.resources.regional, second.value.contests)).toBe(true);
  });

  it('restricts a provincial-selection instance to exam sites in its own province', () => {
    let state = withContests(contest('provincial-selection-province-a', 'provincial-selection-province-a'));
    const provinceB = executeRegionalCommand(state, {
      type: 'regional.create-province', id: 'province-b', name: '另一个省',
      commissionerName: '省特派员 B', occurredAt: '2026-12-12T11:01:00.000Z',
    });
    expect(provinceB.ok).toBe(true);
    if (!provinceB.ok) return;
    state = provinceB.value;
    const siteB = executeRegionalCommand(state, {
      type: 'regional.create-site', id: 'site-b', provinceId: 'province-b',
      cityId: 'city-b', cityName: '另一座城市', hostSchoolName: '另一所学校',
      supportedStages: ['provincial-selection'], operationalCapacity: 100,
      networkReliability: 90, equipmentReliability: 90,
      occurredAt: '2026-12-12T11:02:00.000Z',
    });
    expect(siteB.ok).toBe(true);
    if (!siteB.ok) return;
    expect(assign(siteB.value, 'provincial-selection-province-a', 'site-b')).toMatchObject({
      ok: false, error: { code: 'unsupported-stage' },
    });
    const valid = assign(siteB.value, 'provincial-selection-province-a', 'site-a');
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(getContestSitePlan(valid.value, 'provincial-selection-province-a')).toMatchObject({
      stage: 'provincial-selection', sufficient: true,
    });
    expect(isValidRegionalNetworkState(valid.value.resources.regional, valid.value.contests)).toBe(true);
  });


  it('uses current operational capacity and staffing readiness when assigning a site', () => {
    const state = withContests(contest('noip-2027'));
    const updated = executeRegionalCommand(state, {
      type: 'regional.update-site-operations', siteId: 'site-a', condition: 'restricted',
      availableCapacity: 75, staffingReadiness: 'adequate', note: '设备检修后暂时减少机位。',
      occurredAt: '2026-12-12T11:01:30.000Z',
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(assign(updated.value, 'noip-2027', 'site-a', 80)).toMatchObject({
      ok: false, error: { code: 'capacity-exceeded' },
    });
    const assigned = assign(updated.value, 'noip-2027', 'site-a', 70);
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(assigned.value.resources.regional.contestAssignments[0]).toMatchObject({
      siteAvailableCapacitySnapshot: 75,
      siteOperationalConditionSnapshot: 'restricted',
      staffingReadinessSnapshot: 'adequate',
      partnershipStatusSnapshot: 'unconfirmed',
    });
    expect(isValidRegionalNetworkState(assigned.value.resources.regional, assigned.value.contests)).toBe(true);
  });

  it('records formal site cooperation and blocks assignments while cooperation is paused', () => {
    const state = withContests(contest('noip-2027'));
    const started = executeRegionalCommand(state, {
      type: 'regional.update-site-partnership', siteId: 'site-a', status: 'active',
      note: '建立省级赛事承办合作。', occurredAt: '2026-12-12T11:01:30.000Z',
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const paused = executeRegionalCommand(started.value, {
      type: 'regional.update-site-partnership', siteId: 'site-a', status: 'paused',
      note: '合作暂时中止。', occurredAt: '2026-12-12T11:01:40.000Z',
    });
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;
    expect(paused.value.resources.regional.operationHistory).toHaveLength(2);
    expect(assign(paused.value, 'noip-2027')).toMatchObject({
      ok: false, error: { code: 'site-inactive' },
    });
  });

  it('does not allow changing operation or cooperation snapshots while a contest is planned', () => {
    const state = withContests(contest('noip-2027'));
    const assigned = assign(state, 'noip-2027');
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    expect(executeRegionalCommand(assigned.value, {
      type: 'regional.update-site-operations', siteId: 'site-a', condition: 'ready',
      availableCapacity: 90, staffingReadiness: 'adequate', note: '调整状态。',
      occurredAt: '2026-12-12T11:03:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'site-has-planned-assignments' } });
    expect(executeRegionalCommand(assigned.value, {
      type: 'regional.update-site-partnership', siteId: 'site-a', status: 'active',
      note: '建立合作。', occurredAt: '2026-12-12T11:03:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'site-has-planned-assignments' } });
  });


});
