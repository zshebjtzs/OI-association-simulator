import type { GameState } from '../../domain/game-state';
import { getCoreOiCalendar, getSeasonIdentity } from '../../domain/time/types';
import type { GameTime } from '../../domain/shared/game-time';

export type SeasonCalendarPeriod = 'past' | 'current' | 'upcoming';
export type ContestSimulationStatus =
  | 'calendar-only'
  | 'not-created'
  | 'planned'
  | 'completed'
  | 'degraded'
  | 'not-held'
  | 'partial';

export interface SeasonCalendarEntry {
  readonly id: string;
  readonly label: string;
  readonly startsAt: GameTime;
  readonly endsAt: GameTime;
  readonly timeLabel: string;
  readonly period: SeasonCalendarPeriod;
  readonly simulationStatus: ContestSimulationStatus;
  readonly isSimulationSupported: boolean;
  readonly simulationInstances: readonly { readonly id: string; readonly definitionId: string; readonly label: string; readonly status: Exclude<ContestSimulationStatus, 'calendar-only' | 'not-created' | 'partial'> }[];
}

export interface SeasonCalendarPeriodView {
  readonly seasonId: string;
  readonly startYear: number;
  readonly endYear: number;
  readonly entries: readonly SeasonCalendarEntry[];
}

export interface SeasonCalendar extends SeasonCalendarPeriodView {
  readonly nextSeason: SeasonCalendarPeriodView | null;
}

const monthIndex = (time: GameTime): number => time.year * 12 + time.month;

const formatTimeRange = (start: GameTime, end: GameTime): string => {
  const startLabel = `${start.year}.${String(start.month).padStart(2, '0')}`;
  if (start.year === end.year && start.month === end.month) return startLabel;
  const endLabel = start.year === end.year
    ? String(end.month).padStart(2, '0')
    : `${end.year}.${String(end.month).padStart(2, '0')}`;
  return `${startLabel}–${endLabel}`;
};

/**
 * Derives current and next-season calendar positions plus the independent
 * CSP-J/S and NOIP instance states. Unsupported events remain calendar-only.
 */
const buildSeasonEntries = (state: GameState, startYear: number, currentIndex: number): readonly SeasonCalendarEntry[] =>
  getCoreOiCalendar(startYear).map((entry): SeasonCalendarEntry => {
    const startsAt = { year: entry.year, month: entry.month };
    const endsAt = { year: entry.year, month: entry.endMonth ?? entry.month };
    const startIndex = monthIndex(startsAt);
    const endIndex = monthIndex(endsAt);
    const period: SeasonCalendarPeriod = currentIndex < startIndex
      ? 'upcoming'
      : currentIndex > endIndex
        ? 'past'
        : 'current';
    const matchingNationalTeamCycles = state.nationalTeam.cycles.filter((cycle) => cycle.seasonStartYear === startYear);
    const matchingInstances = state.contests.instances.filter((instance) =>
      instance.seasonStartYear === startYear &&
      (entry.id === 'noip'
        ? instance.definitionId === 'noip'
        : entry.id === 'noi' || entry.id === 'noi-summer-camp'
          ? instance.definitionId === entry.id
          : entry.id === 'provincial-selection'
          ? instance.definitionId.startsWith('provincial-selection-')
          : (entry.id === 'csp-js-preliminary' || entry.id === 'csp-js-semifinal') &&
            instance.calendarEntryId === entry.id &&
            instance.definitionId.startsWith('csp-')),
    );
    const isSimulationSupported = entry.id === 'winter-camp' || entry.id === 'ioi' || entry.id === 'noip' || entry.id === 'noi' || entry.id === 'noi-summer-camp' ||
      entry.id === 'csp-js-preliminary' || entry.id === 'csp-js-semifinal' ||
      entry.id === 'provincial-selection';
    const simulationInstances = matchingInstances.map((instance) => ({
      id: instance.id,
      definitionId: instance.definitionId,
      label: instance.definitionSnapshot.name,
      status: instance.status,
    }));
    let simulationStatus: ContestSimulationStatus = 'calendar-only';
    if (isSimulationSupported) {
      if (entry.id === 'winter-camp' && matchingNationalTeamCycles.length > 0) {
        const statuses = matchingNationalTeamCycles.map((cycle) => cycle.winterCamp.status === 'completed' ? 'completed' : cycle.winterCamp.status === 'not-held' ? 'not-held' : 'planned');
        simulationStatus = statuses.every((status) => status === statuses[0]) ? (statuses[0] ?? 'planned') : 'partial';
      } else if (entry.id === 'ioi' && matchingNationalTeamCycles.length > 0) {
        const statuses = matchingNationalTeamCycles.map((cycle) => cycle.ioi.status === 'completed' ? 'completed' : cycle.ioi.status === 'not-held' ? 'not-held' : cycle.ioi.status === 'planned' ? 'planned' : 'partial');
        simulationStatus = statuses.every((status) => status === statuses[0]) ? (statuses[0] ?? 'partial') : 'partial';
      } else if (matchingInstances.length === 0 && (entry.id === 'winter-camp' || entry.id === 'ioi')) simulationStatus = 'not-created';
      else if (matchingInstances.length === 0) simulationStatus = 'not-created';
      else if (entry.id === 'noip' || entry.id === 'noi' || entry.id === 'noi-summer-camp') simulationStatus = matchingInstances[0]?.status ?? 'not-created';
      else if (entry.id === 'provincial-selection') {
        const statuses = matchingInstances.map((instance) => instance.status);
        simulationStatus = statuses.every((status) => status === statuses[0]) ? (statuses[0] ?? 'not-created') : 'partial';
      }
      else if (matchingInstances.length === 1) simulationStatus = 'partial';
      else {
        const statuses = matchingInstances.map((instance) => instance.status);
        simulationStatus = statuses.every((status) => status === 'completed') ? 'completed'
          : statuses.every((status) => status === 'not-held') ? 'not-held'
            : statuses.every((status) => status === 'planned') ? 'planned'
              : statuses.every((status) => status === 'degraded') ? 'degraded'
                : 'partial';
      }
    }

    return {
      id: entry.id,
      label: entry.label,
      startsAt,
      endsAt,
      timeLabel: formatTimeRange(startsAt, endsAt),
      period,
      simulationStatus,
      isSimulationSupported,
      simulationInstances: entry.id === 'winter-camp' || entry.id === 'ioi'
        ? matchingNationalTeamCycles.flatMap((cycle) => {
          const status = entry.id === 'winter-camp'
            ? cycle.winterCamp.status === 'completed' ? 'completed' : cycle.winterCamp.status === 'not-held' ? 'not-held' : 'planned'
            : cycle.ioi.status === 'completed' ? 'completed' : cycle.ioi.status === 'not-held' ? 'not-held' : cycle.ioi.status === 'planned' ? 'planned' : null;
          return status === null ? [] : [{ id: cycle.id, definitionId: 'national-team', label: entry.id === 'winter-camp' ? '国家集训队冬令营' : 'IOI 国家队派队', status }];
        })
        : simulationInstances,
    };
  });

export const getSeasonCalendar = (state: GameState): SeasonCalendar => {
  const season = getSeasonIdentity(state.time);
  const currentIndex = monthIndex(state.time);
  const nextStartYear = state.time.month < 9 ? state.time.year : null;
  return {
    seasonId: season.id,
    startYear: season.startYear,
    endYear: season.endYear,
    entries: buildSeasonEntries(state, season.startYear, currentIndex),
    nextSeason: nextStartYear === null ? null : {
      seasonId: `${nextStartYear}-${nextStartYear + 1}`,
      startYear: nextStartYear,
      endYear: nextStartYear + 1,
      entries: buildSeasonEntries(state, nextStartYear, currentIndex),
    },
  };
};
