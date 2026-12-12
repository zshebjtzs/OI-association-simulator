import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../scenarios/starter-game';
import type { GameState } from '../../domain/game-state';
import { getSeasonCalendar } from './season-calendar-query';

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
    ]);
    expect(result.entries.find((entry) => entry.id === 'ioi')?.timeLabel).toBe('2028.06–08');
  });

  it('keeps January through August in the season that began the previous September', () => {
    const result = getSeasonCalendar(createState(2028, 1));
    expect(result.seasonId).toBe('2027-2028');
    expect(result.startYear).toBe(2027);
    expect(result.endYear).toBe(2028);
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

  it('exposes only a real NOIP instance as simulated gameplay state', () => {
    const state = createState();
    const instance = {
      id: 'noip-2027',
      definitionId: 'noip',
      definitionSnapshot: {} as never,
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
    expect(result.entries.filter((entry) => entry.id !== 'noip').every((entry) =>
      entry.simulationStatus === 'calendar-only' && !entry.isSimulationSupported,
    )).toBe(true);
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
});
