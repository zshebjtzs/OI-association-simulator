import { describe, expect, it } from 'vitest';
import { executeContestCommand } from '../../application/commands/contest-command';
import { executePersonnelCommand } from '../../application/commands/personnel-command';
import { executeRegionalCommand } from '../../application/commands/regional-command';
import { getContestSitePlan } from '../resources/regional-engine';
import { isValidRegionalNetworkState } from '../resources/regional-validation';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import type { ContestInstance } from './types';
import { noipContestDefinition } from '../../../data/competitions/noip';

const createState = (): GameState => {
  const result = createNewGame({
    id: 'contest-staffing-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '赛事排班测试协会',
    rngSeed: 20261206,
    initialPersonnel: [
      { id: 'member-a', name: '成员 A', problemSettingSkill: 90, stability: 80 },
      { id: 'member-b', name: '成员 B', problemSettingSkill: 70, stability: 75 },
    ],
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const addContest = (state: GameState, id: string, month = 11, status: 'planned' | 'completed' = 'planned'): GameState => {
  const instance = {
    id,
    definitionId: 'noip',
    definitionSnapshot: { ...noipContestDefinition, demandRules: { expectedParticipants: 80, maxDeviation: 20 } },
    seasonId: '2027-2028',
    seasonStartYear: 2027,
    calendarEntryId: 'noip',
    scheduledAt: { year: 2027, month },
    problemSettingProjectId: 'project',
    staffingAssignments: [],
    status,
    resultReportId: status === 'planned' ? null : `report:${id}`,
  } as ContestInstance;
  return { ...state, contests: { ...state.contests, instances: [...state.contests.instances, instance] } };
};

const setRoles = (state: GameState, personnelId: string, roles: string[]) =>
  executePersonnelCommand(state, {
    type: 'personnel.set-contest-roles', personnelId, roles, occurredAt: '2026-12-06T01:00:00.000Z',
  });

const setCapacity = (state: GameState, personnelId: string, capacityUnits: number) =>
  executePersonnelCommand(state, {
    type: 'personnel.set-service-capacity', personnelId, capacityUnits, occurredAt: '2026-12-06T01:01:00.000Z',
  });

const assign = (state: GameState, contestInstanceId: string, personnelId: string, role: string, units: number, minute = 2, examSiteId: string | null = null) =>
  executeContestCommand(state, {
    type: 'contest.assign-personnel', contestInstanceId, personnelId, role, units, examSiteId,
    occurredAt: `2026-12-06T01:${String(minute).padStart(2, '0')}:00.000Z`,
  });

describe('contest personnel staffing', () => {
  it('starts with no inferred contest role qualifications', () => {
    expect(createState().organization.personnelContestRoleProfiles).toEqual([
      { personnelId: 'member-a', roles: [] },
      { personnelId: 'member-b', roles: [] },
    ]);
  });

  it('requires explicit role qualification and supports multiple roles per member', () => {
    let state = addContest(createState(), 'contest-a');
    expect(assign(state, 'contest-a', 'member-a', 'judge', 1)).toMatchObject({
      ok: false, error: { code: 'role-not-qualified' },
    });
    const roles = setRoles(state, 'member-a', ['judge', 'technical-support']);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    state = roles.value;
    const capacity = setCapacity(state, 'member-a', 4);
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    const judge = assign(capacity.value, 'contest-a', 'member-a', 'judge', 2);
    expect(judge.ok).toBe(true);
    if (!judge.ok) return;
    const technical = assign(judge.value, 'contest-a', 'member-a', 'technical-support', 1);
    expect(technical.ok).toBe(true);
    if (!technical.ok) return;
    expect(technical.value.contests.instances[0]?.staffingAssignments).toHaveLength(2);
  });

  it('shares each member monthly capacity across planned contests and atomically replaces an assignment', () => {
    const state = addContest(addContest(createState(), 'contest-a'), 'contest-b');
    const roles = setRoles(state, 'member-a', ['judge']);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    const capacity = setCapacity(roles.value, 'member-a', 4);
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    const first = assign(capacity.value, 'contest-a', 'member-a', 'judge', 3);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(assign(first.value, 'contest-b', 'member-a', 'judge', 2)).toMatchObject({
      ok: false, error: { code: 'staffing-capacity-exceeded' },
    });
    const replaced = assign(first.value, 'contest-a', 'member-a', 'judge', 2);
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    const second = assign(replaced.value, 'contest-b', 'member-a', 'judge', 2);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.contests.instances.map((item) => item.staffingAssignments.reduce((sum, a) => sum + a.units, 0))).toEqual([2, 2]);
  });

  it('prevents role removal and capacity reduction while planned staffing depends on them', () => {
    const state = addContest(addContest(createState(), 'contest-a', 11), 'contest-b', 12);
    const roles = setRoles(state, 'member-a', ['judge']);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    const capacity = setCapacity(roles.value, 'member-a', 5);
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    const november = assign(capacity.value, 'contest-a', 'member-a', 'judge', 2);
    expect(november.ok).toBe(true);
    if (!november.ok) return;
    const december = assign(november.value, 'contest-b', 'member-a', 'judge', 2);
    expect(december.ok).toBe(true);
    if (!december.ok) return;
    expect(setRoles(december.value, 'member-a', [])).toMatchObject({ ok: false, error: { code: 'role-in-use' } });
    expect(setCapacity(december.value, 'member-a', 1)).toMatchObject({ ok: false, error: { code: 'resource-commitment-exceeded' } });
    expect(executePersonnelCommand(december.value, {
      type: 'personnel.set-monthly-availability',
      personnelId: 'member-a',
      effectiveAt: { year: 2027, month: 11 },
      capacityUnits: 1,
      occurredAt: '2026-12-06T01:03:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'resource-commitment-exceeded' } });
  });

  it('removes assignments and releases capacity', () => {
    const state = addContest(createState(), 'contest-a');
    const roles = setRoles(state, 'member-a', ['judge']);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    const capacity = setCapacity(roles.value, 'member-a', 2);
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    const assignment = assign(capacity.value, 'contest-a', 'member-a', 'judge', 2);
    expect(assignment.ok).toBe(true);
    if (!assignment.ok) return;
    const removed = executeContestCommand(assignment.value, {
      type: 'contest.remove-personnel-assignment',
      contestInstanceId: 'contest-a',
      personnelId: 'member-a',
      role: 'judge',
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.value.contests.instances[0]?.staffingAssignments).toEqual([]);
    expect(setCapacity(removed.value, 'member-a', 0).ok).toBe(true);
  });

  it('keeps completed assignments as history without consuming capacity or requiring current qualifications', () => {
    let state = addContest(createState(), 'contest-a', 11, 'completed');
    const instance = state.contests.instances[0]!;
    state = {
      ...state,
      contests: {
        ...state.contests,
        instances: [{ ...instance, staffingAssignments: [{
          personnelId: 'member-a', examSiteId: null, role: 'judge', units: 4, assignedAt: '2026-12-06T01:02:00.000Z',
        }] }],
      },
    };
    const roles = setRoles(state, 'member-a', []);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    expect(setCapacity(roles.value, 'member-a', 0).ok).toBe(true);
    expect(roles.value.contests.instances[0]?.staffingAssignments).toHaveLength(1);
  });

  it('rejects assignments to non-planned contests and during monthly resolution', () => {
    const state = addContest(createState(), 'contest-a', 11, 'completed');
    expect(assign(state, 'contest-a', 'member-a', 'judge', 1)).toMatchObject({
      ok: false, error: { code: 'contest-not-planned' },
    });
    const locked = { ...state, timeline: { ...state.timeline, phase: 'resolving' } } as GameState;
    expect(assign(locked, 'contest-a', 'member-a', 'judge', 1)).toMatchObject({
      ok: false, error: { code: 'time-not-free' },
    });
  });

  it('tracks site-level coverage separately from contest-wide staffing and keeps personnel capacity shared across sites', () => {
    let state = addContest(createState(), 'contest-sites');
    const roles = setRoles(state, 'member-a', ['judge']);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    const capacity = setCapacity(roles.value, 'member-a', 3);
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    const rolesB = setRoles(capacity.value, 'member-b', ['judge']);
    expect(rolesB.ok).toBe(true);
    if (!rolesB.ok) return;
    const capacityB = setCapacity(rolesB.value, 'member-b', 3);
    expect(capacityB.ok).toBe(true);
    if (!capacityB.ok) return;
    state = capacityB.value;
    const province = executeRegionalCommand(state, {
      type: 'regional.create-province', id: 'province-a', name: '示例省',
      commissionerName: '省特派员 A', occurredAt: '2026-12-06T01:02:00.000Z',
    });
    expect(province.ok).toBe(true);
    if (!province.ok) return;
    state = province.value;
    for (const siteId of ['site-a', 'site-b']) {
      const site = executeRegionalCommand(state, {
        type: 'regional.create-site', id: siteId, provinceId: 'province-a',
        cityId: siteId, cityName: siteId, hostSchoolName: siteId,
        supportedStages: ['noip'], operationalCapacity: 100,
        networkReliability: 90, equipmentReliability: 90,
        occurredAt: '2026-12-06T01:03:00.000Z',
      });
      expect(site.ok).toBe(true);
      if (!site.ok) return;
      state = site.value;
    }
    const primary = executeRegionalCommand(state, {
      type: 'regional.assign-site', assignmentId: 'assign-a', contestInstanceId: 'contest-sites',
      examSiteId: 'site-a', expectedParticipants: 40, allocatedCapacity: 50, requiredStaffingUnits: 2,
      role: 'primary', occurredAt: '2026-12-06T01:04:00.000Z',
    });
    expect(primary.ok).toBe(true);
    if (!primary.ok) return;
    const additional = executeRegionalCommand(primary.value, {
      type: 'regional.assign-site', assignmentId: 'assign-b', contestInstanceId: 'contest-sites',
      examSiteId: 'site-b', expectedParticipants: 40, allocatedCapacity: 50, requiredStaffingUnits: 2,
      role: 'additional', occurredAt: '2026-12-06T01:04:30.000Z',
    });
    expect(additional.ok).toBe(true);
    if (!additional.ok) return;
    const first = assign(additional.value, 'contest-sites', 'member-a', 'judge', 2, 5, 'site-a');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(getContestSitePlan(first.value, 'contest-sites')?.staffingCoverage).toMatchObject([
      { examSiteId: 'site-a', requiredUnits: 2, assignedUnits: 2, shortfall: 0 },
      { examSiteId: 'site-b', requiredUnits: 2, assignedUnits: 0, shortfall: 2 },
    ]);
    expect(getContestSitePlan(first.value, 'contest-sites')?.sufficient).toBe(false);
    expect(assign(first.value, 'contest-sites', 'member-a', 'judge', 2, 6, 'site-b')).toMatchObject({
      ok: false, error: { code: 'staffing-capacity-exceeded' },
    });
    expect(assign(first.value, 'contest-sites', 'member-b', 'judge', 1, 6, 'missing-site')).toMatchObject({
      ok: false, error: { code: 'site-assignment-not-found' },
    });
    const globalStaffing = assign(first.value, 'contest-sites', 'member-b', 'judge', 1, 6);
    expect(globalStaffing.ok).toBe(true);
    if (!globalStaffing.ok) return;
    expect(getContestSitePlan(globalStaffing.value, 'contest-sites')?.staffingCoverage[1]).toMatchObject({
      examSiteId: 'site-b', assignedUnits: 0, shortfall: 2,
    });
    const siteBStaffing = assign(globalStaffing.value, 'contest-sites', 'member-b', 'judge', 2, 7, 'site-b');
    expect(siteBStaffing.ok).toBe(true);
    if (!siteBStaffing.ok) return;
    expect(getContestSitePlan(siteBStaffing.value, 'contest-sites')?.sufficient).toBe(true);
    expect(isValidRegionalNetworkState(siteBStaffing.value.resources.regional, siteBStaffing.value.contests)).toBe(true);
  });

  it('requires site-specific staff to be removed before deleting a site assignment', () => {
    let state = addContest(createState(), 'contest-remove-site');
    const roles = setRoles(state, 'member-a', ['judge']);
    expect(roles.ok).toBe(true);
    if (!roles.ok) return;
    const capacity = setCapacity(roles.value, 'member-a', 2);
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    state = capacity.value;
    const province = executeRegionalCommand(state, {
      type: 'regional.create-province', id: 'province-a', name: '示例省',
      commissionerName: '省特派员 A', occurredAt: '2026-12-06T01:02:00.000Z',
    });
    expect(province.ok).toBe(true);
    if (!province.ok) return;
    state = province.value;
    const site = executeRegionalCommand(state, {
      type: 'regional.create-site', id: 'site-a', provinceId: 'province-a',
      cityId: 'city-a', cityName: '示例市', hostSchoolName: '示例学校',
      supportedStages: ['noip'], operationalCapacity: 100,
      networkReliability: 90, equipmentReliability: 90,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(site.ok).toBe(true);
    if (!site.ok) return;
    const assignedSite = executeRegionalCommand(site.value, {
      type: 'regional.assign-site', assignmentId: 'site-assignment', contestInstanceId: 'contest-remove-site',
      examSiteId: 'site-a', expectedParticipants: 80, allocatedCapacity: 100, requiredStaffingUnits: 1,
      role: 'primary', occurredAt: '2026-12-06T01:04:00.000Z',
    });
    expect(assignedSite.ok).toBe(true);
    if (!assignedSite.ok) return;
    const staffed = assign(assignedSite.value, 'contest-remove-site', 'member-a', 'judge', 1, 5, 'site-a');
    expect(staffed.ok).toBe(true);
    if (!staffed.ok) return;
    expect(executeRegionalCommand(staffed.value, {
      type: 'regional.remove-site-assignment', contestInstanceId: 'contest-remove-site',
      examSiteId: 'site-a', occurredAt: '2026-12-06T01:06:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'site-has-staffing-assignments' } });
    const removed = executeContestCommand(staffed.value, {
      type: 'contest.remove-personnel-assignment', contestInstanceId: 'contest-remove-site',
      personnelId: 'member-a', role: 'judge', examSiteId: 'site-a',
      occurredAt: '2026-12-06T01:06:00.000Z',
    });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(executeRegionalCommand(removed.value, {
      type: 'regional.remove-site-assignment', contestInstanceId: 'contest-remove-site',
      examSiteId: 'site-a', occurredAt: '2026-12-06T01:07:00.000Z',
    }).ok).toBe(true);
  });

});
