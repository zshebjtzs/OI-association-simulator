import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../scenarios/starter-game';
import type { GameState } from '../../domain/game-state';
import { getSeasonCalendar } from './season-calendar-query';
import { cspContestDefinitions } from '../../../data/competitions/csp';

const createState = (year = 2027, month = 9): GameState => {
  const result = createStarterGame({
    id: 'season-calendar-test',
    createdAt: '2026-12-12T00:00:00.000Z',
    initialTime: { year, month },
    associationName: '赛季日历测试协会',
    rngSeed: 20261212,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('getSeasonCalendar', () => {
  it('returns all core calendar entries for a season starting in September', () => {
    const result = getSeasonCalendar(createState(2027, 9));
    expect(result.seasonId).toBe('2027-2028');
    expect(result.entries.map((entry) => entry.id)).toEqual([
      'csp-js-preliminary',
      'csp-js-semifinal',
      'noip',
      'winter-camp',
      'provincial-selection',
      'ioi',
      'noi',
      'noi-summer-camp',
    ]);
    expect(result.entries.find((entry) => entry.id === 'ioi')?.timeLabel).toBe('2028.06–08');
  });

  it('previews the next September-to-August season before the September boundary', () => {
    const result = getSeasonCalendar(createState(2027, 7));
    expect(result.seasonId).toBe('2026-2027');
    expect(result.nextSeason).toMatchObject({
      seasonId: '2027-2028',
      startYear: 2027,
    });
    expect(result.nextSeason?.entries[0]).toMatchObject({
      id: 'csp-js-preliminary',
      startsAt: { year: 2027, month: 9 },
      period: 'upcoming',
    });
  });

  it('keeps January through August in the season that began the previous September', () => {
    const result = getSeasonCalendar(createState(2028, 1));
    expect(result.seasonId).toBe('2027-2028');
    expect(result.startYear).toBe(2027);
    expect(result.endYear).toBe(2028);
    expect(result.nextSeason?.seasonId).toBe('2028-2029');
  });

  it('starts a new season at September and resets its calendar positions', () => {
    const result = getSeasonCalendar(createState(2028, 9));
    expect(result.seasonId).toBe('2028-2029');
    expect(result.entries[0]?.startsAt).toEqual({ year: 2028, month: 9 });
    expect(result.entries[2]?.startsAt).toEqual({ year: 2028, month: 11 });
  });

  it('classifies entries as past, current, or upcoming across the season', () => {
    const result = getSeasonCalendar(createState(2028, 3));
    const byId = Object.fromEntries(result.entries.map((entry) => [entry.id, entry]));
    expect(byId['csp-js-preliminary']?.period).toBe('past');
    expect(byId['provincial-selection']?.period).toBe('current');
    expect(byId['ioi']?.period).toBe('upcoming');
    expect(byId['noi']?.period).toBe('upcoming');
  });

  it('marks IOI as current throughout its June-to-August window', () => {
    const result = getSeasonCalendar(createState(2028, 8));
    expect(result.entries.find((entry) => entry.id === 'ioi')?.period).toBe('current');
    expect(result.entries.find((entry) => entry.id === 'noi')?.period).toBe('past');
  });

  it('exposes NOIP and province-scoped provincial selection as supported gameplay states', () => {
    const state = createState();
    const instance = {
      id: 'noip-2027',
      definitionId: 'noip',
      definitionSnapshot: { name: 'NOIP' } as never,
      seasonId: '2027-2028',
      seasonStartYear: 2027,
      calendarEntryId: 'noip',
      scheduledAt: { year: 2027, month: 11 },
      problemSettingProjectId: 'noip-project-2027',
      staffingAssignments: [],
      status: 'planned' as const,
      resultReportId: null,
    };
    const withNoip = {
      ...state,
      contests: { ...state.contests, instances: [instance] },
    };
    const result = getSeasonCalendar(withNoip);
    expect(result.entries.find((entry) => entry.id === 'noip')?.simulationStatus).toBe('planned');
    expect(result.entries.find((entry) => entry.id === 'provincial-selection')).toMatchObject({ isSimulationSupported: true, simulationStatus: 'not-created' });
    expect(result.entries.find((entry) => entry.id === 'noi')).toMatchObject({ isSimulationSupported: true, simulationStatus: 'not-created' });
    expect(result.entries.find((entry) => entry.id === 'noi-summer-camp')).toMatchObject({ isSimulationSupported: true, simulationStatus: 'not-created' });
    expect(result.entries.find((entry) => entry.id === 'winter-camp')).toMatchObject({ isSimulationSupported: true, simulationStatus: 'not-created' });
    expect(result.entries.find((entry) => entry.id === 'ioi')).toMatchObject({ isSimulationSupported: true, simulationStatus: 'not-created' });
    expect(result.entries.filter((entry) => !['noip', 'noi', 'noi-summer-camp', 'winter-camp', 'ioi', 'csp-js-preliminary', 'csp-js-semifinal', 'provincial-selection'].includes(entry.id)).every((entry) =>
      entry.simulationStatus === 'calendar-only' && !entry.isSimulationSupported,
    )).toBe(true);
  });

  it('shows independent CSP-J/S instances under their shared preliminary calendar entry', () => {
    const state = createState();
    const instances = ['csp-j-preliminary', 'csp-s-preliminary'].map((id, index) => {
      const definition = cspContestDefinitions.find((item) => item.id === id);
      if (!definition) throw new Error('CSP definition missing');
      return {
        id: `${id}-2027`, definitionId: id,
        definitionSnapshot: { ...definition, demandRules: { expectedParticipants: index === 0 ? 400 : 160, maxDeviation: 20 } },
        seasonId: '2027-2028', seasonStartYear: 2027,
        calendarEntryId: 'csp-js-preliminary', scheduledAt: { year: 2027, month: 9 },
        problemSettingProjectId: `${id}-project-2027`, staffingAssignments: [],
        status: index === 0 ? 'planned' as const : 'completed' as const,
        resultReportId: index === 0 ? null : 'report-csp-s-preliminary-2027',
      };
    });
    const result = getSeasonCalendar({
      ...state,
      contests: { ...state.contests, instances },
    });
    const preliminary = result.entries.find((entry) => entry.id === 'csp-js-preliminary');
    expect(preliminary?.isSimulationSupported).toBe(true);
    expect(preliminary?.simulationStatus).toBe('partial');
    expect(preliminary?.simulationInstances.map((item) => item.definitionId)).toEqual([
      'csp-j-preliminary', 'csp-s-preliminary',
    ]);
    expect(preliminary?.simulationInstances.map((item) => item.label)).toEqual([
      'CSP-J 初赛', 'CSP-S 初赛',
    ]);
  });


  it('reflects WC and IOI progress from the next-season national team cycle', () => {
    const state = createState(2028, 3);
    const cycle = {
      id: 'national-team-cycle-2028',
      seasonStartYear: 2028,
      noiContestInstanceId: 'noi-2027',
      noiReportId: 'noi-report-2027',
      trainingTeam: { members: [], selectedAt: null },
      winterCamp: { scheduledAt: { year: 2029, month: 1 }, status: 'completed' as const, attendance: [], recordedAt: '2029-01-05T00:00:00.000Z' },
      training: { participantIds: [], completedAt: null },
      nationalTeam: { participantIds: [], selectedAt: null },
      ioi: { scheduledAt: { year: 2029, month: 7 }, participantIds: [], status: 'planned' as const, results: [], recordedAt: null },
    };
    const result = getSeasonCalendar({
      ...state,
      nationalTeam: { cycles: [cycle] },
    });
    expect(result.nextSeason?.entries.find((entry) => entry.id === 'winter-camp')).toMatchObject({
      isSimulationSupported: true,
      simulationStatus: 'completed',
      simulationInstances: [{ id: cycle.id, status: 'completed' }],
    });
    expect(result.nextSeason?.entries.find((entry) => entry.id === 'ioi')).toMatchObject({
      isSimulationSupported: true,
      simulationStatus: 'planned',
      simulationInstances: [{ id: cycle.id, status: 'planned' }],
    });
  });

  it('does not mutate game state or RNG', () => {
    const state = createState();
    const before = structuredClone(state);
    getSeasonCalendar(state);
    expect(state).toEqual(before);
  });

  it('does not treat a NOIP instance from a previous season as the current season instance', () => {
    const state = createState(2028, 9);
    const previousInstance = {
      id: 'noip-2027',
      definitionId: 'noip',
      definitionSnapshot: {} as never,
      seasonId: '2027-2028',
      seasonStartYear: 2027,
      calendarEntryId: 'noip',
      scheduledAt: { year: 2027, month: 11 },
      problemSettingProjectId: 'noip-project-2027',
      staffingAssignments: [],
      status: 'completed' as const,
      resultReportId: 'report-2027',
    };
    const result = getSeasonCalendar({
      ...state,
      contests: { ...state.contests, instances: [previousInstance] },
    });
    expect(result.entries.find((entry) => entry.id === 'noip')?.simulationStatus).toBe('not-created');
  });

  it('groups independent province-scoped provincial selection instances under the provincial calendar entry', () => {
    const state = createState();
    const instances = ['province-a', 'province-b'].map((provinceId) => ({
      id: `provincial-selection-${provinceId}-2027`,
      definitionId: `provincial-selection-${provinceId}`,
      definitionSnapshot: { name: `${provinceId} 省选` } as never,
      seasonId: '2027-2028',
      seasonStartYear: 2027,
      calendarEntryId: 'provincial-selection',
      scheduledAt: { year: 2028, month: 3 },
      problemSettingProjectId: `project-${provinceId}`,
      staffingAssignments: [],
      status: 'planned' as const,
      resultReportId: null,
    }));
    const result = getSeasonCalendar({
      ...state,
      contests: { ...state.contests, instances },
    });
    const provincial = result.entries.find((entry) => entry.id === 'provincial-selection');
    expect(provincial?.isSimulationSupported).toBe(true);
    expect(provincial?.simulationStatus).toBe('planned');
    expect(provincial?.simulationInstances.map((item) => item.label)).toEqual(['province-a 省选', 'province-b 省选']);
  });

});
