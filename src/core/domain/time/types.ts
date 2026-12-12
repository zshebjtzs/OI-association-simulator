import type { GameTime } from '../shared/game-time';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type TimelinePhase = 'free' | 'resolving' | 'awaiting-decision' | 'error-paused';
export type TaskStatus = 'planned' | 'completed' | 'business-failed';
export type DependencyKind = 'hard' | 'soft';

export interface TaskDependency {
  readonly taskId: string;
  readonly kind: DependencyKind;
}

export interface TaskOutcome {
  readonly kind: 'completed' | 'business-failed';
  readonly code: string | null;
  readonly message: string;
}

export interface ScheduledTask {
  readonly id: string;
  readonly due: GameTime;
  readonly kind: string;
  readonly priority: number;
  readonly dependencies: readonly TaskDependency[];
  readonly payload: JsonValue;
  readonly status: TaskStatus;
  readonly outcome: TaskOutcome | null;
}

export type ScheduledTaskInput = Omit<ScheduledTask, 'status' | 'outcome'>;

export interface DecisionChoice {
  readonly id: string;
  readonly label: string;
}

export interface PendingDecision {
  readonly id: string;
  readonly taskId: string;
  readonly title: string;
  readonly description: string;
  readonly choices: readonly DecisionChoice[];
}

export interface DecisionResponse {
  readonly decisionId: string;
  readonly choiceId: string;
}

export interface TaskExecutionRecord {
  readonly taskId: string;
  readonly status: Exclude<TaskStatus, 'planned'>;
  readonly message: string;
  readonly code: string | null;
}

export interface ResolutionError {
  readonly taskId: string;
  readonly message: string;
}

export interface MonthlyResolution {
  readonly id: string;
  readonly targetTime: GameTime;
  readonly planSnapshot: readonly ScheduledTask[];
  readonly taskOrder: readonly string[];
  readonly nextTaskIndex: number;
  readonly results: readonly TaskExecutionRecord[];
  readonly pendingDecision: PendingDecision | null;
  readonly decisionResponse: DecisionResponse | null;
  readonly error: ResolutionError | null;
}

export interface MonthlyReport {
  readonly id: string;
  readonly year: number;
  readonly month: number;
  readonly completedTaskIds: readonly string[];
  readonly businessFailedTaskIds: readonly string[];
  readonly taskResults: readonly TaskExecutionRecord[];
  readonly summary: string;
}

export interface SeasonArchive {
  readonly id: string;
  readonly startYear: number;
  readonly endYear: number;
  readonly monthlyReportIds: readonly string[];
}

export interface TimeEngineState {
  readonly phase: TimelinePhase;
  readonly scheduledTasks: readonly ScheduledTask[];
  readonly resolution: MonthlyResolution | null;
  readonly monthlyReports: readonly MonthlyReport[];
  readonly seasonArchives: readonly SeasonArchive[];
}

export interface SeasonIdentity {
  readonly id: string;
  readonly startYear: number;
  readonly endYear: number;
}

export const createInitialTimeEngineState = (): TimeEngineState => ({
  phase: 'free',
  scheduledTasks: [],
  resolution: null,
  monthlyReports: [],
  seasonArchives: [],
});

export const getSeasonIdentity = (time: GameTime): SeasonIdentity => {
  const startYear = time.month >= 9 ? time.year : time.year - 1;
  const endYear = startYear + 1;
  return { id: `${startYear}-${endYear}`, startYear, endYear };
};

export const getNextMonth = (time: GameTime): GameTime =>
  time.month === 12
    ? { year: time.year + 1, month: 1 }
    : { year: time.year, month: time.month + 1 };

export interface CoreOiCalendarEntry {
  readonly id: string;
  readonly label: string;
  readonly year: number;
  readonly month: number;
  readonly endMonth?: number;
}

/**
 * Calendar template only. Actual IOI dates remain season-specific within June–August.
 */
export const getCoreOiCalendar = (seasonStartYear: number): readonly CoreOiCalendarEntry[] => [
  { id: 'csp-js-preliminary', label: 'CSP-J/S 初赛', year: seasonStartYear, month: 9 },
  { id: 'csp-js-semifinal', label: 'CSP-J/S 复赛', year: seasonStartYear, month: 10 },
  { id: 'noip', label: 'NOIP', year: seasonStartYear, month: 11 },
  { id: 'winter-camp', label: 'WC / 国家队体系相关环节', year: seasonStartYear + 1, month: 1 },
  { id: 'provincial-selection', label: '省选', year: seasonStartYear + 1, month: 3 },
  { id: 'ioi', label: 'IOI', year: seasonStartYear + 1, month: 6, endMonth: 8 },
  { id: 'noi', label: 'NOI 正式赛', year: seasonStartYear + 1, month: 7 },
  { id: 'noi-summer-camp', label: 'NOI 夏令营体验赛', year: seasonStartYear + 1, month: 7 },
];
