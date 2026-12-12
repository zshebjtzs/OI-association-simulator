import { describe, expect, it } from 'vitest';
import { createStarterGame, STARTER_PROBLEM_SETTING_RULES } from '../../application/scenarios/starter-game';
import { executeContestCommand } from '../../application/commands/contest-command';
import { executeRegionalCommand } from '../../application/commands/regional-command';
import { executeResourceCommand } from '../../application/commands/resource-command';
import { createContestTaskExecutor } from '../../application/tasks/contest-task';
import { createProblemSettingTaskExecutor } from '../../application/tasks/problem-setting-task';
import { createProblemSettingProject, startProblemSettingProject, verifyProblemSettingProject } from '../competition/problem-setting/engine';
import { advanceMonth } from '../time/engine';
import { executeContestInstance } from './engine';
import { noiContestDefinition, noiSummerCampContestDefinition } from '../../../data/competitions/noi';

describe('paired NOI resource reservations', () => {
  it('keeps shared reservations available until both independent events resolve', () => {
    const created = createStarterGame({
      id: 'paired-noi-resource-test',
      createdAt: '2026-12-12T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '赛事共享资源测试协会',
      rngSeed: 20261212,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    let state = created.value;

    const project = createProblemSettingProject(state, {
      id: 'noi-project-2027',
      competitionId: 'noi',
      title: '2027 赛季 NOI 共用命题项目',
      teamMemberIds: ['personnel-coordinator'],
      leaderId: 'personnel-coordinator',
      durationMonths: 1,
      rules: {
        ...STARTER_PROBLEM_SETTING_RULES,
        defects: { ...STARTER_PROBLEM_SETTING_RULES.defects, probability: { data: 0, statement: 0, difficulty: 0, quality: 0 } },
      },
    }, '2026-12-12T00:01:00.000Z');
    expect(project.ok).toBe(true);
    if (!project.ok) return;
    const started = startProblemSettingProject(project.value, 'noi-project-2027', '2026-12-12T00:02:00.000Z');
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    state = started.value;

    const noi = executeContestCommand(state, {
      type: 'contest.create-instance',
      definitionId: 'noi',
      instance: { id: 'noi-2027', seasonStartYear: 2027, problemSettingProjectId: 'noi-project-2027', demandRules: { expectedParticipants: 10, maxDeviation: 0 } },
      occurredAt: '2026-12-12T00:03:00.000Z',
    });
    expect(noi.ok).toBe(true);
    if (!noi.ok) return;
    const camp = executeContestCommand(noi.value, {
      type: 'contest.create-instance',
      definitionId: 'noi-summer-camp',
      instance: { id: 'noi-summer-camp-2027', seasonStartYear: 2027, problemSettingProjectId: 'noi-project-2027', demandRules: { expectedParticipants: 8, maxDeviation: 0 } },
      occurredAt: '2026-12-12T00:04:00.000Z',
    });
    expect(camp.ok).toBe(true);
    if (!camp.ok) return;
    state = camp.value;

    const province = executeRegionalCommand(state, {
      type: 'regional.create-province', id: 'national-test-province', name: '测试省',
      commissionerName: '测试省特派员', occurredAt: '2026-12-12T00:05:00.000Z',
    });
    expect(province.ok).toBe(true);
    if (!province.ok) return;
    state = province.value;

    for (const event of [
      { id: 'noi', stage: 'noi' as const, expected: 10 },
      { id: 'noi-summer-camp', stage: 'noi-summer-camp' as const, expected: 8 },
    ]) {
      const site = executeRegionalCommand(state, {
        type: 'regional.create-site',
        id: `${event.id}-site`,
        provinceId: 'national-test-province',
        cityId: `${event.id}-city`,
        cityName: '测试市',
        hostSchoolName: `${event.id} 承办学校`,
        supportedStages: [event.stage],
        operationalCapacity: 20,
        networkReliability: 100,
        equipmentReliability: 100,
        occurredAt: '2026-12-12T00:06:00.000Z',
      });
      expect(site.ok).toBe(true);
      if (!site.ok) return;
      const assignment = executeRegionalCommand(site.value, {
        type: 'regional.assign-site',
        assignmentId: `${event.id}-assignment`,
        contestInstanceId: event.id === 'noi' ? 'noi-2027' : 'noi-summer-camp-2027',
        examSiteId: `${event.id}-site`,
        expectedParticipants: event.expected,
        allocatedCapacity: 20,
        role: 'primary',
        occurredAt: '2026-12-12T00:07:00.000Z',
      });
      expect(assignment.ok).toBe(true);
      if (!assignment.ok) return;
      state = assignment.value;
    }

    for (const requirement of noiContestDefinition.resourceRequirements) {
      const pool = state.resources.pools.find((item) => item.kind === requirement.kind);
      expect(pool).toBeDefined();
      if (!pool) return;
      const reserved = executeResourceCommand(state, {
        type: 'resource.reserve-for-contest',
        reservationId: `noi-shared-${requirement.kind}`,
        resourcePoolId: pool.id,
        contestInstanceId: 'noi-2027',
        units: requirement.units,
        occurredAt: '2026-12-12T00:08:00.000Z',
      });
      expect(reserved.ok).toBe(true);
      if (!reserved.ok) return;
      state = reserved.value;
    }

    const firstAdvance = advanceMonth(state, '2026-12-12T00:09:00.000Z', createProblemSettingTaskExecutor(createContestTaskExecutor()));
    expect(firstAdvance.ok).toBe(true);
    if (!firstAdvance.ok) return;
    const advanced = advanceMonth(firstAdvance.value, '2026-12-12T00:10:00.000Z', createProblemSettingTaskExecutor(createContestTaskExecutor()));
    expect(advanced.ok).toBe(true);
    if (!advanced.ok) return;
    const verified = verifyProblemSettingProject(advanced.value, 'noi-project-2027', true, '2026-12-12T00:11:00.000Z');
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    state = {
      ...verified.value,
      time: { year: 2028, month: 7 },
      meta: { ...verified.value.meta, updatedAt: '2028-07-01T00:00:00.000Z' },
    };

    const formal = executeContestInstance(state, 'noi-2027', noiContestDefinition, '2028-07-02T00:00:00.000Z');
    expect(formal.ok).toBe(true);
    if (!formal.ok) return;
    expect(formal.value.resources.reservations.every((item) => item.status === 'reserved')).toBe(true);

    const experience = executeContestInstance(formal.value, 'noi-summer-camp-2027', noiSummerCampContestDefinition, '2028-07-03T00:00:00.000Z');
    expect(experience.ok).toBe(true);
    if (!experience.ok) return;
    expect(experience.value.contests.instances.find((item) => item.id === 'noi-2027')?.status).toMatch(/completed|degraded/);
    expect(experience.value.contests.instances.find((item) => item.id === 'noi-summer-camp-2027')?.status).toMatch(/completed|degraded/);
    expect(experience.value.resources.reservations.every((item) => item.status === 'fulfilled')).toBe(true);
  });
});
