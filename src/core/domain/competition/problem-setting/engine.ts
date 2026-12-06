import { err, ok, type Result } from '../../../shared/result';
import type { GameState } from '../../game-state';
import { nextFloat, type RngState } from '../../shared/rng';
import { replaceFutureSchedule } from '../../time/schedule';
import type { ScheduledTaskInput } from '../../time/types';
import type {
  DefectSeverity,
  DefectType,
  ProblemSetDefect,
  ProblemSetResult,
  ProblemSettingProject,
  ProblemSettingProjectInput,
} from './types';
import { isValidProblemSettingRules } from './validation';

export type ProblemSettingError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-project'; readonly message: string }
  | { readonly code: 'duplicate-project'; readonly message: string }
  | { readonly code: 'missing-personnel'; readonly message: string }
  | { readonly code: 'invalid-team'; readonly message: string }
  | { readonly code: 'invalid-leader'; readonly message: string }
  | { readonly code: 'invalid-rules'; readonly message: string }
  | { readonly code: 'invalid-project-state'; readonly message: string }
  | { readonly code: 'project-not-due'; readonly message: string }
  | { readonly code: 'defect-not-found'; readonly message: string }
  | { readonly code: 'defect-not-discovered'; readonly message: string }
  | { readonly code: 'schedule-error'; readonly message: string };

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const addMonths = (time: { readonly year: number; readonly month: number }, months: number) => {
  const absoluteMonth = time.year * 12 + (time.month - 1) + months;
  return {
    year: Math.floor(absoluteMonth / 12),
    month: (absoluteMonth % 12) + 1,
  };
};

const sameMonth = (
  left: { readonly year: number; readonly month: number },
  right: { readonly year: number; readonly month: number },
): boolean => left.year === right.year && left.month === right.month;

const drawInteger = (
  rng: RngState,
  minimum: number,
  maximum: number,
): { readonly value: number; readonly rng: RngState } => {
  const result = nextFloat(rng);
  return {
    value: minimum + Math.floor(result.value * (maximum - minimum + 1)),
    rng: result.rng,
  };
};

const chooseSeverity = (
  rng: RngState,
  weights: { readonly low: number; readonly medium: number; readonly high: number },
): { readonly severity: DefectSeverity; readonly rng: RngState } => {
  const result = nextFloat(rng);
  const lowBoundary = weights.low;
  const mediumBoundary = weights.low + weights.medium;
  return {
    severity: result.value < lowBoundary
      ? 'low'
      : result.value < mediumBoundary
        ? 'medium'
        : 'high',
    rng: result.rng,
  };
};

const generateProblemSet = (
  state: GameState,
  project: ProblemSettingProject,
): { readonly result: ProblemSetResult; readonly rng: RngState } => {
  const members = project.teamMemberIds.map((id) =>
    state.organization.personnel.find((person) => person.id === id),
  );
  if (members.some((member) => member === undefined)) {
    throw new Error('A problem-setting team member is missing from the personnel roster.');
  }

  const team = members.filter((member) => member !== undefined);
  const leader = team.find((member) => member.id === project.leaderId);
  if (!leader) throw new Error('The problem-setting leader is missing from the team.');

  const averageSkill = team.reduce((sum, member) => sum + member.problemSettingSkill, 0) / team.length;
  const averageStability = team.reduce((sum, member) => sum + member.stability, 0) / team.length;
  const rules = project.rules;

  const leaderAdjustedSkill =
    averageSkill * (1 - rules.quality.leaderInfluence) +
    leader.problemSettingSkill * rules.quality.leaderInfluence;
  const leaderAdjustedStability =
    averageStability * (1 - rules.quality.leaderInfluence) +
    leader.stability * rules.quality.leaderInfluence;

  const durationBonus =
    Math.min(project.durationMonths, rules.quality.maxDurationBonusMonths) *
    rules.quality.durationBonusPerMonth;
  const baseQuality =
    leaderAdjustedSkill * rules.quality.skillWeight +
    leaderAdjustedStability * rules.quality.stabilityWeight +
    durationBonus;

  let rng = state.rng;
  let qualityNoise = 0;
  if (rules.quality.randomAmplitude > 0) {
    const draw = drawInteger(rng, -rules.quality.randomAmplitude, rules.quality.randomAmplitude);
    qualityNoise = draw.value;
    rng = draw.rng;
  }
  const qualityScore = Math.max(0, Math.min(100, Math.round(baseQuality + qualityNoise)));

  let difficultyShift = 0;
  if (rules.difficulty.randomShift > 0) {
    const maxPositive = Math.min(
      rules.difficulty.randomShift,
      rules.difficulty.easy,
      100 - rules.difficulty.hard,
    );
    const maxNegative = Math.min(
      rules.difficulty.randomShift,
      rules.difficulty.hard,
      100 - rules.difficulty.easy,
    );
    const draw = drawInteger(rng, -maxNegative, maxPositive);
    difficultyShift = draw.value;
    rng = draw.rng;
  }

  const difficultyDistribution = {
    easy: rules.difficulty.easy - difficultyShift,
    medium: rules.difficulty.medium,
    hard: rules.difficulty.hard + difficultyShift,
  };

  const defectTypes: readonly DefectType[] = ['data', 'statement', 'difficulty', 'quality'];
  const defects: ProblemSetDefect[] = [];
  const stabilityFactor =
    1 - rules.defects.stabilityMitigation * (averageStability / 100);

  for (const type of defectTypes) {
    const probability = rules.defects.probability[type] * stabilityFactor;
    if (probability <= 0) continue;

    const occurrence = nextFloat(rng);
    rng = occurrence.rng;
    if (occurrence.value >= probability) continue;

    const severity = chooseSeverity(rng, rules.defects.severityWeights);
    rng = severity.rng;
    defects.push({
      id: `${project.id}:defect:${type}`,
      type,
      severity: severity.severity,
      status: 'latent',
    });
  }

  return {
    result: { qualityScore, difficultyDistribution, defects },
    rng,
  };
};

export const createProblemSettingProject = (
  state: GameState,
  input: ProblemSettingProjectInput,
  occurredAt: string,
): Result<GameState, ProblemSettingError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Problem-setting plans can only be created during free management.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (
    typeof input.id !== 'string' ||
    input.id.trim().length === 0 ||
    typeof input.competitionId !== 'string' ||
    input.competitionId.trim().length === 0 ||
    typeof input.title !== 'string' ||
    input.title.trim().length === 0 ||
    typeof input.leaderId !== 'string' ||
    !Number.isSafeInteger(input.durationMonths) ||
    input.durationMonths < 1
  ) {
    return err({ code: 'invalid-project', message: 'Problem-setting project details are invalid.' });
  }
  if (state.competition.problemSettingProjects.some((project) => project.id === input.id)) {
    return err({ code: 'duplicate-project', message: `Problem-setting project "${input.id}" already exists.` });
  }
  if (
    !Array.isArray(input.teamMemberIds) ||
    input.teamMemberIds.length === 0 ||
    !input.teamMemberIds.every((id) => typeof id === 'string' && id.trim().length > 0) ||
    new Set(input.teamMemberIds).size !== input.teamMemberIds.length
  ) {
    return err({ code: 'invalid-team', message: 'The team must contain at least one unique personnel member.' });
  }

  const normalizedMemberIds = input.teamMemberIds.map((id) => id.trim());
  const personnelIds = new Set(state.organization.personnel.map((person) => person.id));
  if (normalizedMemberIds.some((id) => !personnelIds.has(id))) {
    return err({ code: 'missing-personnel', message: 'Every team member must exist in the organization roster.' });
  }
  if (!normalizedMemberIds.includes(input.leaderId.trim())) {
    return err({ code: 'invalid-leader', message: 'The team leader must be one of the selected team members.' });
  }
  if (!isValidProblemSettingRules(input.rules)) {
    return err({ code: 'invalid-rules', message: 'Problem-setting rules are invalid.' });
  }

  const project: ProblemSettingProject = {
    id: input.id.trim(),
    competitionId: input.competitionId.trim(),
    title: input.title.trim(),
    teamMemberIds: normalizedMemberIds,
    leaderId: input.leaderId.trim(),
    durationMonths: input.durationMonths,
    rules: JSON.parse(JSON.stringify(input.rules)) as ProblemSettingProject['rules'],
    status: 'planned',
    startedAt: null,
    dueAt: null,
    result: null,
    verificationStatus: 'not-started',
    resourceCostUnits: 0,
  };

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    competition: {
      ...state.competition,
      problemSettingProjects: [...state.competition.problemSettingProjects, project],
    },
  });
};

export const startProblemSettingProject = (
  state: GameState,
  projectId: string,
  occurredAt: string,
): Result<GameState, ProblemSettingError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Problem-setting work can only be started during free management.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  const project = state.competition.problemSettingProjects.find((item) => item.id === projectId);
  if (!project || project.status !== 'planned') {
    return err({ code: 'invalid-project-state', message: 'Only a planned problem-setting project can be started.' });
  }

  const dueAt = addMonths(state.time, project.durationMonths);
  const plannedTasks: ScheduledTaskInput[] = state.timeline.scheduledTasks
    .filter((task) => task.status === 'planned' && !task.kind.startsWith('system.'))
    .map((task) => ({
      id: task.id,
      due: task.due,
      kind: task.kind,
      priority: task.priority,
      dependencies: task.dependencies,
      payload: task.payload,
    }));

  plannedTasks.push({
    id: `problem-setting:${project.id}`,
    due: dueAt,
    kind: 'system.problem-setting.complete',
    priority: 0,
    dependencies: [],
    payload: { projectId: project.id },
  });

  const scheduled = replaceFutureSchedule(state, plannedTasks, occurredAt);
  if (!scheduled.ok) {
    return err({ code: 'schedule-error', message: scheduled.error.message });
  }

  return ok({
    ...scheduled.value,
    competition: {
      ...scheduled.value.competition,
      problemSettingProjects: scheduled.value.competition.problemSettingProjects.map((item) =>
        item.id === projectId
          ? {
              ...item,
              status: 'working',
              startedAt: { ...state.time },
              dueAt,
            }
          : item,
      ),
    },
  });
};

export const completeProblemSettingProject = (
  state: GameState,
  projectId: string,
): Result<GameState, ProblemSettingError> => {
  const project = state.competition.problemSettingProjects.find((item) => item.id === projectId);
  if (!project || project.status !== 'working' || !project.dueAt) {
    return err({ code: 'invalid-project-state', message: 'The problem-setting project is not in progress.' });
  }
  if (!sameMonth(project.dueAt, state.time)) {
    return err({ code: 'project-not-due', message: 'The problem-setting project is not due in the current month.' });
  }

  let generated: ReturnType<typeof generateProblemSet>;
  try {
    generated = generateProblemSet(state, project);
  } catch (error) {
    return err({
      code: 'invalid-project-state',
      message: error instanceof Error ? error.message : 'Problem-set generation failed.',
    });
  }

  return ok({
    ...state,
    rng: generated.rng,
    competition: {
      ...state.competition,
      problemSettingProjects: state.competition.problemSettingProjects.map((item) =>
        item.id === projectId
          ? {
              ...item,
              status: 'awaiting-verification',
              result: generated.result,
              verificationStatus: 'not-started',
            }
          : item,
      ),
    },
  });
};

export const verifyProblemSettingProject = (
  state: GameState,
  projectId: string,
  shouldVerify: boolean,
  occurredAt: string,
): Result<GameState, ProblemSettingError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Verification decisions can only be made during free management.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  const project = state.competition.problemSettingProjects.find((item) => item.id === projectId);
  if (!project || project.status !== 'awaiting-verification' || !project.result) {
    return err({ code: 'invalid-project-state', message: 'The project is not waiting for a verification decision.' });
  }

  if (!shouldVerify) {
    return ok({
      ...state,
      meta: { ...state.meta, updatedAt: occurredAt },
      competition: {
        ...state.competition,
        problemSettingProjects: state.competition.problemSettingProjects.map((item) =>
          item.id === projectId
            ? {
                ...item,
                status: 'ready',
                verificationStatus: 'skipped',
              }
            : item,
        ),
      },
    });
  }

  let rng = state.rng;
  const defects = project.result.defects.map((defect) => {
    if (defect.status !== 'latent') return defect;
    const detectionProbability = project.rules.verification.detectionProbability[defect.severity];
    if (detectionProbability <= 0) return defect;
    const draw = nextFloat(rng);
    rng = draw.rng;
    return draw.value < detectionProbability
      ? { ...defect, status: 'discovered' as const }
      : defect;
  });

  const discovered = defects.some((defect) => defect.status === 'discovered');
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    rng,
    competition: {
      ...state.competition,
      problemSettingProjects: state.competition.problemSettingProjects.map((item) =>
        item.id === projectId
          ? {
              ...item,
              status: discovered ? 'awaiting-corrections' : 'ready',
              verificationStatus: 'completed',
              resourceCostUnits: item.resourceCostUnits + item.rules.verification.verificationCostUnits,
              result: { ...project.result!, defects },
            }
          : item,
      ),
    },
  });
};

export const correctProblemDefect = (
  state: GameState,
  projectId: string,
  defectId: string,
  occurredAt: string,
): Result<GameState, ProblemSettingError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Defect correction can only be performed during free management.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }

  const project = state.competition.problemSettingProjects.find((item) => item.id === projectId);
  if (
    !project ||
    project.status !== 'awaiting-corrections' ||
    !project.result
  ) {
    return err({ code: 'invalid-project-state', message: 'The project is not waiting for defect correction.' });
  }

  const defect = project.result.defects.find((item) => item.id === defectId);
  if (!defect) {
    return err({ code: 'defect-not-found', message: `Defect "${defectId}" was not found.` });
  }
  if (defect.status !== 'discovered') {
    return err({ code: 'defect-not-discovered', message: 'Only a discovered defect can be corrected.' });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    competition: {
      ...state.competition,
      problemSettingProjects: state.competition.problemSettingProjects.map((item) => {
        if (item.id !== projectId || !item.result) return item;
        const defects = item.result.defects.map((entry) =>
          entry.id === defectId ? { ...entry, status: 'fixed' as const } : entry,
        );
        const hasRemainingDiscovered = defects.some((entry) => entry.status === 'discovered');
        return {
          ...item,
          status: hasRemainingDiscovered ? 'awaiting-corrections' : 'ready',
          resourceCostUnits: item.resourceCostUnits + item.rules.verification.correctionCostUnits,
          result: { ...item.result, defects },
        };
      }),
    },
  });
};
