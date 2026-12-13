import { describe, expect, it } from 'vitest';
import { createContestTaskExecutor } from '../../application/tasks/contest-task';
import { createProblemSettingTaskExecutor } from '../../application/tasks/problem-setting-task';
import { executeContestCommand } from '../../application/commands/contest-command';
import { executePersonnelCommand } from '../../application/commands/personnel-command';
import { executeContestFinancialSettlementCommand } from '../../application/commands/contest-finance-command';
import { executeResourceCommand } from '../../application/commands/resource-command';
import { executeRegionalCommand } from '../../application/commands/regional-command';
import { getContestSitePlan } from '../resources/regional-engine';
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
import { createSaveFile, deserializeSaveFile, isValidGameState, serializeSaveFile } from '../../persistence/save-file';
import { calculateContestResourceUsage, executeContestInstance } from './engine';
import { isValidContestDefinition, isValidContestState } from './validation';
import { isValidResourceState } from '../resources/validation';
import { calculateCashBalance } from '../finance/ledger';
import { registerParticipant, registerParticipantForContest } from '../participants/engine';
import { getContestRegistrationOverview } from '../../application/queries/participant-query';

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

const createContest = (state: GameState, reserveResources = true): GameState => {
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
  const province = executeRegionalCommand(result.value, {
    type: 'regional.create-province',
    id: 'test-province',
    name: '测试省',
    commissionerName: '测试省特派员',
    occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!province.ok) throw new Error(province.error.message);
  const site = executeRegionalCommand(province.value, {
    type: 'regional.create-site',
    id: 'test-noip-site',
    provinceId: 'test-province',
    cityId: 'test-city',
    cityName: '测试市',
    hostSchoolName: '测试承办学校',
    supportedStages: ['noip'],
    operationalCapacity: 1200,
    networkReliability: 100,
    equipmentReliability: 100,
    occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!site.ok) throw new Error(site.error.message);
  const assignment = executeRegionalCommand(site.value, {
    type: 'regional.assign-site',
    assignmentId: 'test-noip-assignment',
    contestInstanceId: 'noip-2027',
    examSiteId: 'test-noip-site',
    expectedParticipants: 1000,
    allocatedCapacity: 1200,
    role: 'primary',
    occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!assignment.ok) throw new Error(assignment.error.message);
  if (!reserveResources) return assignment.value;

  let next = assignment.value;
  for (const requirement of noipContestDefinition.resourceRequirements) {
    const poolId = `noip-${requirement.kind}-pool`;
    const created = executeResourceCommand(next, {
      type: 'resource.create-pool',
      id: poolId,
      kind: requirement.kind,
      name: `NOIP ${requirement.kind} capacity`,
      capacityUnits: requirement.units,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    if (!created.ok) throw new Error(created.error.message);
    const reserved = executeResourceCommand(created.value, {
      type: 'resource.reserve-for-contest',
      reservationId: `noip-${requirement.kind}-reservation`,
      resourcePoolId: poolId,
      contestInstanceId: 'noip-2027',
      units: requirement.units,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    if (!reserved.ok) throw new Error(reserved.error.message);
    next = reserved.value;
  }
  return next;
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

const prepareNoip = (shouldVerify = true, projectRules = rules, reserveResources = true): GameState => {
  let state = createContest(startProblemSetting(createProblemSetting(createState(), 1, projectRules)), reserveResources);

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

  it('blocks execution without a sufficient provincial site plan before consuming RNG', () => {
    const prepared = prepareNoip();
    const removed = executeRegionalCommand(prepared, {
      type: 'regional.remove-site-assignment',
      contestInstanceId: 'noip-2027',
      examSiteId: 'test-noip-site',
      occurredAt: '2027-11-01T00:00:00.000Z',
    });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    const rngBefore = removed.value.rng;
    const executed = executeContestInstance(
      removed.value,
      'noip-2027',
      noipContestDefinition,
      '2027-11-15T00:00:00.000Z',
    );
    expect(executed.ok).toBe(true);
    if (!executed.ok) return;
    const report = executed.value.contests.reports.find((item) => item.contestInstanceId === 'noip-2027');
    expect(report?.performance).toMatchObject({ status: 'not-held', issueCodes: ['exam-sites-not-ready'] });
    expect(report?.notes.some((note) => note.text.includes('尚未分配考点'))).toBe(true);
    expect(executed.value.rng).toEqual(rngBefore);
  });

  it('calculates resource usage and costs while treating staffing as the personnel cost basis', () => {
    const usage = calculateContestResourceUsage(
      800,
      { personnel: 6, equipment: 2, venue: 3 },
      [{ personnelId: 'judge-a', examSiteId: null, role: 'judge', units: 4, assignedAt: '2026-12-06T01:00:00.000Z' }],
      {
        fixedCost: 100,
        costPerParticipant: 2,
        personnelServiceCostPerUnit: 10,
        equipmentReservationCostPerUnit: 5,
        venueReservationCostPerUnit: 20,
      },
    );
    expect(usage).toEqual({
      source: 'simulated',
      participants: 800,
      reservationUnits: { personnel: 6, equipment: 2, venue: 3 },
      staffingServiceUnits: 4,
      costBreakdown: { fixed: 100, participation: 1600, personnel: 40, equipment: 10, venue: 60, total: 1810 },
    });
  });

  it('validates unique positive resource requirements and freezes them in the contest definition snapshot', () => {
    const state = createContest(startProblemSetting(createProblemSetting(createState())), false);
    expect(state.contests.instances[0]?.definitionSnapshot.resourceRequirements)
      .toEqual(noipContestDefinition.resourceRequirements);
    expect(state.contests.instances[0]?.definitionSnapshot.resourceRequirements)
      .not.toBe(noipContestDefinition.resourceRequirements);
    expect(state.contests.instances[0]?.definitionSnapshot.resourceRequirements[0])
      .not.toBe(noipContestDefinition.resourceRequirements[0]);

    expect(isValidContestDefinition({
      ...noipContestDefinition,
      resourceRequirements: [
        ...noipContestDefinition.resourceRequirements,
        { kind: 'venue', units: 1 },
      ],
    })).toBe(false);
    expect(isValidContestDefinition({
      ...noipContestDefinition,
      resourceRequirements: [{ kind: 'venue', units: 0 }],
    })).toBe(false);
  });

  it('accepts resource demand split across multiple pools of the same category', () => {
    let state = createContest(startProblemSetting(createProblemSetting(createState())), false);
    const allocations = [
      { id: 'staff-a', kind: 'personnel' as const, capacity: 1, units: 1 },
      { id: 'staff-b', kind: 'personnel' as const, capacity: 1, units: 1 },
      { id: 'equipment-a', kind: 'equipment' as const, capacity: 1, units: 1 },
      { id: 'venue-a', kind: 'venue' as const, capacity: 1, units: 1 },
    ];
    for (const allocation of allocations) {
      const created = executeResourceCommand(state, {
        type: 'resource.create-pool',
        id: allocation.id,
        kind: allocation.kind,
        name: allocation.id,
        capacityUnits: allocation.capacity,
        occurredAt: '2026-12-06T01:03:00.000Z',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const reserved = executeResourceCommand(created.value, {
        type: 'resource.reserve-for-contest',
        reservationId: `reservation-${allocation.id}`,
        resourcePoolId: allocation.id,
        contestInstanceId: 'noip-2027',
        units: allocation.units,
        occurredAt: '2026-12-06T01:03:00.000Z',
      });
      expect(reserved.ok).toBe(true);
      if (!reserved.ok) return;
      state = reserved.value;
    }

    const prepared = advance(advance(state, 3), 4);
    const verified = verifyProblemSettingProject(
      prepared,
      'noip-problem-set-2027',
      true,
      '2026-12-06T01:05:00.000Z',
    );
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    const result = advance(verified.value, 6);
    expect(result.contests.reports[0]?.performance.status).toBe('completed');
    expect(result.contests.reports[0]?.performance.issueCodes).not.toContain('resources-not-ready');
  });

  it('records resource shortfalls as a not-held business result and releases partial reservations', () => {
    const state = createContest(startProblemSetting(createProblemSetting(createState())), false);
    const pool = executeResourceCommand(state, {
      type: 'resource.create-pool',
      id: 'partial-staff',
      kind: 'personnel',
      name: '部分人员容量',
      capacityUnits: 1,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(pool.ok).toBe(true);
    if (!pool.ok) return;
    const reserved = executeResourceCommand(pool.value, {
      type: 'resource.reserve-for-contest',
      reservationId: 'partial-staff-reservation',
      resourcePoolId: 'partial-staff',
      contestInstanceId: 'noip-2027',
      units: 1,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) return;

    const released = executeResourceCommand(reserved.value, {
      type: 'resource.release-reservation',
      reservationId: 'partial-staff-reservation',
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(released.ok).toBe(true);
    if (!released.ok) return;

    const activePool = executeResourceCommand(released.value, {
      type: 'resource.create-pool',
      id: 'active-staff',
      kind: 'personnel',
      name: '仍然有效的人员容量',
      capacityUnits: 1,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(activePool.ok).toBe(true);
    if (!activePool.ok) return;
    const activeReservation = executeResourceCommand(activePool.value, {
      type: 'resource.reserve-for-contest',
      reservationId: 'active-staff-reservation',
      resourcePoolId: 'active-staff',
      contestInstanceId: 'noip-2027',
      units: 1,
      occurredAt: '2026-12-06T01:03:00.000Z',
    });
    expect(activeReservation.ok).toBe(true);
    if (!activeReservation.ok) return;

    const prepared = advance(advance(activeReservation.value, 3), 4);
    const verified = verifyProblemSettingProject(
      prepared,
      'noip-problem-set-2027',
      true,
      '2026-12-06T01:05:00.000Z',
    );
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    const result = advance(verified.value, 6);
    const report = result.contests.reports[0];
    expect(report?.performance).toMatchObject({
      status: 'not-held',
      issueCodes: ['resources-not-ready'],
    });
    expect(report?.qualityAssessment).toBeNull();
    expect(report?.experienceImpact).toBeNull();
    expect(report?.notes).toEqual(expect.arrayContaining([
      { kind: 'fact', text: '赛事资源检查：人员需求 2 单位，已预留 1 单位，缺口 1 单位。' },
      { kind: 'fact', text: '赛事资源检查：设备需求 1 单位，已预留 0 单位，缺口 1 单位。' },
      { kind: 'fact', text: '赛事资源检查：场地需求 1 单位，已预留 0 单位，缺口 1 单位。' },
    ]));
    expect(result.resources.reservations).toHaveLength(2);
    expect(result.resources.reservations.every((item) => item.status === 'released')).toBe(true);
    expect(result.organization.experienceHistory).toHaveLength(0);
    expect(result.organization.cooperationOpportunities).toHaveLength(0);
    expect(isValidContestState(result.contests)).toBe(true);
    expect(isValidResourceState(result.resources, result.contests, result.organization, result.time)).toBe(true);
    expect(isValidGameState(result)).toBe(true);
    expect(createSaveFile(result, '2026-12-06T01:07:00.000Z').ok).toBe(true);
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
    expect(report?.resourceUsage).toMatchObject({
      source: 'simulated',
      participants: report?.participation.registeredParticipants,
      reservationUnits: { personnel: 2, equipment: 1, venue: 1 },
      staffingServiceUnits: 0,
      costBreakdown: { total: 0 },
    });
    expect(report?.qualityAssessment?.dimensions.map((item) => item.id)).toEqual([
      'problem-setting-quality',
      'verification-status',
      'defect-exposure',
    ]);
    expect(report?.experienceImpact).toMatchObject({
      units: 16,
      scale: 3,
      complexity: 0.45,
      outcomeMultiplier: 1,
    });
    expect(report?.riskAssessment).toMatchObject({
      applicableExperienceUnits: 0,
      experienceRiskMultiplier: 1,
    });
    expect(report?.longTermImpacts).toContainEqual(expect.objectContaining({
      category: 'organizational-experience',
      value: report?.experienceImpact?.units,
    }));
    expect(report?.externalImpact).not.toBeNull();
    expect(report?.longTermImpacts).toContainEqual(expect.objectContaining({
      category: 'external-recognition', value: report?.externalImpact?.recognitionValue,
    }));
    expect(result.organization.externalRecognitionHistory).toHaveLength(1);
    expect(result.organization.externalRecognitionHistory[0]).toMatchObject({
      contestInstanceId: 'noip-2027', reportId: report?.id, outcome: 'completed', value: report?.externalImpact?.recognitionValue,
    });
    expect(result.organization.cooperationOpportunities).toHaveLength(report?.externalImpact?.opportunityGenerated ? 1 : 0);

    const save = createSaveFile(result, '2026-12-06T01:07:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });
  });

  it('fulfills every reserved resource category when a contest completes', () => {
    const prepared = prepareNoip();
    expect(prepared.resources.reservations).toHaveLength(3);

    const result = advance(prepared, 6);
    expect(result.resources.reservations).toHaveLength(3);
    expect(result.resources.reservations.every((item) => item.status === 'fulfilled')).toBe(true);
    expect(createSaveFile(result, '2026-12-06T01:07:00.000Z').ok).toBe(true);
  });

  it('fulfills reservations on degraded outcomes and releases them for not-held outcomes', () => {
    const prepared = prepareNoip(false, rules);
    const result = advance(prepared, 6);
    expect(result.contests.reports[0]?.performance.status).toBe('degraded');
    expect(result.resources.reservations.every((item) => item.status === 'fulfilled')).toBe(true);

    const notReady = createContest(startProblemSetting(createProblemSetting(createState(), 2)), true);
    const notHeld = advance(advance(advance(notReady, 3), 4), 5);
    expect(notHeld.contests.reports[0]?.performance.status).toBe('not-held');
    expect(notHeld.resources.reservations.every((item) => item.status === 'released')).toBe(true);
    expect(createSaveFile(notHeld, '2026-12-06T01:06:00.000Z').ok).toBe(true);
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
    expect(result.organization.experienceUnits).toBe(0);
    expect(result.organization.experienceHistory).toEqual([]);
    expect(report?.experienceImpact).toBeNull();
    expect(report?.participation).toMatchObject({ source: 'simulated', expectedDemand: 1000, minimumDemand: 800, maximumDemand: 1200, registeredParticipants: null });
    expect(report?.riskAssessment).toBeNull();
    expect(report?.externalImpact).toMatchObject({ recognitionValue: -2, opportunityGenerated: false });
    expect(result.organization.externalRecognitionHistory).toMatchObject([{ outcome: 'not-held', value: -2, qualityScore: null }]);
    expect(result.organization.cooperationOpportunities).toEqual([]);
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
    const prepared = prepareNoip(false, rulesWithLatentDefect);
    const instance = prepared.contests.instances[0]!;
    const riskRules = {
      ...instance.definitionSnapshot.riskRules,
      probabilityBySeverity: { low: 0, medium: 0, high: 0 },
    };
    const noIncidentState = {
      ...prepared,
      contests: {
        ...prepared.contests,
        instances: prepared.contests.instances.map((item) => item.id === instance.id
          ? { ...item, definitionSnapshot: { ...item.definitionSnapshot, riskRules } }
          : item),
      },
    };
    const result = advance(noIncidentState, 6);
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

  it('freezes demand rules and records a bounded, deterministic registration count', () => {
    const scheduled = createContest(startProblemSetting(createProblemSetting(createState())), false);
    const instance = scheduled.contests.instances[0]!;
    expect(instance.definitionSnapshot.demandRules).toEqual({ expectedParticipants: 1000, maxDeviation: 200 });
    expect(instance.definitionSnapshot.demandRules).not.toBe(noipContestDefinition.demandRules);

    const first = advance(prepareNoip(), 6);
    const second = advance(prepareNoip(), 6);
    const participation = first.contests.reports[0]?.participation;
    expect(participation).toMatchObject({ source: 'simulated', expectedDemand: 1000, minimumDemand: 800, maximumDemand: 1200 });
    expect(participation?.registeredParticipants).toBeGreaterThanOrEqual(800);
    expect(participation?.registeredParticipants).toBeLessThanOrEqual(1200);
    expect(participation?.registeredParticipants).toBe(second.contests.reports[0]?.participation.registeredParticipants);
    expect(first.rng).toEqual(second.rng);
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

  it('records sampled incidents and awards traceable organization experience', () => {
    const defectRules: ProblemSettingRules = {
      ...rules,
      defects: { ...rules.defects, probability: { data: 1, statement: 0, difficulty: 0, quality: 0 } },
    };
    const prepared = prepareNoip(false, defectRules);
    const instance = prepared.contests.instances[0]!;
    const riskRules = {
      ...instance.definitionSnapshot.riskRules,
      probabilityBySeverity: { low: 1, medium: 1, high: 1 },
      skippedMultiplier: 1,
    };
    const configured = {
      ...prepared,
      contests: {
        ...prepared.contests,
        instances: prepared.contests.instances.map((item) => item.id === instance.id
          ? { ...item, definitionSnapshot: { ...item.definitionSnapshot, riskRules } }
          : item),
      },
    };
    const result = advance(configured, 6);
    const report = result.contests.reports[0];
    expect(report?.riskAssessment?.potentialDefectCount).toBe(1);
    expect(report?.riskAssessment?.actualIncidents).toHaveLength(1);
    expect(report?.performance.status).toBe('degraded');
    expect(report?.performance.issueCodes).toContain('risk-incidents-present');
    expect(report?.experienceImpact?.units).toBeGreaterThan(0);
    expect(result.organization.experienceUnits).toBe(report?.experienceImpact?.units);
    expect(result.organization.experienceHistory).toMatchObject([{
      contestInstanceId: 'noip-2027',
      definitionId: 'noip',
      reportId: 'contest-report:noip-2027',
      outcome: 'degraded',
    }]);
    expect(report?.longTermImpacts).toContainEqual(expect.objectContaining({
      category: 'organizational-experience',
      value: report?.experienceImpact?.units,
    }));
    expect(createSaveFile(result, '2026-12-06T01:07:00.000Z').ok).toBe(true);
  });

  it('distinguishes a latent risk from an actual incident and applies verification mitigation', () => {
    const defectRules: ProblemSettingRules = {
      ...rules,
      defects: { ...rules.defects, probability: { data: 1, statement: 0, difficulty: 0, quality: 0 } },
      verification: { ...rules.verification, detectionProbability: { low: 0, medium: 0, high: 0 } },
    };
    const prepared = prepareNoip(true, defectRules);
    const instance = prepared.contests.instances[0]!;
    const riskRules = {
      ...instance.definitionSnapshot.riskRules,
      probabilityBySeverity: { low: 1, medium: 1, high: 1 },
      verifiedMultiplier: 0,
    };
    const configured = {
      ...prepared,
      contests: {
        ...prepared.contests,
        instances: prepared.contests.instances.map((item) => item.id === instance.id
          ? { ...item, definitionSnapshot: { ...item.definitionSnapshot, riskRules } }
          : item),
      },
    };
    const result = advance(configured, 6);
    const report = result.contests.reports[0];
    expect(report?.problemSettingSnapshot?.defects[0]?.status).toBe('latent');
    expect(report?.riskAssessment?.evaluations[0]).toMatchObject({
      sourceStatus: 'latent', probability: 0, outcome: 'not-occurred',
    });
    expect(report?.riskAssessment?.actualIncidents).toHaveLength(0);
    expect(report?.performance.status).toBe('completed');
    expect(report?.performance.issueCodes).toContain('latent-defects-present');
    expect(result.organization.experienceUnits).toBe(report?.experienceImpact?.units);
  });


  it('migrates completed version four contests without inventing past experience or risk outcomes', () => {
    const executed = advance(prepareNoip(), 6);
    const legacyInstances = executed.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      return {
      ...legacyInstance,
      definitionSnapshot: {
        id: instance.definitionSnapshot.id,
        name: instance.definitionSnapshot.name,
        calendarEntryId: instance.definitionSnapshot.calendarEntryId,
        evaluationDimensions: instance.definitionSnapshot.evaluationDimensions,
      },
    };
    });
    const legacyReports = executed.contests.reports.map((report) => ({
      id: report.id,
      contestInstanceId: report.contestInstanceId,
      definitionId: report.definitionId,
      generatedAt: report.generatedAt,
      problemSettingProjectId: report.problemSettingProjectId,
      problemSettingStatus: report.problemSettingStatus,
      problemSettingSnapshot: report.problemSettingSnapshot,
      performance: report.performance,
      qualityAssessment: report.qualityAssessment,
      longTermImpacts: [],
      notes: report.notes,
    }));
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = executed;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyState = {
      ...legacyGameState,
      organization: { personnel: executed.organization.personnel },
      contests: { instances: legacyInstances, reports: legacyReports },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 4,
      savedAt: '2026-12-06T01:08:00.000Z',
      gameState: legacyState,
    }));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.experienceUnits).toBe(0);
    expect(migrated.value.gameState.organization.experienceHistory).toEqual([]);
    expect(migrated.value.gameState.contests.reports[0]).toMatchObject({
      participation: { source: 'historical-unavailable', registeredParticipants: null },
      riskAssessment: null,
      experienceImpact: null,
      longTermImpacts: [],
    });
    expect(migrated.value.gameState.contests.instances[0]?.definitionSnapshot.riskRules).toBeDefined();
  });


  it('applies only prior experience from the same contest definition to later risk', () => {
    const firstRun = advance(prepareNoip(), 6);
    const originalInstance = firstRun.contests.instances[0]!;
    const originalProject = firstRun.competition.problemSettingProjects[0]!;
    if (!originalProject.result) throw new Error('Expected a ready problem-setting result.');
    const nextProjectId = 'noip-problem-set-2028';
    const nextProject = {
      ...originalProject,
      id: nextProjectId,
      result: {
        ...originalProject.result,
        defects: [{ id: 'latent-medium', type: 'data' as const, severity: 'medium' as const, status: 'latent' as const }],
      },
    };
    const nextInstance = {
      ...originalInstance,
      id: 'noip-2028',
      seasonId: '2028-2029',
      seasonStartYear: 2028,
      scheduledAt: { year: 2028, month: 11 },
      problemSettingProjectId: nextProjectId,
      definitionSnapshot: { ...originalInstance.definitionSnapshot, resourceRequirements: [] },
      status: 'planned' as const,
      resultReportId: null,
    };
    const nextState: GameState = {
      ...firstRun,
      time: { year: 2028, month: 11 },
      competition: { problemSettingProjects: [...firstRun.competition.problemSettingProjects, nextProject] },
      contests: { ...firstRun.contests, instances: [...firstRun.contests.instances, nextInstance] },
    };
    const nextAssignment = executeRegionalCommand(nextState, {
      type: 'regional.assign-site', assignmentId: 'test-noip-2028-assignment',
      contestInstanceId: nextInstance.id, examSiteId: 'test-noip-site',
      expectedParticipants: 1000,
      allocatedCapacity: 1200, role: 'primary', occurredAt: '2028-10-01T00:00:00.000Z',
    });
    expect(nextAssignment.ok).toBe(true);
    if (!nextAssignment.ok) return;
    expect(getContestSitePlan(nextAssignment.value, nextInstance.id)).toMatchObject({ sufficient: true, allocatedCapacity: 1200, requiredCapacity: 1200 });
    const result = executeContestInstance(
      nextAssignment.value, nextInstance.id, noipContestDefinition, '2028-11-15T00:00:00.000Z',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const assessment = result.value.contests.reports.at(-1)?.riskAssessment;
    expect(assessment).toMatchObject({ applicableExperienceUnits: 16, experienceRiskMultiplier: 0.92 });
    expect(assessment?.evaluations[0]?.probability).toBeCloseTo(0.2 * 0.65 * 0.92);

    const unrelatedExperienceState: GameState = {
      ...nextAssignment.value,
      organization: {
        ...nextAssignment.value.organization,
        experienceHistory: nextAssignment.value.organization.experienceHistory.map((record) => ({ ...record, definitionId: 'csp-s' })),
      },
    };
    const unrelated = executeContestInstance(
      unrelatedExperienceState, nextInstance.id, noipContestDefinition, '2028-11-15T00:00:00.000Z',
    );
    expect(unrelated.ok).toBe(true);
    if (!unrelated.ok) return;
    expect(unrelated.value.contests.reports.at(-1)?.riskAssessment).toMatchObject({
      applicableExperienceUnits: 0, experienceRiskMultiplier: 1,
    });
  });

  it('caps experience-based risk reduction and keeps the current award out of its own calculation', () => {
    const prepared = prepareNoip();
    const originalInstance = prepared.contests.instances[0]!;
    const originalProject = prepared.competition.problemSettingProjects[0]!;
    if (!originalProject.result) throw new Error('Expected a ready problem-setting result.');
    const instance = { ...originalInstance, scheduledAt: { ...prepared.time } };
    const project = {
      ...originalProject,
      result: {
        ...originalProject.result,
        defects: [{ id: 'latent-high', type: 'data' as const, severity: 'high' as const, status: 'latent' as const }],
      },
    };
    const highExperience: GameState = {
      ...prepared,
      competition: { problemSettingProjects: [project] },
      contests: { ...prepared.contests, instances: [instance] },
      organization: {
        ...prepared.organization,
        experienceUnits: 1000,
        experienceHistory: [{
          id: 'prior-noip-experience', contestInstanceId: 'prior-noip', definitionId: 'noip',
          reportId: 'prior-report', awardedAt: '2027-10-01T00:00:00.000Z', units: 1000,
          qualityScore: 80, scale: 3, complexity: 0.45, outcome: 'completed' as const,
        }],
      },
    };
    const result = executeContestInstance(
      highExperience, instance.id, noipContestDefinition, '2027-11-15T00:00:00.000Z',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const report = result.value.contests.reports.at(-1);
    expect(report?.riskAssessment).toMatchObject({ applicableExperienceUnits: 1000, experienceRiskMultiplier: 0.75 });
    expect(report?.experienceImpact?.units).toBeGreaterThan(0);
    expect(result.value.organization.experienceUnits).toBe(1000 + report!.experienceImpact!.units);
  });

  it('migrates version five contest reports without changing historical risk outcomes', () => {
    const executed = advance(prepareNoip(), 6);
    const legacyInstances = executed.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { externalImpactRules, resourceRequirements, demandRules, operatingCostRules, ...legacyDefinition } = instance.definitionSnapshot;
      const { riskReductionPerUnit, maxRiskReduction, ...experienceRules } = legacyDefinition.experienceRules;
      void externalImpactRules;
      void resourceRequirements;
      void demandRules;
      void operatingCostRules;
      void riskReductionPerUnit;
      void maxRiskReduction;
      return { ...legacyInstance, definitionSnapshot: { ...legacyDefinition, experienceRules } };
    });
    const legacyReports = executed.contests.reports.map((report) => {
      const { externalImpact, financialSettlementId, participation, resourceUsage, siteReadinessSnapshot, ...legacyReport } = report;
      void externalImpact;
      void financialSettlementId;
      void participation;
      void resourceUsage;
      void siteReadinessSnapshot;
      const longTermImpacts = report.longTermImpacts.filter((impact) => impact.category === 'organizational-experience');
      if (report.riskAssessment === null) return { ...legacyReport, longTermImpacts };
      const { applicableExperienceUnits, experienceRiskMultiplier, ...riskAssessment } = report.riskAssessment;
      void applicableExperienceUnits;
      void experienceRiskMultiplier;
      return { ...legacyReport, longTermImpacts, riskAssessment };
    });
    const legacyHistory = executed.organization.experienceHistory.map((record) => {
      const { definitionId, ...legacyRecord } = record;
      void definitionId;
      return legacyRecord;
    });
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = executed;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacySave = {
      schemaVersion: 5,
      savedAt: '2026-12-06T01:08:00.000Z',
      gameState: {
        ...legacyGameState,
        organization: { personnel: executed.organization.personnel, experienceUnits: executed.organization.experienceUnits, experienceHistory: legacyHistory },
        contests: { instances: legacyInstances, reports: legacyReports },
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify(legacySave));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.experienceHistory[0]?.definitionId).toBe('noip');
    expect(migrated.value.gameState.contests.reports[0]?.riskAssessment).toMatchObject({
      applicableExperienceUnits: 0, experienceRiskMultiplier: 1,
    });
    expect(migrated.value.gameState.contests.reports[0]?.riskAssessment?.evaluations)
      .toEqual(legacyReports[0]?.riskAssessment?.evaluations);
  });



  it('settles contest revenue and direct costs atomically and links the ledger entry to the report', () => {
    const executed = advance(prepareNoip(), 6);
    const funded: GameState = {
      ...executed,
      finance: { openingBalance: 1000, transactions: [] },
    };
    const report = funded.contests.reports[0]!;
    const settled = executeContestFinancialSettlementCommand(funded, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 400,
      directCosts: 250,
      occurredAt: '2026-12-06T01:07:00.000Z',
    });

    expect(settled.ok).toBe(true);
    if (!settled.ok) return;
    expect(calculateCashBalance(settled.value.finance)).toBe(1150);
    expect(settled.value.finance.transactions).toEqual([{
      kind: 'contest-settlement',
      id: `contest-settlement:${report.id}`,
      contestInstanceId: 'noip-2027',
      reportId: report.id,
      revenue: 400,
      directCosts: 250,
      occurredAt: '2026-12-06T01:07:00.000Z',
    }]);
    expect(settled.value.contests.reports[0]).toMatchObject({
      financialSettlementId: `contest-settlement:${report.id}`,
      notes: expect.arrayContaining([
        { kind: 'fact', text: '赛事实际收入为 400，直接支出为 250。' },
        { kind: 'assessment', text: '本场赛事净现金流为 +150。' },
      ]),
    });

    const save = createSaveFile(settled.value, '2026-12-06T01:08:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });

    expect(executeContestFinancialSettlementCommand(settled.value, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 500,
      directCosts: 100,
      occurredAt: '2026-12-06T01:09:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'settlement-already-recorded' } });
  });

  it('requires the financial settlement to include the calculated resource operating cost', () => {
    const executed = advance(prepareNoip(), 6);
    const originalReport = executed.contests.reports[0]!;
    const costRules = {
      fixedCost: 100,
      costPerParticipant: 0,
      personnelServiceCostPerUnit: 0,
      equipmentReservationCostPerUnit: 0,
      venueReservationCostPerUnit: 0,
    };
    const usage = calculateContestResourceUsage(
      originalReport.participation.registeredParticipants ?? 0,
      { personnel: 2, equipment: 1, venue: 1 },
      [],
      costRules,
    );
    const withCalculatedCost: GameState = {
      ...executed,
      finance: { openingBalance: 1000, transactions: [] },
      contests: {
        ...executed.contests,
        instances: executed.contests.instances.map((instance) => ({
          ...instance,
          definitionSnapshot: { ...instance.definitionSnapshot, operatingCostRules: costRules },
        })),
        reports: executed.contests.reports.map((report) => ({ ...report, resourceUsage: usage })),
      },
    };
    const settlement = executeContestFinancialSettlementCommand(withCalculatedCost, {
      type: 'contest.settle-finances',
      reportId: originalReport.id,
      revenue: 0,
      directCosts: 99,
      occurredAt: '2026-12-06T01:07:00.000Z',
    });
    expect(settlement).toMatchObject({ ok: false, error: { code: 'invalid-settlement' } });
  });

  it('rejects insufficient funds and invalid timestamps without partially changing state', () => {
    const executed = advance(prepareNoip(), 6);
    const funded: GameState = {
      ...executed,
      finance: { openingBalance: 100, transactions: [] },
    };
    const report = funded.contests.reports[0]!;
    const insufficient = executeContestFinancialSettlementCommand(funded, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 10,
      directCosts: 111,
      occurredAt: '2026-12-06T01:07:00.000Z',
    });
    expect(insufficient).toMatchObject({ ok: false, error: { code: 'insufficient-funds' } });
    expect(funded.finance.transactions).toEqual([]);
    expect(funded.contests.reports[0]?.financialSettlementId).toBeNull();

    expect(executeContestFinancialSettlementCommand(funded, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 10,
      directCosts: 0,
      occurredAt: '2026-12-06T01:05:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-timestamp' } });
    expect(executeContestFinancialSettlementCommand(funded, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 0,
      directCosts: 0,
      occurredAt: '2026-12-06T01:07:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-settlement' } });
  });

  it('allows a not-held contest to record unavoidable direct costs without inventing revenue', () => {
    let state = createContest(startProblemSetting(createProblemSetting(createState(), 2)));
    state = advance(state, 3);
    state = advance(state, 4);
    state = advance(state, 5);
    const funded: GameState = {
      ...state,
      finance: { openingBalance: 300, transactions: [] },
    };
    const report = funded.contests.reports[0]!;
    expect(report.performance.status).toBe('not-held');
    expect(report.participation.registeredParticipants).toBeNull();
    expect(report.resourceUsage).toBeNull();
    const settled = executeContestFinancialSettlementCommand(funded, {
      type: 'contest.settle-finances',
      reportId: report.id,
      revenue: 0,
      directCosts: 120,
      occurredAt: '2026-12-06T01:06:00.000Z',
    });
    expect(settled.ok).toBe(true);
    if (!settled.ok) return;
    expect(calculateCashBalance(settled.value.finance)).toBe(180);
    expect(settled.value.contests.reports[0]?.financialSettlementId).toBe(`contest-settlement:${report.id}`);
  });

  it('migrates v12 contest snapshots with empty resource requirements instead of inferring historical demand', () => {
    const scheduled = createContest(startProblemSetting(createProblemSetting(createState())), false);
    const legacyInstances = scheduled.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { resourceRequirements, demandRules, operatingCostRules, ...legacyDefinition } = instance.definitionSnapshot;
      void resourceRequirements;
      void demandRules;
      void operatingCostRules;
      return { ...legacyInstance, definitionSnapshot: legacyDefinition };
    });
    const { capacityOverrides, personnelSupplyMode, maintenanceAssessments, regional, siteAllocations, siteAllocationHistory, ...legacyResourceBase } = scheduled.resources;
    const legacyResources = { ...legacyResourceBase, reservations: legacyResourceBase.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => { void _examSiteId; return reservation; }) };
    void capacityOverrides;
    void personnelSupplyMode;
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = scheduled.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const { tutorial, participants, nationalTeam, ...scheduledWithoutTutorial } = scheduled;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacySave = {
      schemaVersion: 12,
      savedAt: '2026-12-06T01:04:00.000Z',
      gameState: {
        ...scheduledWithoutTutorial,
        organization: legacyOrganization,
        resources: legacyResources,
        contests: { ...scheduled.contests, instances: legacyInstances as never },
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify(legacySave));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.contests.instances[0]?.definitionSnapshot.resourceRequirements).toEqual([]);
  });

  it('migrates version ten reports without inventing historical contest settlements', () => {
    const executed = advance(prepareNoip(), 6);
    const { financialSettlementId, participation, resourceUsage, siteReadinessSnapshot, ...legacyReport } = executed.contests.reports[0]!;
    void financialSettlementId;
    void participation;
    void resourceUsage;
    void siteReadinessSnapshot;
    const legacyInstances = executed.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { resourceRequirements, demandRules, operatingCostRules, ...legacyDefinition } = instance.definitionSnapshot;
      void resourceRequirements;
      void demandRules;
      void operatingCostRules;
      return { ...legacyInstance, definitionSnapshot: legacyDefinition };
    });
    const { resources, tutorial, participants, nationalTeam, ...stateWithoutResources } = executed;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = stateWithoutResources.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const legacyState = {
      ...stateWithoutResources,
      organization: legacyOrganization,
      contests: { instances: legacyInstances as never, reports: [legacyReport] as never },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 10,
      savedAt: '2026-12-06T01:07:00.000Z',
      gameState: legacyState,
    }));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.finance.transactions).toEqual([]);
    expect(migrated.value.gameState.contests.reports[0]?.financialSettlementId).toBeNull();
  });

  it('rejects invalid demand rules and does not fabricate registrations for a not-held contest', () => {
    expect(isValidContestDefinition({ ...noipContestDefinition, demandRules: { expectedParticipants: 1000.5, maxDeviation: 20 } })).toBe(false);
    expect(isValidContestDefinition({ ...noipContestDefinition, demandRules: { expectedParticipants: 999_900, maxDeviation: 200 } })).toBe(false);
    const unready = createContest(startProblemSetting(createProblemSetting(createState(), 2)), false);
    const prepared = advance(advance(unready, 3), 4);
    const rngBeforeExecution = prepared.rng;
    const result = advance(prepared, 5);
    expect(result.contests.reports[0]?.participation).toMatchObject({ source: 'simulated', expectedDemand: 1000, minimumDemand: 800, maximumDemand: 1200, registeredParticipants: null });
    expect(result.rng).toEqual(rngBeforeExecution);
  });

  it('migrates completed v16 contest history without inventing a participant count', () => {
    const executed = advance(prepareNoip(), 6);
    const legacyInstances = executed.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { demandRules, operatingCostRules, ...legacyDefinition } = instance.definitionSnapshot;
      void demandRules;
      void operatingCostRules;
      return { ...legacyInstance, definitionSnapshot: legacyDefinition };
    });
    const legacyReports = executed.contests.reports.map((report) => {
      const { participation, resourceUsage, siteReadinessSnapshot, ...legacyReport } = report;
      void participation;
      void resourceUsage;
      void siteReadinessSnapshot;
      return legacyReport;
    });
    const { personnelContestRoleProfiles, ...legacyOrganization } = executed.organization;
    void personnelContestRoleProfiles;
    const { maintenanceAssessments, pools, regional, siteAllocations, siteAllocationHistory, ...legacyResourceBase } = executed.resources;
    const legacyResources = { ...legacyResourceBase, reservations: legacyResourceBase.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => { void _examSiteId; return reservation; }) };
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const legacyPools = pools.map(({ monthlyMaintenanceCostPerUnit, ...pool }) => { void monthlyMaintenanceCostPerUnit; return pool; });
    const { tutorial, participants, nationalTeam, ...executedWithoutTutorial } = executed;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyState = {
      ...executedWithoutTutorial,
      organization: legacyOrganization,
      resources: { ...legacyResources, pools: legacyPools },
      contests: { ...executed.contests, instances: legacyInstances, reports: legacyReports },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 16,
      savedAt: '2026-12-06T01:08:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.gameState.contests.instances[0]?.definitionSnapshot.demandRules)
      .toEqual({ expectedParticipants: 0, maxDeviation: 0 });
    expect(migrated.value.gameState.contests.reports[0]?.participation).toEqual({
      source: 'historical-unavailable',
      expectedDemand: 0,
      minimumDemand: 0,
      maximumDemand: 0,
      registeredParticipants: null,
    });
    expect(migrated.value.gameState.contests.reports[0]?.performance.status).toBe('completed');
  });


  it('round-trips assigned personnel and rejects staffing-inconsistent saves', () => {
    const scheduled = createContest(startProblemSetting(createProblemSetting(createState())), false);
    const qualified = executePersonnelCommand(scheduled, {
      type: 'personnel.set-contest-roles',
      personnelId: 'setter-a',
      roles: ['judge'],
      occurredAt: '2026-12-06T01:04:00.000Z',
    });
    expect(qualified.ok).toBe(true);
    if (!qualified.ok) return;
    const capacity = executePersonnelCommand(qualified.value, {
      type: 'personnel.set-service-capacity',
      personnelId: 'setter-a',
      capacityUnits: 2,
      occurredAt: '2026-12-06T01:05:00.000Z',
    });
    expect(capacity.ok).toBe(true);
    if (!capacity.ok) return;
    const assigned = executeContestCommand(capacity.value, {
      type: 'contest.assign-personnel',
      contestInstanceId: 'noip-2027',
      personnelId: 'setter-a',
      role: 'judge',
      units: 2,
      occurredAt: '2026-12-06T01:06:00.000Z',
    });
    expect(assigned.ok).toBe(true);
    if (!assigned.ok) return;
    const save = createSaveFile(assigned.value, '2026-12-06T01:07:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const loaded = deserializeSaveFile(serialized.value);
    expect(loaded).toEqual({ ok: true, value: save.value });
    const invalidState = {
      ...assigned.value,
      organization: {
        ...assigned.value.organization,
        personnelServiceProfiles: assigned.value.organization.personnelServiceProfiles.map((profile) =>
          profile.personnelId === 'setter-a' ? { ...profile, contestSupportCapacityUnits: 1 } : profile,
        ),
      },
    };
    expect(createSaveFile(invalidState, '2026-12-06T01:08:00.000Z').ok).toBe(false);
  });

  it('migrates v17 saves with explicit empty personnel roles and contest staffing', () => {
    const scheduled = createContest(startProblemSetting(createProblemSetting(createState())), false);
    const { personnelContestRoleProfiles, ...legacyOrganization } = scheduled.organization;
    void personnelContestRoleProfiles;
    const { maintenanceAssessments, regional, siteAllocations, siteAllocationHistory, ...legacyResourceBase } = scheduled.resources;
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const legacyResources = { ...legacyResourceBase, reservations: legacyResourceBase.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => { void _examSiteId; return reservation; }) };
    const legacyInstances = scheduled.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { operatingCostRules, ...definitionSnapshot } = instance.definitionSnapshot;
      void operatingCostRules;
      return { ...legacyInstance, definitionSnapshot };
    });
    const { tutorial, participants, nationalTeam, ...scheduledWithoutTutorial } = scheduled;
    void tutorial;
    void participants;
    void nationalTeam;
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 17,
      savedAt: '2026-12-06T01:08:00.000Z',
      gameState: {
        ...scheduledWithoutTutorial,
        organization: legacyOrganization,
        resources: legacyResources,
        contests: { ...scheduled.contests, instances: legacyInstances },
      },
    }));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.personnelContestRoleProfiles).toEqual([
      { personnelId: 'setter-a', roles: [] },
    ]);
    expect(migrated.value.gameState.contests.instances[0]?.staffingAssignments).toEqual([]);
  });

  it('migrates v18 contest history without inventing resource usage or operating costs', () => {
    const executed = advance(prepareNoip(), 6);
    const legacyInstances = executed.contests.instances.map((instance) => {
      const { operatingCostRules, ...legacyDefinitionSnapshot } = instance.definitionSnapshot;
      void operatingCostRules;
      return { ...instance, definitionSnapshot: legacyDefinitionSnapshot };
    });
    const legacyReports = executed.contests.reports.map((report) => {
      const { resourceUsage, siteReadinessSnapshot, ...legacyReport } = report;
      void resourceUsage;
      void siteReadinessSnapshot;
      return legacyReport;
    });
    const { maintenanceAssessments, pools, regional, siteAllocations, siteAllocationHistory, ...legacyResourceBase } = executed.resources;
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const legacyResources = { ...legacyResourceBase, reservations: legacyResourceBase.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => { void _examSiteId; return reservation; }) };
    const legacyPools = pools.map(({ monthlyMaintenanceCostPerUnit, ...pool }) => { void monthlyMaintenanceCostPerUnit; return pool; });
    const { tutorial, participants, nationalTeam, ...executedWithoutTutorial } = executed;
    void tutorial;
    void participants;
    void nationalTeam;
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 18,
      savedAt: '2026-12-06T01:08:00.000Z',
      gameState: {
        ...executedWithoutTutorial,
        resources: { ...legacyResources, pools: legacyPools },
        contests: { instances: legacyInstances, reports: legacyReports },
      },
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.contests.instances[0]?.definitionSnapshot.operatingCostRules).toEqual({
      fixedCost: 0,
      costPerParticipant: 0,
      personnelServiceCostPerUnit: 0,
      equipmentReservationCostPerUnit: 0,
      venueReservationCostPerUnit: 0,
    });
    expect(migrated.value.gameState.contests.reports[0]?.resourceUsage).toMatchObject({
      source: 'historical-unavailable',
      participants: null,
      costBreakdown: { total: 0 },
    });
    expect(migrated.value.gameState.contests.reports[0]?.participation.registeredParticipants).not.toBeNull();
  });


  it('registers formal and experience participants against a real NOIP instance with frozen eligibility evidence', () => {
    let state = createContest(startProblemSetting(createProblemSetting(createState(), 1)), false);
    const addParticipant = (id: string, name: string, schoolStage: 'junior-high' | 'senior-high', semifinalOutcome: 'formal-qualification' | 'first-prize'): void => {
      const registered = registerParticipant(state, { id, name, schoolStage }, '2027-09-01T01:00:00.000Z');
      if (!registered.ok) throw new Error(registered.error.message);
      const results = [
        {
          id: `${id}-csp-s-pre`, participantId: id, seasonStartYear: 2027,
          competitionStage: 'csp-s-preliminary' as const, schoolStageAtTime: schoolStage,
          participationType: 'formal' as const, outcome: 'formal-qualification' as const,
          registrationId: null, contestInstanceId: null, recordedAt: '2027-09-15T01:00:00.000Z',
        },
        {
          id: `${id}-csp-s-final`, participantId: id, seasonStartYear: 2027,
          competitionStage: 'csp-s-semifinal' as const, schoolStageAtTime: schoolStage,
          participationType: 'formal' as const, outcome: semifinalOutcome,
          registrationId: null, contestInstanceId: null, recordedAt: '2027-10-01T01:00:00.000Z',
        },
      ];
      state = {
        ...registered.value,
        participants: { ...registered.value.participants, results: [...registered.value.participants.results, ...results] },
      };
    };
    addParticipant('senior-1', '高中选手', 'senior-high', 'formal-qualification');
    addParticipant('junior-1', '初中体验选手', 'junior-high', 'first-prize');
    state = { ...state, time: { year: 2027, month: 10 } };

    const formal = registerParticipantForContest(state, {
      id: 'registration-formal', participantId: 'senior-1', contestInstanceId: 'noip-2027',
    }, '2027-10-02T01:00:00.000Z');
    expect(formal.ok).toBe(true);
    if (!formal.ok) return;
    state = formal.value;
    const experience = registerParticipantForContest(state, {
      id: 'registration-experience', participantId: 'junior-1', contestInstanceId: 'noip-2027',
    }, '2027-10-02T01:01:00.000Z');
    expect(experience).toMatchObject({
      ok: true,
      value: { participants: { registrations: [
        { id: 'registration-formal', participationType: 'formal', schoolStageAtRegistration: 'senior-high', eligibilityEvidenceResultId: 'senior-1-csp-s-final' },
        { id: 'registration-experience', participationType: 'experience', schoolStageAtRegistration: 'junior-high', eligibilityEvidenceResultId: 'junior-1-csp-s-final' },
      ] } },
    });
    if (!experience.ok) return;
    expect(getContestRegistrationOverview(experience.value, 'noip-2027')).toMatchObject([
      { participantId: 'senior-1', participationType: 'formal' },
      { participantId: 'junior-1', participationType: 'experience' },
    ]);
    expect(isValidGameState(experience.value)).toBe(true);
    expect(createSaveFile(experience.value, '2027-10-02T01:02:00.000Z').ok).toBe(true);
  });

  it('rejects ineligible, duplicate, and post-deadline NOIP registrations', () => {
    let state = createContest(startProblemSetting(createProblemSetting(createState(), 1)), false);
    const created = registerParticipant(state, {
      id: 'unqualified', name: '未晋级选手', schoolStage: 'senior-high',
    }, '2027-09-01T01:00:00.000Z');
    if (!created.ok) throw new Error(created.error.message);
    state = created.value;
    expect(registerParticipantForContest(state, {
      id: 'registration-invalid', participantId: 'unqualified', contestInstanceId: 'noip-2027',
    }, '2027-10-02T01:00:00.000Z')).toMatchObject({ ok: false, error: { code: 'not-eligible' } });

    const addQualified = registerParticipant(state, {
      id: 'qualified', name: '已晋级选手', schoolStage: 'senior-high',
    }, '2027-09-03T01:00:00.000Z');
    if (!addQualified.ok) throw new Error(addQualified.error.message);
    state = {
      ...addQualified.value,
      participants: {
        ...addQualified.value.participants,
        results: [
          ...addQualified.value.participants.results,
          {
            id: 'qualified-pre', participantId: 'qualified', seasonStartYear: 2027,
            competitionStage: 'csp-s-preliminary', schoolStageAtTime: 'senior-high',
            participationType: 'formal', outcome: 'formal-qualification',
            registrationId: null, contestInstanceId: null, recordedAt: '2027-09-15T01:00:00.000Z',
          },
          {
            id: 'qualified-final', participantId: 'qualified', seasonStartYear: 2027,
            competitionStage: 'csp-s-semifinal', schoolStageAtTime: 'senior-high',
            participationType: 'formal', outcome: 'formal-qualification',
            registrationId: null, contestInstanceId: null, recordedAt: '2027-10-01T01:00:00.000Z',
          },
        ],
      },
      time: { year: 2027, month: 10 },
    };
    const first = registerParticipantForContest(state, {
      id: 'registration-once', participantId: 'qualified', contestInstanceId: 'noip-2027',
    }, '2027-10-02T01:00:00.000Z');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(registerParticipantForContest(first.value, {
      id: 'registration-twice', participantId: 'qualified', contestInstanceId: 'noip-2027',
    }, '2027-10-02T01:01:00.000Z')).toMatchObject({ ok: false, error: { code: 'duplicate-registration' } });
    const atDeadline = { ...first.value, time: { year: 2027, month: 11 } };
    expect(registerParticipantForContest(atDeadline, {
      id: 'registration-late', participantId: 'qualified', contestInstanceId: 'noip-2027',
    }, '2027-11-01T01:00:00.000Z')).toMatchObject({ ok: false, error: { code: 'contest-not-open' } });
  });

  it('freezes site preparation facts for completed and degraded contests', () => {
    const completed = advance(prepareNoip(), 6);
    const completedReport = completed.contests.reports[0];
    expect(completedReport?.performance.status).toBe('completed');
    expect(completedReport?.siteReadinessSnapshot).toHaveLength(1);
    expect(completedReport?.siteReadinessSnapshot[0]).toMatchObject({
      assignmentId: 'test-noip-assignment',
      examSiteId: 'test-noip-site',
      provinceName: '测试省',
      cityName: '测试市',
      hostSchoolName: '测试承办学校',
      role: 'primary',
      expectedParticipants: 1000,
      allocatedCapacity: 1200,
      siteCapacitySnapshot: 1200,
      siteAvailableCapacitySnapshot: 1200,
    });

    const degraded = advance(prepareNoip(false), 6);
    const degradedReport = degraded.contests.reports[0];
    expect(degradedReport?.performance.status).toBe('degraded');
    expect(degradedReport?.siteReadinessSnapshot).toEqual(completedReport?.siteReadinessSnapshot);
    expect(createSaveFile(completed, '2027-11-15T00:00:00.000Z').ok).toBe(true);
    expect(createSaveFile(degraded, '2027-11-15T00:00:00.000Z').ok).toBe(true);
  });

  it('keeps preparation snapshots for not-held contests without inventing execution data', () => {
    const prepared = prepareNoip();
    const stateWithSiteShortfall: GameState = {
      ...prepared,
      resources: {
        ...prepared.resources,
        regional: {
          ...prepared.resources.regional,
          contestAssignments: prepared.resources.regional.contestAssignments.map((assignment) => ({
            ...assignment,
            requiredEquipmentUnits: assignment.contestInstanceId === 'noip-2027' ? 1 : assignment.requiredEquipmentUnits,
          })),
        },
      },
    };

    const result = advance(stateWithSiteShortfall, 6);
    const report = result.contests.reports[0];
    expect(report?.performance.status).toBe('not-held');
    expect(report?.siteReadinessSnapshot).toHaveLength(1);
    expect(report?.siteReadinessSnapshot[0]?.equipmentCoverage).toEqual({
      requiredUnits: 1,
      allocatedUnits: 0,
      availableUnits: 0,
      reservedUnits: 0,
      shortfall: 1,
    });
    expect(report?.participation.registeredParticipants).toBeNull();
    expect(report?.resourceUsage).toBeNull();
    expect(report?.qualityAssessment).toBeNull();
    expect(createSaveFile(result, '2027-11-15T00:00:00.000Z').ok).toBe(true);
  });

  it('keeps historical site snapshots independent from later operational profile changes', () => {
    const executed = advance(prepareNoip(), 6);
    const originalSnapshot = executed.contests.reports[0]?.siteReadinessSnapshot;
    const changedState: GameState = {
      ...executed,
      resources: {
        ...executed.resources,
        regional: {
          ...executed.resources.regional,
          siteOperations: executed.resources.regional.siteOperations.map((operation) => ({
            ...operation,
            condition: 'restricted',
            availableCapacity: Math.min(operation.availableCapacity, 900),
            updatedAt: '2027-11-16T00:00:00.000Z',
          })),
          partnerships: executed.resources.regional.partnerships.map((partnership) => ({
            ...partnership,
            status: 'paused',
            updatedAt: '2027-11-16T00:00:00.000Z',
          })),
        },
      },
    };

    expect(changedState.contests.reports[0]?.siteReadinessSnapshot).toEqual(originalSnapshot);
    expect(createSaveFile(changedState, '2027-11-16T00:00:00.000Z').ok).toBe(true);
  });

  it('rejects duplicate site identities and impossible capacity relationships in report snapshots', () => {
    const executed = advance(prepareNoip(), 6);
    const report = executed.contests.reports[0]!;
    const snapshot = report.siteReadinessSnapshot[0]!;
    const duplicateReport = {
      ...report,
      siteReadinessSnapshot: [snapshot, { ...snapshot, assignmentId: 'duplicate-assignment' }],
    };
    expect(isValidContestState({
      ...executed.contests,
      reports: [duplicateReport],
    })).toBe(false);

    const impossibleReport = {
      ...report,
      siteReadinessSnapshot: [{
        ...snapshot,
        expectedParticipants: snapshot.allocatedCapacity + 1,
      }],
    };
    expect(isValidContestState({
      ...executed.contests,
      reports: [impossibleReport],
    })).toBe(false);
  });


  it('migrates v32 reports to empty site snapshots without reconstructing historical preparation data', () => {
    const executed = advance(prepareNoip(), 6);
    const originalReport = executed.contests.reports[0];
    expect(originalReport?.siteReadinessSnapshot).toHaveLength(1);
    const save = createSaveFile(executed, '2027-11-15T00:00:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const legacy = JSON.parse(serialized.value) as {
      schemaVersion: number;
      gameState: { contests: { reports: Record<string, unknown>[] } };
    };
    legacy.schemaVersion = 32;
    legacy.gameState.contests.reports.forEach((report) => {
      delete report.siteReadinessSnapshot;
    });

    const migrated = deserializeSaveFile(JSON.stringify(legacy));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources.regional.contestAssignments).toHaveLength(1);
    expect(migrated.value.gameState.contests.reports[0]?.siteReadinessSnapshot).toEqual([]);
  });

  it('round-trips v33 per-site readiness snapshots without changing their frozen facts', () => {
    const executed = advance(prepareNoip(), 6);
    const expected = executed.contests.reports[0]?.siteReadinessSnapshot;
    expect(expected).toHaveLength(1);
    const save = createSaveFile(executed, '2027-11-15T00:00:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const restored = deserializeSaveFile(serialized.value);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.value.schemaVersion).toBe(33);
    expect(restored.value.gameState.contests.reports[0]?.siteReadinessSnapshot).toEqual(expected);
  });

});
