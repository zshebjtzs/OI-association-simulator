import { describe, expect, it } from 'vitest';
import { executeContestFinancialSettlementCommand } from '../commands/contest-finance-command';
import { createContestTaskExecutor } from '../tasks/contest-task';
import { createProblemSettingTaskExecutor } from '../tasks/problem-setting-task';
import { executeContestCommand } from '../commands/contest-command';
import { executeResourceCommand } from '../commands/resource-command';
import { executeRegionalCommand } from '../commands/regional-command';
import { executePersonnelCommand } from '../commands/personnel-command';
import { createNewGame } from '../../domain/new-game';
import type { GameState } from '../../domain/game-state';
import { advanceMonth } from '../../domain/time/engine';
import { createProblemSettingProject, startProblemSettingProject, verifyProblemSettingProject } from '../../domain/competition/problem-setting/engine';
import type { ProblemSettingRules } from '../../domain/competition/problem-setting/types';
import { noipContestDefinition } from '../../../data/competitions/noip';
import { getContestBusinessFeedback, getContestBusinessFeedbackHistory } from './contest-query';
import { getExamSiteHostingHistory } from './regional-query';

const rules: ProblemSettingRules = {
  quality: {
    skillWeight: 0.7, stabilityWeight: 0.3, leaderInfluence: 0.5,
    durationBonusPerMonth: 0, maxDurationBonusMonths: 2, randomAmplitude: 0,
  },
  difficulty: { easy: 30, medium: 50, hard: 20, randomShift: 0 },
  defects: {
    probability: { data: 0, statement: 0, difficulty: 0, quality: 0 },
    severityWeights: { low: 0.5, medium: 0.3, high: 0.2 },
    stabilityMitigation: 0,
  },
  verification: {
    detectionProbability: { low: 1, medium: 1, high: 1 },
    verificationCostUnits: 2, correctionCostUnits: 1,
  },
};

const createState = (): GameState => {
  const result = createNewGame({
    id: 'business-feedback-test',
    createdAt: '2026-12-07T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '经营反馈测试协会',
    rngSeed: 20261207,
    initialFunds: 100_000,
    initialPersonnel: [{ id: 'setter-a', name: '命题人 A', problemSettingSkill: 85, stability: 90 }],
  });
  if (!result.ok) throw new Error('Test game creation failed.');
  return result.value;
};

const prepareContest = (reserveResources: boolean): GameState => {
  let state = createState();
  const project = createProblemSettingProject(state, {
    id: 'feedback-project',
    competitionId: 'noip',
    title: '经营反馈测试命题项目',
    teamMemberIds: ['setter-a'],
    leaderId: 'setter-a',
    durationMonths: 1,
    rules,
  }, '2026-12-07T00:01:00.000Z');
  if (!project.ok) throw new Error(project.error.message);
  const started = startProblemSettingProject(project.value, 'feedback-project', '2026-12-07T00:02:00.000Z');
  if (!started.ok) throw new Error(started.error.message);
  const created = executeContestCommand(started.value, {
    type: 'contest.create-instance',
    definitionId: 'noip',
    instance: {
      id: 'feedback-contest',
      seasonStartYear: 2027,
      problemSettingProjectId: 'feedback-project',
    },
    occurredAt: '2026-12-07T00:03:00.000Z',
  });
  if (!created.ok) throw new Error(created.error.message);
  state = created.value;
  const province = executeRegionalCommand(state, {
    type: 'regional.create-province', id: 'feedback-province', name: '反馈测试省',
    commissionerName: '反馈测试特派员', occurredAt: '2026-12-07T00:04:00.000Z',
  });
  if (!province.ok) throw new Error(province.error.message);
  const site = executeRegionalCommand(province.value, {
    type: 'regional.create-site', id: 'feedback-site', provinceId: 'feedback-province',
    cityId: 'feedback-city', cityName: '反馈测试市', hostSchoolName: '反馈测试考点',
    supportedStages: ['noip'], operationalCapacity: 1200, networkReliability: 100,
    equipmentReliability: 100, occurredAt: '2026-12-07T00:04:00.000Z',
  });
  if (!site.ok) throw new Error(site.error.message);
  const assignedSite = executeRegionalCommand(site.value, {
    type: 'regional.assign-site', assignmentId: 'feedback-assignment',
    contestInstanceId: 'feedback-contest', examSiteId: 'feedback-site',
    expectedParticipants: 1000, allocatedCapacity: 1200, role: 'primary', occurredAt: '2026-12-07T00:04:00.000Z',
  });
  if (!assignedSite.ok) throw new Error(assignedSite.error.message);
  state = assignedSite.value;

  if (reserveResources) {
    for (const requirement of noipContestDefinition.resourceRequirements) {
      const poolId = `feedback-${requirement.kind}`;
      const pool = executeResourceCommand(state, {
        type: 'resource.create-pool',
        id: poolId,
        kind: requirement.kind,
        name: `测试 ${requirement.kind} 资源池`,
        capacityUnits: requirement.units,
        occurredAt: '2026-12-07T00:05:00.000Z',
      });
      if (!pool.ok) throw new Error(pool.error.message);
      const reserved = executeResourceCommand(pool.value, {
        type: 'resource.reserve-for-contest',
        reservationId: `feedback-reservation-${requirement.kind}`,
        resourcePoolId: poolId,
        contestInstanceId: 'feedback-contest',
        units: requirement.units,
        occurredAt: '2026-12-07T00:05:00.000Z',
      });
      if (!reserved.ok) throw new Error(reserved.error.message);
      state = reserved.value;
    }
  }

  const roles = executePersonnelCommand(state, {
    type: 'personnel.set-contest-roles',
    personnelId: 'setter-a',
    roles: ['judge'],
    occurredAt: '2026-12-07T00:05:00.000Z',
  });
  if (!roles.ok) throw new Error(roles.error.message);
  const capacity = executePersonnelCommand(roles.value, {
    type: 'personnel.set-service-capacity',
    personnelId: 'setter-a',
    capacityUnits: 2,
    occurredAt: '2026-12-07T00:05:00.000Z',
  });
  if (!capacity.ok) throw new Error(capacity.error.message);
  const assigned = executeContestCommand(capacity.value, {
    type: 'contest.assign-personnel',
    contestInstanceId: 'feedback-contest',
    personnelId: 'setter-a',
    role: 'judge',
    units: 2,
    occurredAt: '2026-12-07T00:05:00.000Z',
  });
  if (!assigned.ok) throw new Error(assigned.error.message);
  state = assigned.value;

  const executor = createProblemSettingTaskExecutor(createContestTaskExecutor());
  for (const minute of [6, 7]) {
    const advanced = advanceMonth(state, `2026-12-07T00:${String(minute).padStart(2, '0')}:00.000Z`, executor);
    if (!advanced.ok) throw new Error(advanced.error.message);
    state = advanced.value;
  }
  const verified = verifyProblemSettingProject(state, 'feedback-project', true, '2026-12-07T00:08:00.000Z');
  if (!verified.ok) throw new Error(verified.error.message);
  return verified.value;
};

const executePreparedContest = (state: GameState): GameState => {
  const advanced = advanceMonth(
    state,
    '2026-12-07T00:09:00.000Z',
    createProblemSettingTaskExecutor(createContestTaskExecutor()),
  );
  if (!advanced.ok) throw new Error(advanced.error.message);
  return advanced.value;
};

describe('contest business feedback query', () => {
  it('combines quality, participation, resource, staffing, risk and long-term impact without collapsing them into one score', () => {
    const executed = executePreparedContest(prepareContest(true));
    const report = executed.contests.reports[0];
    expect(report).toBeDefined();
    if (!report) return;

    const feedback = getContestBusinessFeedback(executed, report.id);
    expect(feedback).toMatchObject({
      reportId: report.id,
      contestName: noipContestDefinition.name,
      outcome: 'completed',
      quality: { dimensions: expect.any(Array) },
      participation: {
        expected: noipContestDefinition.demandRules.expectedParticipants,
        actual: report.participation.registeredParticipants,
      },
      operations: {
        resourceCoverage: expect.arrayContaining([
          expect.objectContaining({ kind: 'personnel', requiredUnits: 2, reservedUnits: 2, shortfallUnits: 0 }),
          expect.objectContaining({ kind: 'equipment', requiredUnits: 1, reservedUnits: 1, shortfallUnits: 0 }),
          expect.objectContaining({ kind: 'venue', requiredUnits: 1, reservedUnits: 1, shortfallUnits: 0 }),
        ]),
        staffing: { assignmentCount: 1, personnelCount: 1, serviceUnits: 2, unitsByRole: { judge: 2 } },
        risk: { incidentCount: 0, totalImpact: 0 },
      },
      finance: {
        contestSettlement: { status: 'unsettled', netCashFlow: null },
        monthlyMaintenance: { status: 'maintained', totalDue: 0, paidAmount: 0, shortfall: 0, capacityFactor: 1 },
      },
    });
    expect(feedback?.signals.map((signal) => signal.code)).toContain('finance-pending');
    expect(feedback?.operations.staffing.unitsByRole.judge).toBe(2);
    expect(feedback?.quality).not.toHaveProperty('overallScore');
  });

  it('adds financial performance after settlement without mutating the original report or duplicating ledger entries', () => {
    const executed = executePreparedContest(prepareContest(true));
    const report = executed.contests.reports[0];
    expect(report).toBeDefined();
    if (!report) return;

    const directCosts = report.resourceUsage?.costBreakdown.total ?? 0;
    const settled = executeContestFinancialSettlementCommand(executed, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 20_000,
      directCosts,
      occurredAt: '2026-12-07T00:10:00.000Z',
    });
    expect(settled.ok).toBe(true);
    if (!settled.ok) return;

    const feedback = getContestBusinessFeedback(settled.value, report.id);
    expect(feedback?.finance.contestSettlement).toEqual({
      status: 'settled',
      revenue: 20_000,
      directCosts,
      netCashFlow: 20_000 - directCosts,
      settlementId: `contest-settlement:${report.id}`,
    });
    expect(getContestBusinessFeedback(executed, report.id)?.finance.contestSettlement.status).toBe('unsettled');
    expect(settled.value.finance.transactions.filter((item) => 'kind' in item && item.kind === 'contest-settlement')).toHaveLength(1);
    expect(feedback?.signals.map((signal) => signal.code)).toContain('financial-result');
  });

  it('surfaces resource shortfalls as an operational bottleneck when a contest is not held', () => {
    const executed = executePreparedContest(prepareContest(false));
    const report = executed.contests.reports[0];
    expect(report?.performance.status).toBe('not-held');
    if (!report) return;

    const feedback = getContestBusinessFeedback(executed, report.id);
    expect(feedback?.operations.resourceCoverage).toBeNull();
    expect(feedback?.signals.map((signal) => signal.code)).toContain('resource-shortfall');
    expect(feedback?.participation.actual).toBeNull();
  });

  it('returns newest-first history and supports filtering by contest definition', () => {
    const executed = executePreparedContest(prepareContest(true));
    const report = executed.contests.reports[0];
    expect(report).toBeDefined();
    if (!report) return;
    expect(getContestBusinessFeedbackHistory(executed, 'noip').map((item) => item.reportId)).toEqual([report.id]);
    expect(getContestBusinessFeedbackHistory(executed, 'unknown')).toEqual([]);
    expect(getContestBusinessFeedback(executed, 'missing-report')).toBeNull();
  });

  it('classifies site hosting history and aggregates preparation facts without treating not-held as hosted', () => {
    const completedState = executePreparedContest(prepareContest(true));
    const completedReport = completedState.contests.reports[0];
    const notHeldState = executePreparedContest(prepareContest(false));
    const notHeldReport = notHeldState.contests.reports[0];
    expect(completedReport).toBeDefined();
    expect(notHeldReport).toBeDefined();
    if (!completedReport || !notHeldReport) return;

    const degradedReport = {
      ...completedReport,
      id: 'feedback-degraded-report',
      generatedAt: '2026-12-08T00:10:00.000Z',
      performance: { ...completedReport.performance, status: 'degraded' as const },
    };
    const historicalNotHeldReport = {
      ...notHeldReport,
      id: 'feedback-not-held-report',
      generatedAt: '2026-12-09T00:10:00.000Z',
    };
    const historyState: GameState = {
      ...completedState,
      contests: {
        ...completedState.contests,
        reports: [completedReport, degradedReport, historicalNotHeldReport],
      },
    };

    const history = getExamSiteHostingHistory(historyState, 'feedback-site');
    expect(history.siteIdentity).toMatchObject({
      provinceId: 'feedback-province',
      cityId: 'feedback-city',
      hostSchoolName: '反馈测试考点',
    });
    expect(history.entries.map((entry) => entry.status)).toEqual(['not-held', 'degraded', 'completed']);
    expect(history.entries.every((entry) => entry.reportId.length > 0)).toBe(true);
    expect(history.entries.find((entry) => entry.status === 'not-held')).toMatchObject({
      hosted: false,
      expectedParticipants: 1000,
    });
    expect(history.summary).toMatchObject({
      reportCount: 3,
      hostedContestCount: 2,
      completedContestCount: 1,
      degradedContestCount: 1,
      notHeldContestCount: 1,
      anomalyContestCount: 2,
      plannedExpectedParticipants: 3000,
      hostedExpectedParticipants: 2000,
    });
    expect(history.summary.staffingCoverage.requiredUnits).toBeGreaterThanOrEqual(0);
    expect(history.summary.equipmentCoverage.requiredUnits).toBeGreaterThanOrEqual(0);
    expect(history.summary.venueCoverage.requiredUnits).toBeGreaterThanOrEqual(0);
    expect(getExamSiteHostingHistory(historyState, 'unknown-site')).toMatchObject({
      entries: [],
      siteIdentity: null,
      summary: { reportCount: 0, hostedContestCount: 0, anomalyContestCount: 0 },
    });
  });

  it('keeps site history unchanged when current site operations and partnerships change', () => {
    const executed = executePreparedContest(prepareContest(true));
    const before = getExamSiteHostingHistory(executed, 'feedback-site');
    const changed: GameState = {
      ...executed,
      resources: {
        ...executed.resources,
        regional: {
          ...executed.resources.regional,
          siteOperations: executed.resources.regional.siteOperations.map((operation) => ({
            ...operation,
            condition: 'restricted',
            availableCapacity: 0,
            updatedAt: '2026-12-08T00:11:00.000Z',
          })),
          partnerships: executed.resources.regional.partnerships.map((partnership) => ({
            ...partnership,
            status: 'paused',
            updatedAt: '2026-12-08T00:11:00.000Z',
          })),
        },
      },
    };
    expect(getExamSiteHostingHistory(changed, 'feedback-site')).toEqual(before);
  });
});
