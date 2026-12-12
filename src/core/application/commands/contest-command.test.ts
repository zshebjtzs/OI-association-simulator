import { describe, expect, it } from 'vitest';
import { createNewGame } from '../../domain/new-game';
import { createProblemSettingProject, startProblemSettingProject } from '../../domain/competition/problem-setting/engine';
import type { ProblemSettingRules } from '../../domain/competition/problem-setting/types';
import { executeContestCommand } from './contest-command';
import { executeRegionalCommand } from './regional-command';

const rules: ProblemSettingRules = {
  quality: {
    skillWeight: 0.6,
    stabilityWeight: 0.4,
    leaderInfluence: 0.3,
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
    verificationCostUnits: 1,
    correctionCostUnits: 1,
  },
};

const createState = (definitionId = 'noip', initialTime = { year: 2027, month: 9 }) => {
  const game = createNewGame({
    id: 'contest-command-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime,
    associationName: '赛事命令测试协会',
    rngSeed: 123,
    initialPersonnel: [{ id: 'setter', name: '命题人', problemSettingSkill: 80, stability: 85 }],
  });
  if (!game.ok) throw new Error('Test fixture creation failed.');
  const project = createProblemSettingProject(game.value, {
    id: `${definitionId}-project`,
    competitionId: definitionId,
    title: `${definitionId} 命题项目`,
    teamMemberIds: ['setter'],
    leaderId: 'setter',
    durationMonths: 1,
    rules,
  }, '2026-12-06T01:00:00.000Z');
  if (!project.ok) throw new Error(project.error.message);
  const started = startProblemSettingProject(project.value, `${definitionId}-project`, '2026-12-06T01:01:00.000Z');
  if (!started.ok) throw new Error(started.error.message);
  return started.value;
};

describe('contest application commands', () => {
  it('creates a fixed-calendar contest instance through a validated command', () => {
    const result = executeContestCommand(createState(), {
      type: 'contest.create-instance',
      definitionId: 'noip',
      instance: {
        id: 'noip-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'noip-project',
      },
      occurredAt: '2026-12-06T01:03:00.000Z',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.contests.instances[0]?.scheduledAt).toEqual({ year: 2027, month: 11 });
    expect(result.value.timeline.scheduledTasks.find((task) => task.kind === 'system.contest.execute')).toBeDefined();
    expect(result.value.timeline.scheduledTasks.find((task) => task.kind === 'system.contest.execute')?.dependencies).toEqual([
      { taskId: 'problem-setting:noip-project', kind: 'hard' },
    ]);
  });

  it('creates separate CSP-J/S instances with an explicit player-entered demand forecast', () => {
    const state = createState('csp-j-preliminary', { year: 2027, month: 7 });
    const result = executeContestCommand(state, {
      type: 'contest.create-instance',
      definitionId: 'csp-j-preliminary',
      instance: {
        id: 'csp-j-preliminary-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'csp-j-preliminary-project',
        demandRules: { expectedParticipants: 420, maxDeviation: 35 },
      },
      occurredAt: '2027-07-02T01:03:00.000Z',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.contests.instances[0]).toMatchObject({
      definitionId: 'csp-j-preliminary',
      scheduledAt: { year: 2027, month: 9 },
      definitionSnapshot: { demandRules: { expectedParticipants: 420, maxDeviation: 35 } },
    });
    expect(executeContestCommand(state, {
      type: 'contest.create-instance',
      definitionId: 'csp-j-preliminary',
      instance: {
        id: 'csp-j-preliminary-missing-forecast',
        seasonStartYear: 2027,
        problemSettingProjectId: 'csp-j-preliminary-project',
      },
      occurredAt: '2027-07-02T01:03:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-command' } });
  });

  it('rejects malformed commands and unknown definitions', () => {
    const state = createState();
    expect(executeContestCommand(state, { type: 'contest.create-instance' })).toMatchObject({
      ok: false,
      error: { code: 'invalid-command' },
    });
    expect(executeContestCommand(state, {
      type: 'contest.create-instance',
      definitionId: 'unknown',
      instance: { id: 'x', seasonStartYear: 2027, problemSettingProjectId: 'noip-project' },
      occurredAt: '2026-12-06T01:01:00.000Z',
    })).toMatchObject({
      ok: false,
      error: { code: 'invalid-command' },
    });
  });

  it('creates an independent provincial selection instance for an active province', () => {
    const base = createNewGame({
      id: 'provincial-selection-command-test',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 7 },
      associationName: '省选命令测试协会',
      rngSeed: 124,
      initialPersonnel: [{ id: 'setter', name: '命题人', problemSettingSkill: 80, stability: 85 }],
    });
    if (!base.ok) throw new Error('Test fixture creation failed.');
    const province = executeRegionalCommand(base.value, {
      type: 'regional.create-province', id: 'province-a', name: '测试省',
      commissionerName: '省特派员', occurredAt: '2026-12-06T01:00:00.000Z',
    });
    if (!province.ok) throw new Error(province.error.message);
    const definitionId = 'provincial-selection-province-a';
    const project = createProblemSettingProject(province.value, {
      id: 'provincial-selection-project',
      competitionId: definitionId,
      title: '测试省省选命题项目',
      teamMemberIds: ['setter'],
      leaderId: 'setter',
      durationMonths: 1,
      rules,
    }, '2026-12-06T01:01:00.000Z');
    if (!project.ok) throw new Error(project.error.message);
    const started = startProblemSettingProject(project.value, 'provincial-selection-project', '2026-12-06T01:02:00.000Z');
    if (!started.ok) throw new Error(started.error.message);
    const result = executeContestCommand(started.value, {
      type: 'contest.create-instance',
      definitionId,
      instance: {
        id: 'provincial-selection-province-a-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'provincial-selection-project',
        demandRules: { expectedParticipants: 180, maxDeviation: 20 },
      },
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.contests.instances[0]).toMatchObject({
      definitionId,
      calendarEntryId: 'provincial-selection',
      scheduledAt: { year: 2028, month: 3 },
      definitionSnapshot: { demandRules: { expectedParticipants: 180, maxDeviation: 20 } },
    });
    expect(executeContestCommand(started.value, {
      type: 'contest.create-instance',
      definitionId: 'provincial-selection-unknown-province',
      instance: {
        id: 'provincial-selection-unknown-province-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'provincial-selection-project',
        demandRules: { expectedParticipants: 180, maxDeviation: 20 },
      },
      occurredAt: '2026-12-06T01:03:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-command' } });
  });


  it('creates independent NOI and summer-camp instances that share one NOI problem-setting project', () => {
    const state = createState('noi');
    const noi = executeContestCommand(state, {
      type: 'contest.create-instance',
      definitionId: 'noi',
      instance: {
        id: 'noi-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'noi-project',
        demandRules: { expectedParticipants: 320, maxDeviation: 30 },
      },
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(noi.ok).toBe(true);
    if (!noi.ok) return;
    const camp = executeContestCommand(noi.value, {
      type: 'contest.create-instance',
      definitionId: 'noi-summer-camp',
      instance: {
        id: 'noi-summer-camp-2027',
        seasonStartYear: 2027,
        problemSettingProjectId: 'noi-project',
        demandRules: { expectedParticipants: 90, maxDeviation: 10 },
      },
      occurredAt: '2026-12-06T01:04:00.000Z',
    });
    expect(camp.ok).toBe(true);
    if (!camp.ok) return;
    expect(camp.value.contests.instances).toHaveLength(2);
    expect(camp.value.contests.instances.map((item) => ({
      definitionId: item.definitionId,
      scheduledAt: item.scheduledAt,
      problemSettingProjectId: item.problemSettingProjectId,
      demandRules: item.definitionSnapshot.demandRules,
    }))).toEqual([
      { definitionId: 'noi', scheduledAt: { year: 2028, month: 7 }, problemSettingProjectId: 'noi-project', demandRules: { expectedParticipants: 320, maxDeviation: 30 } },
      { definitionId: 'noi-summer-camp', scheduledAt: { year: 2028, month: 7 }, problemSettingProjectId: 'noi-project', demandRules: { expectedParticipants: 90, maxDeviation: 10 } },
    ]);
    expect(camp.value.timeline.scheduledTasks.filter((task) => task.kind === 'system.contest.execute')).toHaveLength(2);
  });


});
