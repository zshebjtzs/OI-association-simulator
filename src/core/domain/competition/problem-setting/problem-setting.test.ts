import { describe, expect, it } from 'vitest';
import { createProblemSettingTaskExecutor } from '../../../application/tasks/problem-setting-task';
import { createNewGame } from '../../new-game';
import type { GameState } from '../../game-state';
import { advanceMonth } from '../../time/engine';
import {
  correctProblemDefect,
  createProblemSettingProject,
  startProblemSettingProject,
  verifyProblemSettingProject,
} from './engine';
import type { ProblemSettingRules } from './types';

const personnel = [
  { id: 'setter-a', name: '出题人 A', problemSettingSkill: 80, stability: 90 },
  { id: 'setter-b', name: '出题人 B', problemSettingSkill: 70, stability: 80 },
] as const;

const rules: ProblemSettingRules = {
  quality: {
    skillWeight: 0.7,
    stabilityWeight: 0.3,
    leaderInfluence: 0.5,
    durationBonusPerMonth: 1,
    maxDurationBonusMonths: 3,
    randomAmplitude: 0,
  },
  difficulty: {
    easy: 30,
    medium: 50,
    hard: 20,
    randomShift: 0,
  },
  defects: {
    probability: {
      data: 1,
      statement: 1,
      difficulty: 1,
      quality: 1,
    },
    severityWeights: { low: 0, medium: 0, high: 1 },
    stabilityMitigation: 0,
  },
  verification: {
    detectionProbability: { low: 1, medium: 1, high: 1 },
    verificationCostUnits: 3,
    correctionCostUnits: 2,
  },
};

const createState = (): GameState => {
  const result = createNewGame({
    id: 'problem-setting-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '命题测试协会',
    rngSeed: 20261206,
    initialPersonnel: personnel,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const createProject = (state: GameState): GameState => {
  const created = createProblemSettingProject(state, {
    id: 'problem-set-001',
    competitionId: 'oi-contest-001',
    title: '基础 OI 赛事命题',
    teamMemberIds: ['setter-a', 'setter-b'],
    leaderId: 'setter-a',
    durationMonths: 2,
    rules,
  }, '2026-12-06T01:00:00.000Z');
  if (!created.ok) throw new Error(created.error.message);
  return created.value;
};

const finishPreparation = (state: GameState): GameState => {
  const executor = createProblemSettingTaskExecutor();
  let current = state;

  for (let index = 0; index < 3; index += 1) {
    const advanced = advanceMonth(
      current,
      `2026-12-06T01:0${index + 1}:00.000Z`,
      executor,
    );
    if (!advanced.ok) throw new Error(advanced.error.message);
    current = advanced.value;
  }

  return current;
};

describe('problem setting and quality control', () => {
  it('validates the team and schedules completion through the monthly engine', () => {
    const state = createState();
    const invalidLeader = createProblemSettingProject(state, {
      id: 'invalid',
      competitionId: 'contest',
      title: 'invalid team',
      teamMemberIds: ['setter-a'],
      leaderId: 'setter-b',
      durationMonths: 1,
      rules,
    }, '2026-12-06T01:00:00.000Z');
    expect(invalidLeader).toMatchObject({ ok: false, error: { code: 'invalid-leader' } });

    const project = createProject(state);
    const started = startProblemSettingProject(project, 'problem-set-001', '2026-12-06T01:01:00.000Z');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const savedProject = started.value.competition.problemSettingProjects[0];
    expect(savedProject).toMatchObject({
      status: 'working',
      startedAt: { year: 2027, month: 9 },
      dueAt: { year: 2027, month: 11 },
    });
    expect(started.value.timeline.scheduledTasks).toHaveLength(1);
    expect(started.value.timeline.scheduledTasks[0]?.kind).toBe('problem-setting.complete');

    const completed = finishPreparation(started.value);
    expect(completed.time).toEqual({ year: 2027, month: 12 });
    expect(completed.competition.problemSettingProjects[0]?.status).toBe('awaiting-verification');
    expect(completed.competition.problemSettingProjects[0]?.result?.qualityScore).toBe(83);
    expect(completed.competition.problemSettingProjects[0]?.result?.difficultyDistribution).toEqual({
      easy: 30,
      medium: 50,
      hard: 20,
    });
  });

  it('produces reproducible outcomes from the same personnel, rules, and RNG state', () => {
    const first = finishPreparation(startProblemSettingProject(
      createProject(createState()),
      'problem-set-001',
      '2026-12-06T01:01:00.000Z',
    ).ok
      ? (startProblemSettingProject(
          createProject(createState()),
          'problem-set-001',
          '2026-12-06T01:01:00.000Z',
        ) as { ok: true; value: GameState }).value
      : createState());

    const secondInitial = startProblemSettingProject(
      createProject(createState()),
      'problem-set-001',
      '2026-12-06T01:01:00.000Z',
    );
    expect(secondInitial.ok).toBe(true);
    if (!secondInitial.ok) return;
    const second = finishPreparation(secondInitial.value);

    expect(first.competition.problemSettingProjects[0]?.result).toEqual(
      second.competition.problemSettingProjects[0]?.result,
    );
    expect(first.rng).toEqual(second.rng);
  });

  it('keeps intrinsic quality separate from verification and defect correction', () => {
    const started = startProblemSettingProject(
      createProject(createState()),
      'problem-set-001',
      '2026-12-06T01:01:00.000Z',
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const completed = finishPreparation(started.value);
    const beforeQuality = completed.competition.problemSettingProjects[0]?.result?.qualityScore;
    const verified = verifyProblemSettingProject(
      completed,
      'problem-set-001',
      true,
      '2026-12-06T02:00:00.000Z',
    );
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;

    let current = verified.value;
    const project = current.competition.problemSettingProjects[0];
    expect(project?.status).toBe('awaiting-corrections');
    expect(project?.resourceCostUnits).toBe(3);
    expect(project?.result?.defects.every((defect) => defect.status === 'discovered')).toBe(true);

    for (const defect of project?.result?.defects ?? []) {
      const corrected = correctProblemDefect(
        current,
        'problem-set-001',
        defect.id,
        '2026-12-06T02:01:00.000Z',
      );
      expect(corrected.ok).toBe(true);
      if (corrected.ok) current = corrected.value;
    }

    const finalProject = current.competition.problemSettingProjects[0];
    expect(finalProject?.status).toBe('ready');
    expect(finalProject?.resourceCostUnits).toBe(11);
    expect(finalProject?.result?.qualityScore).toBe(beforeQuality);
    expect(finalProject?.result?.defects.every((defect) => defect.status === 'fixed')).toBe(true);
  });

  it('allows skipping verification without applying a fixed reputation penalty or changing RNG', () => {
    const started = startProblemSettingProject(
      createProject(createState()),
      'problem-set-001',
      '2026-12-06T01:01:00.000Z',
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const completed = finishPreparation(started.value);
    const rngBefore = completed.rng;
    const skipped = verifyProblemSettingProject(
      completed,
      'problem-set-001',
      false,
      '2026-12-06T02:00:00.000Z',
    );
    expect(skipped.ok).toBe(true);
    if (!skipped.ok) return;

    const project = skipped.value.competition.problemSettingProjects[0];
    expect(project?.status).toBe('ready');
    expect(project?.verificationStatus).toBe('skipped');
    expect(project?.resourceCostUnits).toBe(0);
    expect(project?.result?.defects.every((defect) => defect.status === 'latent')).toBe(true);
    expect(skipped.value.rng).toEqual(rngBefore);
  });
});
