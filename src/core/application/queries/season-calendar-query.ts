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
  | 'not-held';

export interface SeasonCalendarEntry {
  readonly id: string;
  readonly label: string;
  readonly startsAt: GameTime;
  readonly endsAt: GameTime;
  readonly timeLabel: string;
  readonly period: SeasonCalendarPeriod;
  readonly simulationStatus: ContestSimulationStatus;
  readonly isSimulationSupported: boolean;
}

export interface SeasonCalendar {
  readonly seasonId: string;
  readonly startYear: number;
  readonly endYear: number;
  readonly entries: readonly SeasonCalendarEntry[];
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
 * Derives the current season's official calendar positions and the real NOIP
 * instance state. Other entries remain calendar references until their
 * gameplay systems are implemented.
 */
export const getSeasonCalendar = (state: GameState): SeasonCalendar => {
  const season = getSeasonIdentity(state.time);
  const currentIndex = monthIndex(state.time);
  const noipInstance = state.contests.instances.find((instance) =>
    instance.definitionId === 'noip' && instance.seasonStartYear === season.startYear,
  );

  const entries = getCoreOiCalendar(season.startYear).map((entry): SeasonCalendarEntry => {
    const startsAt = { year: entry.year, month: entry.month };
    const endsAt = { year: entry.year, month: entry.endMonth ?? entry.month };
    const startIndex = monthIndex(startsAt);
    const endIndex = monthIndex(endsAt);
    const period: SeasonCalendarPeriod = currentIndex < startIndex
      ? 'upcoming'
      : currentIndex > endIndex
        ? 'past'
        : 'current';
    const isSimulationSupported = entry.id === 'noip';
    const simulationStatus: ContestSimulationStatus = !isSimulationSupported
      ? 'calendar-only'
      : noipInstance?.status ?? 'not-created';

    return {
      id: entry.id,
      label: entry.label,
      startsAt,
      endsAt,
      timeLabel: formatTimeRange(startsAt, endsAt),
      period,
      simulationStatus,
      isSimulationSupported,
    };
  });

  return {
    seasonId: season.id,
    startYear: season.startYear,
    endYear: season.endYear,
    entries,
  };
};
