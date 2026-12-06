import { describe, expect, it } from 'vitest';
import { createProblemSettingTaskExecutor } from '../../../application/tasks/problem-setting-task';
import { executeProblemSettingCommand } from '../../../application/commands/problem-setting-command';
import { createNewGame } from '../../new-game';
import type { GameState } from '../../game-state';
import { advanceMonth } from '../../time/engine';
import { replaceFutureSchedule } from '../../time/schedule';
import { createSaveFile, deserializeSaveFile, serializeSaveFile } from '../../../persistence/save-file';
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

const createStartedProject = (): GameState => {
  const project = createProject(createState());
  const started = startProblemSettingProject(project, 'problem-set-001', '2026-12-06T01:01:00.000Z');
  if (!started.ok) throw new Error(started.error.message);
  return started.value;
};

const finishPreparation = (state: GameState): GameState => {
  const executor = createProblemSettingTaskExecutor();
  let current = state;

  for (let index = 0; index < 3; index += 1) {
    const advanced = advanceMonth(
      current,
      `2026-12-06T01:0${index + 2}:00.000Z`,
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
    expect(started.value.timeline.scheduledTasks[0]?.kind).toBe('system.problem-setting.complete');

    const replanned = replaceFutureSchedule(started.value, [{
      id: 'player-task-1',
      due: { year: 2027, month: 12 },
      kind: 'player.custom',
      priority: 0,
      dependencies: [],
      payload: { note: 'future plan' },
    }], '2026-12-06T01:01:30.000Z');
    expect(replanned.ok).toBe(true);
    if (!replanned.ok) return;
    expect(replanned.value.timeline.scheduledTasks.map((task) => task.id)).toEqual([
      'problem-setting:problem-set-001',
      'player-task-1',
    ]);

    const workingSave = createSaveFile(replanned.value, '2026-12-06T01:02:30.000Z');
    expect(workingSave.ok).toBe(true);

    const completed = finishPreparation(replanned.value);
    expect(completed.time).toEqual({ year: 2027, month: 12 });
    expect(completed.competition.problemSettingProjects[0]?.status).toBe('awaiting-verification');
    expect(completed.competition.problemSettingProjects[0]?.result?.qualityScore).toBe(83);
    expect(completed.competition.problemSettingProjects[0]?.result?.difficultyDistribution).toEqual({
      easy: 30,
      medium: 50,
      hard: 20,
    });

    const completedSave = createSaveFile(completed, '2026-12-06T01:04:00.000Z');
    expect(completedSave.ok).toBe(true);
    if (!completedSave.ok) return;
    const serialized = serializeSaveFile(completedSave.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const loaded = deserializeSaveFile(serialized.value);
    expect(loaded).toEqual({ ok: true, value: completedSave.value });
  });


  it('rejects missing personnel, duplicate team members, and invalid rules', () => {
    const state = createState();
    const missingMember = createProblemSettingProject(state, {
      id: 'missing-member',
      competitionId: 'contest',
      title: 'missing member',
      teamMemberIds: ['unknown-person'],
      leaderId: 'unknown-person',
      durationMonths: 1,
      rules,
    }, '2026-12-06T01:00:00.000Z');
    expect(missingMember).toMatchObject({ ok: false, error: { code: 'missing-personnel' } });

    const duplicateMember = createProblemSettingProject(state, {
      id: 'duplicate-member',
      competitionId: 'contest',
      title: 'duplicate member',
      teamMemberIds: ['setter-a', 'setter-a'],
      leaderId: 'setter-a',
      durationMonths: 1,
      rules,
    }, '2026-12-06T01:00:00.000Z');
    expect(duplicateMember).toMatchObject({ ok: false, error: { code: 'invalid-team' } });

    const invalidRules = {
      ...rules,
      difficulty: { ...rules.difficulty, hard: 19 },
    };
    const rejectedRules = createProblemSettingProject(state, {
      id: 'invalid-rules',
      competitionId: 'contest',
      title: 'invalid rules',
      teamMemberIds: ['setter-a'],
      leaderId: 'setter-a',
      durationMonths: 1,
      rules: invalidRules,
    }, '2026-12-06T01:00:00.000Z');
    expect(rejectedRules).toMatchObject({ ok: false, error: { code: 'invalid-rules' } });
  });

  it('produces reproducible outcomes from the same personnel, rules, and RNG state', () => {
    const first = finishPreparation(createStartedProject());
    const second = finishPreparation(createStartedProject());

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
    expect(createSaveFile(current, '2026-12-06T02:10:00.000Z').ok).toBe(true);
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


  it('completes the command-to-task-to-save vertical slice', () => {
    const created = executeProblemSettingCommand(createState(), {
      type: 'problem-setting.create',
      project: {
        id: 'problem-set-001',
        competitionId: 'oi-contest-001',
        title: '基础 OI 赛事命题',
        teamMemberIds: ['setter-a', 'setter-b'],
        leaderId: 'setter-a',
        durationMonths: 2,
        rules,
      },
      occurredAt: '2026-12-06T01:00:00.000Z',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const started = executeProblemSettingCommand(created.value, {
      type: 'problem-setting.start',
      projectId: 'problem-set-001',
      occurredAt: '2026-12-06T01:01:00.000Z',
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    let current = finishPreparation(started.value);
    const verified = executeProblemSettingCommand(current, {
      type: 'problem-setting.verify',
      projectId: 'problem-set-001',
      shouldVerify: true,
      occurredAt: '2026-12-06T02:00:00.000Z',
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    current = verified.value;

    const discovered = current.competition.problemSettingProjects[0]?.result?.defects ?? [];
    expect(discovered).toHaveLength(4);
    for (const defect of discovered) {
      const corrected = executeProblemSettingCommand(current, {
        type: 'problem-setting.correct-defect',
        projectId: 'problem-set-001',
        defectId: defect.id,
        occurredAt: '2026-12-06T02:01:00.000Z',
      });
      expect(corrected.ok).toBe(true);
      if (!corrected.ok) return;
      current = corrected.value;
    }

    expect(current.competition.problemSettingProjects[0]?.status).toBe('ready');
    const save = createSaveFile(current, '2026-12-06T02:10:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;

    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });
  });

  it('rejects saves when personnel, projects, and system tasks are inconsistent', () => {
    const working = createStartedProject();
    expect(createSaveFile(working, '2026-12-06T01:02:00.000Z').ok).toBe(true);

    const missingSystemTask: GameState = {
      ...working,
      timeline: {
        ...working.timeline,
        scheduledTasks: [],
      },
    };
    expect(createSaveFile(missingSystemTask, '2026-12-06T01:02:00.000Z').ok).toBe(false);

    const missingPersonnel: GameState = {
      ...working,
      organization: { ...working.organization, personnel: [] },
    };
    expect(createSaveFile(missingPersonnel, '2026-12-06T01:02:00.000Z').ok).toBe(false);

    const orphanSystemTask: GameState = {
      ...createState(),
      timeline: working.timeline,
    };
    expect(createSaveFile(orphanSystemTask, '2026-12-06T01:02:00.000Z').ok).toBe(false);
  });
});
