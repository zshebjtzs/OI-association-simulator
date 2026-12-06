import { describe, expect, it } from 'vitest';
import { createContestTaskExecutor } from '../../application/tasks/contest-task';
import { createProblemSettingTaskExecutor } from '../../application/tasks/problem-setting-task';
import { executeContestCommand } from '../../application/commands/contest-command';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import { advanceMonth } from '../time/engine';
import {
  createProblemSettingProject,
  startProblemSettingProject,
  verifyProblemSettingProject,
} from '../competition/problem-setting/engine';
import type { ProblemSettingRules } from '../competition/problem-setting/types';
import { noipContestDefinition } from '../../../data/competitions/noip';
import { createSaveFile, deserializeSaveFile, serializeSaveFile } from '../../persistence/save-file';

const rules: ProblemSettingRules = {
  quality: {
    skillWeight: 0.7,
    stabilityWeight: 0.3,
    leaderInfluence: 0.5,
    durationBonusPerMonth: 0,
    maxDurationBonusMonths: 2,
    randomAmplitude: 0,
  },
  difficulty: { easy: 30, medium: 50, hard: 20, randomShift: 0 },
  defects: {
    probability: { data: 0, statement: 0, difficulty: 0, quality: 0 },
    severityWeights: { low: 0.5, medium: 0.3, high: 0.2 },
    stabilityMitigation: 0,
  },
  verification: {
    detectionProbability: { low: 1, medium: 1, high: 1 },
    verificationCostUnits: 2,
    correctionCostUnits: 1,
  },
};

const createState = (): GameState => {
  const result = createNewGame({
    id: 'contest-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '赛事测试协会',
    rngSeed: 20261206,
    initialPersonnel: [
      { id: 'setter-a', name: '命题人 A', problemSettingSkill: 85, stability: 90 },
    ],
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const createProblemSetting = (state: GameState, durationMonths = 1, projectRules = rules): GameState => {
  const result = createProblemSettingProject(state, {
    id: 'noip-problem-set-2027',
    competitionId: 'noip',
    title: '2027 赛季 NOIP 命题项目',
    teamMemberIds: ['setter-a'],
    leaderId: 'setter-a',
    durationMonths,
    rules: projectRules,
  }, '2026-12-06T01:00:00.000Z');
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const startProblemSetting = (state: GameState): GameState => {
  const result = startProblemSettingProject(
    state,
    'noip-problem-set-2027',
    '2026-12-06T01:02:00.000Z',
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const createContest = (state: GameState): GameState => {
  const result = executeContestCommand(state, {
    type: 'contest.create-instance',
    definitionId: 'noip',
    instance: {
      id: 'noip-2027',
      seasonStartYear: 2027,
      problemSettingProjectId: 'noip-problem-set-2027',
    },
    occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const createExecutor = () =>
  createProblemSettingTaskExecutor(
    createContestTaskExecutor(),
  );

const advance = (state: GameState, minute: number): GameState => {
  const result = advanceMonth(
    state,
    `2026-12-06T01:${String(minute).padStart(2, '0')}:00.000Z`,
    createExecutor(),
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const prepareNoip = (shouldVerify = true, projectRules = rules): GameState => {
  let state = createContest(startProblemSetting(createProblemSetting(createState(), 1, projectRules)));

  state = advance(state, 3); // September -> October
  state = advance(state, 4); // October命题完成，进入 November

  const project = state.competition.problemSettingProjects[0];
  if (!project || project.status !== 'awaiting-verification') {
    throw new Error('Problem-setting project did not reach verification.');
  }
  const verified = verifyProblemSettingProject(
    state,
    project.id,
    shouldVerify,
    '2026-12-06T01:05:00.000Z',
  );
  if (!verified.ok) throw new Error(verified.error.message);
  return verified.value;
};

describe('contest lifecycle', () => {
  it('creates a NOIP season instance using the fixed OI calendar', () => {
    const state = createContest(startProblemSetting(createProblemSetting(createState())));
    const instance = state.contests.instances[0];
    const task = state.timeline.scheduledTasks.find((item) => item.kind === 'system.contest.execute');

    expect(instance).toMatchObject({
      id: 'noip-2027',
      definitionId: 'noip',
      definitionSnapshot: noipContestDefinition,
      seasonId: '2027-2028',
      scheduledAt: { year: 2027, month: 11 },
      problemSettingProjectId: 'noip-problem-set-2027',
      status: 'planned',
      resultReportId: null,
    });
    expect(task).toMatchObject({
      id: 'contest:noip-2027',
      due: { year: 2027, month: 11 },
      payload: { contestInstanceId: 'noip-2027' },
    });
    expect(createSaveFile(state, '2026-12-06T01:02:00.000Z').ok).toBe(true);
  });

  it('executes from a frozen problem-setting snapshot and archives a multidimensional report', () => {
    const prepared = prepareNoip();
    const result = advance(prepared, 6); // November -> December, executing NOIP
    const instance = result.contests.instances[0];
    const report = result.contests.reports[0];

    expect(instance).toMatchObject({ status: 'completed', resultReportId: 'contest-report:noip-2027' });
    expect(report).toMatchObject({
      contestInstanceId: 'noip-2027',
      definitionId: 'noip',
      problemSettingProjectId: 'noip-problem-set-2027',
      performance: { status: 'completed', scheduledAt: { year: 2027, month: 11 } },
      problemSettingSnapshot: {
        verificationStatus: 'completed',
        difficultyDistribution: { easy: 30, medium: 50, hard: 20 },
      },
    });
    expect(report?.qualityAssessment?.dimensions.map((item) => item.id)).toEqual([
      'problem-setting-quality',
      'verification-status',
      'defect-exposure',
    ]);
    expect(report?.longTermImpacts).toEqual([]);

    const save = createSaveFile(result, '2026-12-06T01:07:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });
  });

  it('records an explicit business failure when the linked project is not ready', () => {
    let state = createContest(startProblemSetting(createProblemSetting(createState(), 2)));
    state = advance(state, 3);
    state = advance(state, 4);
    const result = advance(state, 5);
    const instance = result.contests.instances[0];
    const report = result.contests.reports[0];
    const task = result.timeline.scheduledTasks.find((item) => item.kind === 'system.contest.execute');

    expect(instance?.status).toBe('not-held');
    expect(report).toMatchObject({
      performance: { status: 'not-held', issueCodes: ['problem-setting-not-ready'] },
      problemSettingStatus: 'awaiting-verification',
      problemSettingSnapshot: null,
      qualityAssessment: null,
    });
    expect(task).toMatchObject({
      status: 'business-failed',
      outcome: { kind: 'business-failed', code: 'contest-not-held' },
    });
    expect(result.timeline.phase).toBe('free');
    expect(createSaveFile(result, '2026-12-06T01:06:00.000Z').ok).toBe(true);
  });


  it('preserves skipped verification and latent defects as a degraded contest outcome', () => {
    const rulesWithLatentDefect: ProblemSettingRules = {
      ...rules,
      defects: {
        ...rules.defects,
        probability: { data: 1, statement: 0, difficulty: 0, quality: 0 },
      },
    };
    const result = advance(prepareNoip(false, rulesWithLatentDefect), 6);
    const report = result.contests.reports[0];

    expect(result.contests.instances[0]?.status).toBe('degraded');
    expect(report).toMatchObject({
      performance: {
        status: 'degraded',
        issueCodes: ['verification-skipped', 'latent-defects-present'],
      },
      problemSettingSnapshot: {
        verificationStatus: 'skipped',
        defects: [{ type: 'data', status: 'latent' }],
      },
    });
    expect(report?.notes.some((note) => note.kind === 'inference')).toBe(true);
    expect(createSaveFile(result, '2026-12-06T01:07:00.000Z').ok).toBe(true);
  });

  it('produces deterministic results from the same initial state and RNG', () => {
    const first = advance(prepareNoip(), 6);
    const second = advance(prepareNoip(), 6);
    expect(first.contests.reports).toEqual(second.contests.reports);
    expect(first.rng).toEqual(second.rng);
  });


  it('rejects contest scheduling before preparation starts or after its deadline', () => {
    const unstarted = createProblemSetting(createState());
    const unstartedResult = executeContestCommand(unstarted, {
      type: 'contest.create-instance',
      definitionId: 'noip',
      instance: {
        id: 'noip-unstarted',
        seasonStartYear: 2027,
        problemSettingProjectId: 'noip-problem-set-2027',
      },
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(unstartedResult).toMatchObject({
      ok: false,
      error: { code: 'problem-setting-not-started' },
    });

    const lateProject = startProblemSetting(createProblemSetting(createState(), 3));
    const lateResult = executeContestCommand(lateProject, {
      type: 'contest.create-instance',
      definitionId: 'noip',
      instance: {
        id: 'noip-too-late',
        seasonStartYear: 2027,
        problemSettingProjectId: 'noip-problem-set-2027',
      },
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(lateResult).toMatchObject({
      ok: false,
      error: { code: 'problem-setting-too-late' },
    });
  });

  it('rejects a problem-setting project linked to another competition', () => {
    const state = createProblemSetting(createState());
    const mismatch = {
      ...state.competition.problemSettingProjects[0]!,
      competitionId: 'csp-s',
    };
    const invalidState: GameState = {
      ...state,
      competition: { problemSettingProjects: [mismatch] },
    };

    const result = executeContestCommand(invalidState, {
      type: 'contest.create-instance',
      definitionId: 'noip',
      instance: {
        id: 'noip-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'noip-problem-set-2027',
      },
      occurredAt: '2026-12-06T01:01:00.000Z',
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'problem-setting-mismatch' } });
  });
});
