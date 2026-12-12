import { describe, expect, it } from 'vitest';
import { createSaveFile, isValidGameState } from '../../persistence/save-file';
import { createStarterGame, STARTER_PROBLEM_SETTING_RULES } from './starter-game';
import { executeProblemSettingCommand } from '../commands/problem-setting-command';
import { executeContestCommand } from '../commands/contest-command';
import { executeResourceCommand } from '../commands/resource-command';
import { executeRegionalCommand } from '../commands/regional-command';
import { executeContestFinancialSettlementCommand } from '../commands/contest-finance-command';
import { advanceMonth } from '../../domain/time/engine';
import { createProblemSettingTaskExecutor } from '../tasks/problem-setting-task';
import { createContestTaskExecutor } from '../tasks/contest-task';
import { getContestBusinessFeedback } from '../queries/contest-query';
import { noipContestDefinition } from '../../../data/competitions/noip';

describe('starter association scenario', () => {
  it('creates a valid association with staffed personnel and contest resource pools', () => {
    const result = createStarterGame({
      id: 'starter-scenario-test',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '新生协会测试',
      rngSeed: 20261207,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const state = result.value;
    expect(isValidGameState(state)).toBe(true);
    expect(state.finance.openingBalance).toBe(100_000);
    expect(state.organization.personnel).toHaveLength(3);
    expect(state.resources.pools.map((pool) => pool.kind).sort()).toEqual(['equipment', 'personnel', 'venue']);
    expect(state.organization.personnelServiceProfiles.every((profile) => profile.contestSupportCapacityUnits === 2)).toBe(true);
    expect(state.organization.personnelContestRoleProfiles.map((profile) => profile.roles.length)).toEqual([1, 1, 2]);
  });

  it('accepts a player-provided starting balance', () => {
    const result = createStarterGame({
      id: 'starter-scenario-custom-funds',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '自定义资金协会',
      rngSeed: 42,
      initialFunds: 250_000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.finance.openingBalance).toBe(250_000);
  });

  it('completes the first NOIP vertical slice from preparation through postmortem settlement', () => {
    const created = createStarterGame({
      id: 'starter-vertical-slice',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '完整切片测试协会',
      rngSeed: 20261207,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const projectId = 'noip-project-2027';
    const contestId = 'noip-2027';
    const timestamp = '2026-12-07T00:01:00.000Z';
    const project = executeProblemSettingCommand(created.value, {
      type: 'problem-setting.create',
      project: {
        id: projectId,
        competitionId: 'noip',
        title: '2027 赛季 NOIP 命题项目',
        teamMemberIds: ['personnel-coordinator', 'personnel-judge'],
        leaderId: 'personnel-coordinator',
        durationMonths: 1,
        rules: STARTER_PROBLEM_SETTING_RULES,
      },
      occurredAt: timestamp,
    });
    expect(project.ok).toBe(true);
    if (!project.ok) return;

    const started = executeProblemSettingCommand(project.value, {
      type: 'problem-setting.start', projectId, occurredAt: timestamp,
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const contest = executeContestCommand(started.value, {
      type: 'contest.create-instance',
      definitionId: 'noip',
      instance: { id: contestId, seasonStartYear: 2027, problemSettingProjectId: projectId },
      occurredAt: timestamp,
    });
    expect(contest.ok).toBe(true);
    if (!contest.ok) return;

    let state = contest.value;
    const province = executeRegionalCommand(state, {
      type: 'regional.create-province', id: 'starter-province', name: '示范省',
      commissionerName: '示范省特派员', occurredAt: timestamp,
    });
    expect(province.ok).toBe(true);
    if (!province.ok) return;
    const site = executeRegionalCommand(province.value, {
      type: 'regional.create-site', id: 'starter-site', provinceId: 'starter-province',
      cityId: 'starter-city', cityName: '示范市', hostSchoolName: '示范承办学校',
      supportedStages: ['noip'], operationalCapacity: 1200, networkReliability: 100,
      equipmentReliability: 100, occurredAt: timestamp,
    });
    expect(site.ok).toBe(true);
    if (!site.ok) return;
    const assignment = executeRegionalCommand(site.value, {
      type: 'regional.assign-site', assignmentId: 'starter-site-assignment',
      contestInstanceId: contestId, examSiteId: 'starter-site', expectedParticipants: 1000, allocatedCapacity: 1200,
      role: 'primary', occurredAt: timestamp,
    });
    expect(assignment.ok).toBe(true);
    if (!assignment.ok) return;
    state = assignment.value;
    for (const requirement of noipContestDefinition.resourceRequirements) {
      const pool = state.resources.pools.find((item) => item.kind === requirement.kind);
      expect(pool).toBeDefined();
      if (!pool) return;
      const reserved = executeResourceCommand(state, {
        type: 'resource.reserve-for-contest',
        reservationId: `${contestId}-${requirement.kind}`,
        resourcePoolId: pool.id,
        contestInstanceId: contestId,
        units: requirement.units,
        occurredAt: timestamp,
      });
      expect(reserved.ok).toBe(true);
      if (!reserved.ok) return;
      state = reserved.value;
    }

    for (const assignment of [
      { personnelId: 'personnel-coordinator', role: 'event-coordinator' as const },
      { personnelId: 'personnel-judge', role: 'judge' as const },
    ]) {
      const assigned = executeContestCommand(state, {
        type: 'contest.assign-personnel',
        contestInstanceId: contestId,
        personnelId: assignment.personnelId,
        role: assignment.role,
        units: 1,
        occurredAt: timestamp,
      });
      expect(assigned.ok).toBe(true);
      if (!assigned.ok) return;
      state = assigned.value;
    }

    const executor = createProblemSettingTaskExecutor(createContestTaskExecutor());
    const september = advanceMonth(state, '2026-12-07T00:02:00.000Z', executor);
    expect(september.ok).toBe(true);
    if (!september.ok) return;
    expect(september.value.time).toEqual({ year: 2027, month: 10 });

    const october = advanceMonth(september.value, '2026-12-07T00:03:00.000Z', executor);
    expect(october.ok).toBe(true);
    if (!october.ok) return;
    expect(october.value.time).toEqual({ year: 2027, month: 11 });
    expect(october.value.competition.problemSettingProjects[0]?.status).toBe('awaiting-verification');

    const verified = executeProblemSettingCommand(october.value, {
      type: 'problem-setting.verify',
      projectId,
      shouldVerify: true,
      occurredAt: '2026-12-07T00:04:00.000Z',
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    state = verified.value;

    const projectAfterVerification = state.competition.problemSettingProjects.find((item) => item.id === projectId);
    for (const defect of projectAfterVerification?.result?.defects.filter((item) => item.status === 'discovered') ?? []) {
      const corrected = executeProblemSettingCommand(state, {
        type: 'problem-setting.correct-defect',
        projectId,
        defectId: defect.id,
        occurredAt: '2026-12-07T00:05:00.000Z',
      });
      expect(corrected.ok).toBe(true);
      if (!corrected.ok) return;
      state = corrected.value;
    }
    expect(state.competition.problemSettingProjects.find((item) => item.id === projectId)?.status).toBe('ready');

    const november = advanceMonth(state, '2026-12-07T00:06:00.000Z', executor);
    expect(november.ok).toBe(true);
    if (!november.ok) return;
    expect(november.value.time).toEqual({ year: 2027, month: 12 });
    const report = november.value.contests.reports.find((item) => item.contestInstanceId === contestId);
    expect(report).toBeDefined();
    if (!report) return;

    const settled = executeContestFinancialSettlementCommand(november.value, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 20_000,
      directCosts: report.resourceUsage?.costBreakdown.total ?? 0,
      occurredAt: '2026-12-07T00:07:00.000Z',
    });
    expect(settled.ok).toBe(true);
    if (!settled.ok) return;
    expect(getContestBusinessFeedback(settled.value, report.id)?.finance.contestSettlement.status).toBe('settled');
    expect(isValidGameState(settled.value)).toBe(true);
    expect(createSaveFile(settled.value, '2026-12-07T00:08:00.000Z').ok).toBe(true);
  });

});
