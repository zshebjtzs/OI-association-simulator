import { describe, expect, it } from 'vitest';
import { createContestTaskExecutor } from '../../application/tasks/contest-task';
import { createProblemSettingTaskExecutor } from '../../application/tasks/problem-setting-task';
import { executeContestCommand } from './contest-command';
import { executeResourceCommand } from './resource-command';
import { executeRegionalCommand } from './regional-command';
import { executeCooperationCommand } from './cooperation-command';
import { executeCooperationOutcomeCommand } from './cooperation-outcome-command';
import { executeFinanceCommand } from './finance-command';
import { calculateCashBalance } from '../../domain/finance/ledger';
import { createNewGame } from '../../domain/new-game';
import type { GameState } from '../../domain/game-state';
import { advanceMonth } from '../../domain/time/engine';
import { createProblemSettingProject, startProblemSettingProject, verifyProblemSettingProject } from '../../domain/competition/problem-setting/engine';
import type { ProblemSettingRules } from '../../domain/competition/problem-setting/types';
import { createSaveFile, deserializeSaveFile, serializeSaveFile } from '../../persistence/save-file';
import { noipContestDefinition } from '../../../data/competitions/noip';

const rules: ProblemSettingRules = {
  quality: { skillWeight: 0.7, stabilityWeight: 0.3, leaderInfluence: 0.5, durationBonusPerMonth: 0, maxDurationBonusMonths: 2, randomAmplitude: 0 },
  difficulty: { easy: 30, medium: 50, hard: 20, randomShift: 0 },
  defects: { probability: { data: 0, statement: 0, difficulty: 0, quality: 0 }, severityWeights: { low: 0.5, medium: 0.3, high: 0.2 }, stabilityMitigation: 0 },
  verification: { detectionProbability: { low: 1, medium: 1, high: 1 }, verificationCostUnits: 2, correctionCostUnits: 1 },
};

const createOpportunityState = (): GameState => {
  const created = createNewGame({
    id: 'cooperation-command-test', createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 }, associationName: '合作机会测试协会', rngSeed: 20261206,
    initialPersonnel: [{ id: 'setter', name: '命题人', problemSettingSkill: 85, stability: 90 }],
  });
  if (!created.ok) throw new Error('Test fixture creation failed.');
  const project = createProblemSettingProject(created.value, {
    id: 'noip-project', competitionId: 'noip', title: 'NOIP 命题项目',
    teamMemberIds: ['setter'], leaderId: 'setter', durationMonths: 1, rules,
  }, '2026-12-06T01:00:00.000Z');
  if (!project.ok) throw new Error(project.error.message);
  const started = startProblemSettingProject(project.value, 'noip-project', '2026-12-06T01:02:00.000Z');
  if (!started.ok) throw new Error(started.error.message);
  const scheduled = executeContestCommand(started.value, {
    type: 'contest.create-instance', definitionId: 'noip',
    instance: { id: 'noip-2027', seasonStartYear: 2027, problemSettingProjectId: 'noip-project' },
    occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!scheduled.ok) throw new Error(scheduled.error.message);
  let prepared = scheduled.value;
  const province = executeRegionalCommand(prepared, {
    type: 'regional.create-province', id: 'cooperation-province', name: '合作测试省',
    commissionerName: '合作测试特派员', occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!province.ok) throw new Error(province.error.message);
  const site = executeRegionalCommand(province.value, {
    type: 'regional.create-site', id: 'cooperation-site', provinceId: 'cooperation-province',
    cityId: 'cooperation-city', cityName: '合作测试市', hostSchoolName: '合作测试考点',
    supportedStages: ['noip'], operationalCapacity: 1200, networkReliability: 100,
    equipmentReliability: 100, occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!site.ok) throw new Error(site.error.message);
  const assignedSite = executeRegionalCommand(site.value, {
    type: 'regional.assign-site', assignmentId: 'cooperation-assignment',
    contestInstanceId: 'noip-2027', examSiteId: 'cooperation-site',
    expectedParticipants: 1000, allocatedCapacity: 1200, role: 'primary', occurredAt: '2026-12-06T01:03:00.000Z',
  });
  if (!assignedSite.ok) throw new Error(assignedSite.error.message);
  prepared = assignedSite.value;
  for (const requirement of noipContestDefinition.resourceRequirements) {
    const poolId = `noip-${requirement.kind}-pool`;
    const created = executeResourceCommand(prepared, {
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
    prepared = reserved.value;
  }
  const executor = createProblemSettingTaskExecutor(createContestTaskExecutor());
  const advance = (state: GameState, minute: number): GameState => {
    const result = advanceMonth(state, `2026-12-06T01:${String(minute).padStart(2, '0')}:00.000Z`, executor);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  let state = advance(prepared, 3);
  state = advance(state, 4);
  const projectToVerify = state.competition.problemSettingProjects[0];
  if (!projectToVerify || projectToVerify.status !== 'awaiting-verification') throw new Error('Expected a project awaiting verification.');
  const verified = verifyProblemSettingProject(state, projectToVerify.id, true, '2026-12-06T01:05:00.000Z');
  if (!verified.ok) throw new Error(verified.error.message);
  const configured: GameState = {
    ...verified.value,
    contests: {
      ...verified.value.contests,
      instances: verified.value.contests.instances.map((instance) => ({
        ...instance,
        definitionSnapshot: {
          ...instance.definitionSnapshot,
          externalImpactRules: { ...instance.definitionSnapshot.externalImpactRules, cooperationOpportunityThreshold: 1 },
        },
      })),
    },
  };
  state = advance(configured, 6);
  if (state.organization.cooperationOpportunities.length !== 1) throw new Error('Expected one generated cooperation opportunity.');
  return state;
};

const decide = (state: GameState, decision: 'pursue' | 'decline', occurredAt = '2026-12-06T01:07:00.000Z') =>
  executeCooperationCommand(state, {
    type: 'cooperation-opportunity.decide',
    opportunityId: state.organization.cooperationOpportunities[0]!.id,
    decision, occurredAt,
  });

describe('cooperation opportunity commands', () => {
  it('moves an available opportunity into follow-up without creating a partnership or resources', () => {
    const state = createOpportunityState();
    const originalOpportunity = state.organization.cooperationOpportunities[0]!;
    const result = decide(state, 'pursue');
    expect(result.ok).toBe(true);
    expect(state.organization.cooperationOpportunities[0]).toEqual(originalOpportunity);
    if (!result.ok) return;
    expect(result.value.organization.cooperationOpportunities[0]).toMatchObject({
      status: 'pursuing', decidedAt: '2026-12-06T01:07:00.000Z',
    });
    expect(result.value.organization.externalRecognitionHistory).toEqual(state.organization.externalRecognitionHistory);
    expect(result.value.organization.experienceUnits).toBe(state.organization.experienceUnits);
    expect(result.value.meta.updatedAt).toBe('2026-12-06T01:07:00.000Z');
  });

  it('allows the player to decline an opportunity', () => {
    const result = decide(createOpportunityState(), 'decline');
    expect(result).toMatchObject({
      ok: true, value: { organization: { cooperationOpportunities: [{ status: 'declined', decidedAt: '2026-12-06T01:07:00.000Z' }] } },
    });
  });

  it('rejects malformed commands, unknown opportunities, and repeated decisions', () => {
    const state = createOpportunityState();
    expect(executeCooperationCommand(state, { type: 'cooperation-opportunity.decide' })).toMatchObject({ ok: false, error: { code: 'invalid-command' } });
    expect(executeCooperationCommand(state, {
      type: 'cooperation-opportunity.decide', opportunityId: 'missing', decision: 'pursue', occurredAt: '2026-12-06T01:07:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'opportunity-not-found' } });
    const first = decide(state, 'pursue');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(decide(first.value, 'decline', '2026-12-06T01:08:00.000Z')).toMatchObject({ ok: false, error: { code: 'opportunity-already-decided' } });
  });

  it('rejects timestamps before creation and blocks decisions during monthly resolution', () => {
    const state = createOpportunityState();
    expect(decide(state, 'pursue', '2026-12-06T01:05:00.000Z')).toMatchObject({ ok: false, error: { code: 'invalid-timestamp' } });
    const resolving = { ...state, timeline: { ...state.timeline, phase: 'resolving' as const, resolution: {} as never } };
    expect(decide(resolving, 'pursue')).toMatchObject({ ok: false, error: { code: 'time-not-free' } });
  });

  it('round-trips a player decision and migrates v7 opportunities as undecided', () => {
    const state = createOpportunityState();
    const decided = decide(state, 'pursue');
    expect(decided.ok).toBe(true);
    if (!decided.ok) return;
    const save = createSaveFile(decided.value, '2026-12-06T01:08:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });

    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = state;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const { partnerships, personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = state.organization;
    void partnerships;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const legacyInstances = legacyGameState.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { resourceRequirements, demandRules, operatingCostRules, ...legacyDefinition } = instance.definitionSnapshot;
      void resourceRequirements;
      void demandRules;
      void operatingCostRules;
      return { ...legacyInstance, definitionSnapshot: legacyDefinition };
    });
    const legacyReports = legacyGameState.contests.reports.map((report) => {
      const { financialSettlementId, participation, resourceUsage, siteReadinessSnapshot, ...legacyReport } = report;
      void financialSettlementId;
      void participation;
      void resourceUsage;
      void siteReadinessSnapshot;
      return legacyReport;
    });
    const legacyState = {
      ...legacyGameState,
      contests: { ...legacyGameState.contests, instances: legacyInstances as never, reports: legacyReports as never },
      organization: {
        ...legacyOrganization,
        personnel: state.organization.personnel,
        experienceUnits: state.organization.experienceUnits,
        experienceHistory: state.organization.experienceHistory,
        externalRecognitionHistory: state.organization.externalRecognitionHistory,
        cooperationOpportunities: state.organization.cooperationOpportunities.map((item) => {
          const { decidedAt, resolvedAt, ...legacyItem } = item;
          void decidedAt;
          void resolvedAt;
          return legacyItem;
        }),
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 7, savedAt: '2026-12-06T01:08:00.000Z', gameState: legacyState,
    }));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    expect(migrated.value.schemaVersion).toBe(32);
    expect(migrated.value.gameState.organization.cooperationOpportunities[0]).toMatchObject({
      status: 'available', decidedAt: null, resolvedAt: null,
    });
    expect(migrated.value.gameState.organization.partnerships).toEqual([]);
  });

  it('migrates v8 pursued opportunities without inventing a negotiation result', () => {
    const state = createOpportunityState();
    const pursued = decide(state, 'pursue');
    expect(pursued.ok).toBe(true);
    if (!pursued.ok) return;
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = pursued.value;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const { partnerships, personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = pursued.value.organization;
    void partnerships;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const legacyInstances = legacyGameState.contests.instances.map((instance) => {
      const { staffingAssignments, ...legacyInstance } = instance;
      void staffingAssignments;
      const { resourceRequirements, demandRules, operatingCostRules, ...legacyDefinition } = instance.definitionSnapshot;
      void resourceRequirements;
      void demandRules;
      void operatingCostRules;
      return { ...legacyInstance, definitionSnapshot: legacyDefinition };
    });
    const legacyReports = legacyGameState.contests.reports.map((report) => {
      const { financialSettlementId, participation, resourceUsage, siteReadinessSnapshot, ...legacyReport } = report;
      void financialSettlementId;
      void participation;
      void resourceUsage;
      void siteReadinessSnapshot;
      return legacyReport;
    });
    const legacyState = {
      ...legacyGameState,
      contests: { ...legacyGameState.contests, instances: legacyInstances as never, reports: legacyReports as never },
      organization: {
        ...legacyOrganization,
        cooperationOpportunities: legacyOrganization.cooperationOpportunities.map((item) => {
          const { resolvedAt, ...legacyItem } = item;
          void resolvedAt;
          return legacyItem;
        }),
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 8,
      savedAt: '2026-12-06T01:08:00.000Z',
      gameState: legacyState,
    }));
    if (!migrated.ok) throw new Error(migrated.error.message);
    expect(migrated.ok).toBe(true);
    expect(migrated.value.schemaVersion).toBe(32);
    expect(migrated.value.gameState.organization.cooperationOpportunities[0]).toMatchObject({
      status: 'pursuing',
      decidedAt: '2026-12-06T01:07:00.000Z',
      resolvedAt: null,
    });
    expect(migrated.value.gameState.organization.partnerships).toEqual([]);
  });

  it('creates a traceable active partnership only for an established external outcome', () => {
    const state = createOpportunityState();
    const pursued = decide(state, 'pursue');
    expect(pursued.ok).toBe(true);
    if (!pursued.ok) return;
    const opportunity = pursued.value.organization.cooperationOpportunities[0]!;
    const result = executeCooperationOutcomeCommand(pursued.value, {
      type: 'cooperation-opportunity.record-outcome',
      opportunityId: opportunity.id,
      outcome: 'established',
      occurredAt: '2026-12-06T01:08:00.000Z',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.organization.cooperationOpportunities[0]).toMatchObject({
      status: 'established',
      decidedAt: '2026-12-06T01:07:00.000Z',
      resolvedAt: '2026-12-06T01:08:00.000Z',
    });
    expect(result.value.organization.partnerships).toEqual([{
      id: `partnership:${opportunity.id}`,
      opportunityId: opportunity.id,
      recognitionRecordId: opportunity.recognitionRecordId,
      contestInstanceId: opportunity.contestInstanceId,
      reportId: opportunity.reportId,
      category: opportunity.category,
      formedAt: '2026-12-06T01:08:00.000Z',
      status: 'active',
    }]);
    expect(result.value.organization.experienceUnits).toBe(pursued.value.organization.experienceUnits);
    expect(createSaveFile({
      ...result.value,
      organization: { ...result.value.organization, partnerships: [] },
    }, '2026-12-06T01:09:00.000Z')).toMatchObject({ ok: false, error: { code: 'invalid-save' } });
    const save = createSaveFile(result.value, '2026-12-06T01:09:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });
  });

  it('records externally supplied partnership cash flows in the finance ledger', () => {
    const state = createOpportunityState();
    const pursued = decide(state, 'pursue');
    expect(pursued.ok).toBe(true);
    if (!pursued.ok) return;
    const opportunity = pursued.value.organization.cooperationOpportunities[0]!;
    const established = executeCooperationOutcomeCommand(pursued.value, {
      type: 'cooperation-opportunity.record-outcome',
      opportunityId: opportunity.id,
      outcome: 'established',
      occurredAt: '2026-12-06T01:08:00.000Z',
    });
    expect(established.ok).toBe(true);
    if (!established.ok) return;
    const partnership = established.value.organization.partnerships[0]!;
    const funded = executeFinanceCommand(established.value, {
      type: 'finance.record-partnership-cash-flow',
      transactionId: 'partner-transfer-001',
      partnershipId: partnership.id,
      direction: 'inflow',
      amount: 2500,
      occurredAt: '2026-12-06T01:09:00.000Z',
    });
    expect(funded.ok).toBe(true);
    if (!funded.ok) return;
    expect(calculateCashBalance(funded.value.finance)).toBe(2500);
    expect(funded.value.finance.transactions).toEqual([{
      id: 'partner-transfer-001',
      partnershipId: partnership.id,
      direction: 'inflow',
      amount: 2500,
      occurredAt: '2026-12-06T01:09:00.000Z',
    }]);
    const save = createSaveFile(funded.value, '2026-12-06T01:10:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(deserializeSaveFile(serialized.value)).toEqual({ ok: true, value: save.value });
    expect(executeFinanceCommand(funded.value, {
      type: 'finance.record-partnership-cash-flow',
      transactionId: 'partner-transfer-002',
      partnershipId: partnership.id,
      direction: 'outflow',
      amount: 2501,
      occurredAt: '2026-12-06T01:11:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'insufficient-funds' } });
    expect(createSaveFile({
      ...funded.value,
      organization: { ...funded.value.organization, partnerships: [] },
    }, '2026-12-06T01:10:00.000Z')).toMatchObject({ ok: false, error: { code: 'invalid-save' } });
  });

  it('records an unsuccessful negotiation without creating a partnership', () => {
    const state = createOpportunityState();
    const pursued = decide(state, 'pursue');
    expect(pursued.ok).toBe(true);
    if (!pursued.ok) return;
    const opportunityId = pursued.value.organization.cooperationOpportunities[0]!.id;
    const result = executeCooperationOutcomeCommand(pursued.value, {
      type: 'cooperation-opportunity.record-outcome',
      opportunityId,
      outcome: 'unsuccessful',
      occurredAt: '2026-12-06T01:08:00.000Z',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.organization.cooperationOpportunities[0]).toMatchObject({
      status: 'unsuccessful', resolvedAt: '2026-12-06T01:08:00.000Z',
    });
    expect(result.value.organization.partnerships).toEqual([]);
  });

  it('rejects outcomes for unknown, non-pursued, repeated, or out-of-order opportunities', () => {
    const state = createOpportunityState();
    const opportunityId = state.organization.cooperationOpportunities[0]!.id;
    expect(executeCooperationOutcomeCommand(state, {
      type: 'cooperation-opportunity.record-outcome', opportunityId: 'missing',
      outcome: 'established', occurredAt: '2026-12-06T01:08:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'opportunity-not-found' } });
    expect(executeCooperationOutcomeCommand(state, {
      type: 'cooperation-opportunity.record-outcome', opportunityId,
      outcome: 'established', occurredAt: '2026-12-06T01:08:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'opportunity-not-pursuing' } });
    const pursued = decide(state, 'pursue');
    expect(pursued.ok).toBe(true);
    if (!pursued.ok) return;
    expect(executeCooperationOutcomeCommand(pursued.value, {
      type: 'cooperation-opportunity.record-outcome', opportunityId,
      outcome: 'established', occurredAt: '2026-12-06T01:06:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-timestamp' } });
    const resolved = executeCooperationOutcomeCommand(pursued.value, {
      type: 'cooperation-opportunity.record-outcome', opportunityId,
      outcome: 'established', occurredAt: '2026-12-06T01:08:00.000Z',
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(executeCooperationOutcomeCommand(resolved.value, {
      type: 'cooperation-opportunity.record-outcome', opportunityId,
      outcome: 'unsuccessful', occurredAt: '2026-12-06T01:09:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'opportunity-not-pursuing' } });
    const resolving = { ...pursued.value, timeline: { ...pursued.value.timeline, phase: 'resolving' as const, resolution: {} as never } };
    expect(executeCooperationOutcomeCommand(resolving, {
      type: 'cooperation-opportunity.record-outcome', opportunityId,
      outcome: 'established', occurredAt: '2026-12-06T01:08:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'time-not-free' } });
  });
});
