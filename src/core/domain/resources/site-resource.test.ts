import { describe, expect, it } from 'vitest';
import { executeResourceCommand } from '../../application/commands/resource-command';
import { executeRegionalCommand } from '../../application/commands/regional-command';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import type { ContestInstance } from '../contest/types';
import { noipContestDefinition } from '../../../data/competitions/noip';
import { assessMonthlyResourceMaintenance } from './engine';
import { getResourcePoolSiteOperationalCapacity } from './capacity';
import { getContestSitePlan } from './regional-engine';
import { isValidResourceState } from './validation';
import { calculateCashBalance } from '../finance/ledger';

const timestamp = '2026-12-06T01:00:00.000Z';
const contest = (id: string): ContestInstance => ({
  id,
  definitionId: 'noip',
  definitionSnapshot: { ...noipContestDefinition, demandRules: { expectedParticipants: 80, maxDeviation: 10 } },
  seasonId: '2027-2028',
  seasonStartYear: 2027,
  calendarEntryId: 'noip',
  scheduledAt: { year: 2027, month: 11 },
  problemSettingProjectId: 'noip-project',
  staffingAssignments: [],
  status: 'planned',
  resultReportId: null,
});

const createState = (initialFunds = 100): GameState => {
  const result = createNewGame({
    id: 'site-resource-test', createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 }, associationName: '考点资源测试协会',
    rngSeed: 20261206, initialFunds,
  });
  if (!result.ok) throw new Error(result.error.message);
  return { ...result.value, contests: { instances: [contest('noip-a'), contest('noip-b')], reports: [] } };
};

const createSiteNetwork = (initialFunds = 100): GameState => {
  let state = createState(initialFunds);
  const province = executeRegionalCommand(state, {
    type: 'regional.create-province', id: 'province-a', name: '测试省',
    commissionerName: '省特派员', occurredAt: timestamp,
  });
  if (!province.ok) throw new Error(province.error.message);
  state = province.value;
  for (const [id, city] of [['site-a', '甲市'], ['site-b', '乙市']] as const) {
    const site = executeRegionalCommand(state, {
      type: 'regional.create-site', id, provinceId: 'province-a',
      cityId: city, cityName: city, hostSchoolName: `${city}承办学校`,
      supportedStages: ['noip'], operationalCapacity: 100,
      networkReliability: 95, equipmentReliability: 95, occurredAt: '2026-12-06T01:01:00.000Z',
    });
    if (!site.ok) throw new Error(site.error.message);
    state = site.value;
  }
  for (const contestId of ['noip-a', 'noip-b']) {
    for (const [siteId, role, participants] of [
      ['site-a', 'primary', 40], ['site-b', 'additional', 40],
    ] as const) {
      const assigned = executeRegionalCommand(state, {
        type: 'regional.assign-site', assignmentId: `assignment-${contestId}-${siteId}`,
        contestInstanceId: contestId, examSiteId: siteId,
        expectedParticipants: participants, allocatedCapacity: 50,
        requiredStaffingUnits: 0, requiredEquipmentUnits: 1, requiredVenueUnits: 0,
        role, occurredAt: '2026-12-06T01:02:00.000Z',
      });
      if (!assigned.ok) throw new Error(assigned.error.message);
      state = assigned.value;
    }
  }
  return state;
};

const createPool = (state: GameState, kind: 'equipment' | 'venue', capacity: number, costPerUnit = 0): GameState => {
  const created = executeResourceCommand(state, {
    type: 'resource.create-pool', id: `${kind}-pool`, kind,
    name: kind === 'equipment' ? '评测设备池' : '竞赛场地池',
    capacityUnits: capacity, monthlyMaintenanceCostPerUnit: costPerUnit, occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!created.ok) throw new Error(created.error.message);
  return created.value;
};

const allocate = (state: GameState, siteId: string, units: number) => executeResourceCommand(state, {
  type: 'resource.set-site-allocation', resourcePoolId: 'equipment-pool',
  examSiteId: siteId, units, occurredAt: '2026-12-06T01:04:00.000Z',
});

describe('site equipment and venue resources', () => {
  it('partitions a shared pool across sites and keeps global reservations in the unallocated remainder', () => {
    let state = createPool(createSiteNetwork(), 'equipment', 10);
    const siteA = allocate(state, 'site-a', 6);
    expect(siteA.ok).toBe(true);
    if (!siteA.ok) return;
    state = siteA.value;
    const siteB = allocate(state, 'site-b', 4);
    expect(siteB.ok).toBe(true);
    if (!siteB.ok) return;
    state = siteB.value;
    expect(state.resources.siteAllocationHistory).toHaveLength(2);

    expect(allocate(state, 'site-b', 5)).toMatchObject({ ok: false, error: { code: 'insufficient-capacity' } });
    expect(getContestSitePlan(state, 'noip-a')?.resourceCoverage).toEqual(expect.arrayContaining([
      expect.objectContaining({ examSiteId: 'site-a', kind: 'equipment', requiredUnits: 1, reservedUnits: 0, shortfall: 1 }),
    ]));
    expect(getContestSitePlan(state, 'noip-a')?.sufficient).toBe(false);

    const siteAReservation = executeResourceCommand(state, {
      type: 'resource.reserve-for-contest', reservationId: 'site-a-equipment',
      resourcePoolId: 'equipment-pool', contestInstanceId: 'noip-a',
      examSiteId: 'site-a', units: 5, occurredAt: '2026-12-06T01:05:00.000Z',
    });
    expect(siteAReservation.ok).toBe(true);
    if (!siteAReservation.ok) return;
    const siteBReservation = executeResourceCommand(siteAReservation.value, {
      type: 'resource.reserve-for-contest', reservationId: 'site-b-equipment',
      resourcePoolId: 'equipment-pool', contestInstanceId: 'noip-a',
      examSiteId: 'site-b', units: 4, occurredAt: '2026-12-06T01:06:00.000Z',
    });
    expect(siteBReservation.ok).toBe(true);
    if (!siteBReservation.ok) return;
    expect(executeResourceCommand(siteBReservation.value, {
      type: 'resource.reserve-for-contest', reservationId: 'site-a-overflow',
      resourcePoolId: 'equipment-pool', contestInstanceId: 'noip-b',
      examSiteId: 'site-a', units: 2, occurredAt: '2026-12-06T01:07:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'insufficient-capacity' } });
    expect(executeResourceCommand(siteBReservation.value, {
      type: 'resource.reserve-for-contest', reservationId: 'global-no-capacity',
      resourcePoolId: 'equipment-pool', contestInstanceId: 'noip-b',
      units: 1, occurredAt: '2026-12-06T01:08:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'insufficient-capacity' } });

    expect(executeRegionalCommand(siteBReservation.value, {
      type: 'regional.remove-site-assignment', contestInstanceId: 'noip-a', examSiteId: 'site-a', occurredAt: '2026-12-06T01:09:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'site-has-resource-reservations' } });
    const plan = getContestSitePlan(siteBReservation.value, 'noip-a');
    expect(plan?.resourceCoverage).toEqual(expect.arrayContaining([
      expect.objectContaining({ examSiteId: 'site-a', kind: 'equipment', requiredUnits: 1, reservedUnits: 5, shortfall: 0 }),
      expect.objectContaining({ examSiteId: 'site-b', kind: 'equipment', requiredUnits: 1, reservedUnits: 4, shortfall: 0 }),
    ]));
    expect(plan?.sufficient).toBe(true);
    expect(isValidResourceState(siteBReservation.value.resources, siteBReservation.value.contests, siteBReservation.value.organization, siteBReservation.value.time)).toBe(true);
  });

  it('attributes site maintenance cost inside the existing pool bill without a second finance transaction', () => {
    let state = createPool(createSiteNetwork(5), 'equipment', 5, 2);
    const allocation = allocate(state, 'site-a', 3);
    expect(allocation.ok).toBe(true);
    if (!allocation.ok) return;
    state = allocation.value;

    const assessed = assessMonthlyResourceMaintenance(state, state.time, '2026-12-06T01:05:00.000Z');
    expect(assessed.ok).toBe(true);
    if (!assessed.ok) return;
    expect(assessed.value.resources.maintenanceAssessments[0]).toMatchObject({
      totalDue: 10, paidAmount: 5, shortfall: 5, status: 'partial', capacityFactor: 0.75,
      siteBreakdown: [{ resourcePoolId: 'equipment-pool', examSiteId: 'site-a', capacityUnits: 3, costPerUnit: 2, amount: 6 }],
    });
    expect(assessed.value.finance.transactions).toHaveLength(1);
    expect(assessed.value.finance.transactions[0]).toMatchObject({ kind: 'resource-maintenance', amount: 5 });
    expect(calculateCashBalance(assessed.value.finance)).toBe(0);
    expect(getResourcePoolSiteOperationalCapacity(assessed.value.resources, 'equipment-pool', 'site-a', state.time)).toBe(2);
    expect(isValidResourceState(assessed.value.resources, assessed.value.contests, assessed.value.organization, assessed.value.time)).toBe(true);
  });
});
