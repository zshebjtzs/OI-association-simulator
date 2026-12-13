import { describe, expect, it } from 'vitest';
import { createNewGame } from '../domain/new-game';
import { executeRegionalCommand } from '../application/commands/regional-command';
import { nextUint32 } from '../domain/shared/rng';
import { MemorySaveRepository } from './memory-save-repository';
import { completeOnboardingStep, dismissOnboarding, startOnboarding } from '../domain/tutorial/commands';
import {
  createSaveFile,
  deserializeSaveFile,
  serializeSaveFile,
} from './save-file';

const createState = () => {
  const result = createNewGame({
    id: 'game-save-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '存档测试协会',
    rngSeed: 2026,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};


const withoutNationalTeam = <T extends { readonly nationalTeam: unknown }>(state: T) => {
  const { nationalTeam, ...legacyState } = state;
    void nationalTeam;
  void nationalTeam;
  return legacyState;
};

const legacyResourcesOf = (state: ReturnType<typeof createState>) => {
  const { regional, siteAllocations, siteAllocationHistory, ...resources } = state.resources;
  void regional;
  void siteAllocations;
  void siteAllocationHistory;
  return {
    ...resources,
    reservations: resources.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => {
      void _examSiteId;
      return reservation;
    }),
    maintenanceAssessments: resources.maintenanceAssessments.map(({ siteBreakdown: _siteBreakdown, ...assessment }) => {
      void _siteBreakdown;
      return assessment;
    }),
  };
};

describe('versioned save file', () => {
  it('round-trips the game state including RNG progress', () => {
    const state = createState();
    const advancedState = { ...state, rng: nextUint32(state.rng).rng };
    const save = createSaveFile(advancedState, '2026-12-06T01:00:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;

    const serialized = serializeSaveFile(save.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const loaded = deserializeSaveFile(serialized.value);
    expect(loaded).toEqual({ ok: true, value: save.value });
  });

  it('round-trips onboarding progress and dismissal with the current save', () => {
    const state = createState();
    const inProgress = {
      ...state,
      tutorial: completeOnboardingStep(startOnboarding(state.tutorial), 'workspace-overview'),
    };
    const inProgressSave = createSaveFile(inProgress, '2026-12-12T01:00:00.000Z');
    expect(inProgressSave.ok).toBe(true);
    if (!inProgressSave.ok) return;
    const serialized = serializeSaveFile(inProgressSave.value);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    const restored = deserializeSaveFile(serialized.value);
    expect(restored).toMatchObject({
      ok: true,
      value: { gameState: { tutorial: { onboardingStatus: 'in-progress', completedStepIds: ['workspace-overview'] } } },
    });

    const dismissed = { ...state, tutorial: dismissOnboarding(startOnboarding(state.tutorial)) };
    const dismissedSave = createSaveFile(dismissed, '2026-12-12T01:00:00.000Z');
    expect(dismissedSave).toMatchObject({
      ok: true,
      value: { gameState: { tutorial: { onboardingStatus: 'dismissed', completedStepIds: [] } } },
    });
  });

  it('rejects malformed JSON and unsupported schema versions', () => {
    expect(deserializeSaveFile('{')).toMatchObject({ ok: false, error: { code: 'invalid-json' } });
    expect(deserializeSaveFile('{"schemaVersion":99}')).toMatchObject({
      ok: false,
      error: { code: 'unsupported-version' },
    });
  });

  it('rejects incomplete game state instead of treating it as a new game', () => {
    const result = deserializeSaveFile(JSON.stringify({
      schemaVersion: 6,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: {},
    }));
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-save' } });
  });

  it('stores and loads saves through the platform-independent repository contract', async () => {
    const repository = new MemorySaveRepository();
    const save = createSaveFile(createState(), '2026-12-06T01:00:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;

    await expect(repository.save('slot-1', save.value)).resolves.toEqual({ ok: true, value: undefined });
    await expect(repository.load('slot-1')).resolves.toEqual({ ok: true, value: save.value });
    await expect(repository.load('missing')).resolves.toEqual({ ok: true, value: null });
    await expect(repository.listSlots()).resolves.toEqual(['slot-1']);
  });
  it('rejects unexpected fields instead of silently dropping data', () => {
    const state = createState();
    const serialized = JSON.stringify({
      schemaVersion: 6,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: { ...state, futureField: { mustNotBeLost: true } },
    });

    expect(deserializeSaveFile(serialized)).toMatchObject({
      ok: false,
      error: { code: 'invalid-save' },
    });
  });

  it('does not overwrite an existing slot when a runtime-invalid save is supplied', async () => {
    const repository = new MemorySaveRepository();
    const original = createSaveFile(createState(), '2026-12-06T01:00:00.000Z');
    expect(original.ok).toBe(true);
    if (!original.ok) return;

    await repository.save('slot-1', original.value);
    const invalid = {
      ...original.value,
      gameState: { ...original.value.gameState, extra: 'not in schema' },
    };

    await expect(repository.save('slot-1', invalid as never)).resolves.toMatchObject({
      ok: false,
      error: { code: 'invalid-save' },
    });
    await expect(repository.load('slot-1')).resolves.toEqual({ ok: true, value: original.value });
  });


  it('migrates version twenty saves by adding an empty event state without inventing history', () => {
    const state = createState();
    const { events, tutorial, participants, nationalTeam, ...legacyState } = state;
    void events;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacySave = {
      schemaVersion: 20,
      savedAt: '2026-12-08T01:00:00.000Z',
      gameState: { ...legacyState, resources: legacyResourcesOf(state) },
    };

    const migrated = deserializeSaveFile(JSON.stringify(legacySave));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.events).toEqual({
      instances: [],
      activeEventId: null,
      processedTriggerKeys: [],
    });
    expect(migrated.value.gameState.tutorial).toEqual({ onboardingStatus: 'dismissed', completedStepIds: [] });
  });


  it('migrates v29 site archives into unassessed operation profiles without inventing cooperation history', () => {
    let state = createState();
    const province = executeRegionalCommand(state, {
      type: 'regional.create-province', id: 'legacy-province', name: '历史省份',
      commissionerName: '历史省特派员', occurredAt: '2026-12-06T00:01:00.000Z',
    });
    expect(province.ok).toBe(true);
    if (!province.ok) return;
    const site = executeRegionalCommand(province.value, {
      type: 'regional.create-site', id: 'legacy-site', provinceId: 'legacy-province',
      cityId: 'legacy-city', cityName: '历史城市', hostSchoolName: '历史承办学校',
      supportedStages: ['noip'], operationalCapacity: 120, networkReliability: 90,
      equipmentReliability: 88, occurredAt: '2026-12-06T00:02:00.000Z',
    });
    expect(site.ok).toBe(true);
    if (!site.ok) return;
    state = site.value;
    const { siteOperations, partnerships, operationHistory, ...legacyRegionalBase } = state.resources.regional;
    void siteOperations;
    void partnerships;
    void operationHistory;
    const legacyRegional = {
      ...legacyRegionalBase,
      contestAssignments: legacyRegionalBase.contestAssignments.map((assignment) => {
        const { siteAvailableCapacitySnapshot, siteOperationalConditionSnapshot, staffingReadinessSnapshot, partnershipStatusSnapshot, ...legacyAssignment } = assignment;
        void siteAvailableCapacitySnapshot;
        void siteOperationalConditionSnapshot;
        void staffingReadinessSnapshot;
        void partnershipStatusSnapshot;
        return legacyAssignment;
      }),
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 29,
      savedAt: '2026-12-06T00:03:00.000Z',
      gameState: { ...state, resources: { ...legacyResourcesOf(state), regional: legacyRegional } },
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources.regional.siteOperations).toEqual([{
      siteId: 'legacy-site', condition: 'unassessed', availableCapacity: 120,
      staffingReadiness: 'unknown', note: '', updatedAt: '2026-12-06T00:02:00.000Z',
    }]);
    expect(migrated.value.gameState.resources.regional.partnerships).toEqual([]);
    expect(migrated.value.gameState.resources.regional.operationHistory).toEqual([]);
  });

  it('migrates version twenty-six saves with an empty regional network and no invented sites', () => {
    const state = createState();
    const legacyResources = legacyResourcesOf(state);
    const { provincialRegistrations, ...legacyParticipantState } = state.participants;
    void provincialRegistrations;
    const legacyParticipants = {
      ...legacyParticipantState,
      participants: legacyParticipantState.participants.map(({ provinceId, ...participant }) => {
        void provinceId;
        return participant;
      }),
    };
    const legacySave = {
      schemaVersion: 26,
      savedAt: '2026-12-12T11:00:00.000Z',
      gameState: { ...withoutNationalTeam(state), resources: legacyResources, participants: legacyParticipants },
    };
    const migrated = deserializeSaveFile(JSON.stringify(legacySave));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources.regional).toEqual({
      provinces: [], examSites: [], contestAssignments: [], siteOperations: [], partnerships: [], operationHistory: [],
    });
  });

  it('migrates version twenty-two saves with an empty participant registry and no invented history', () => {
    const state = createState();
    const { participants, nationalTeam, ...legacyState } = state;
    void participants;
    void nationalTeam;
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 22,
      savedAt: '2026-12-12T01:00:00.000Z',
      gameState: { ...legacyState, resources: legacyResourcesOf(state) },
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.participants).toEqual({ participants: [], results: [], registrations: [], stageRegistrations: [], provincialRegistrations: [] });
  });

  it('migrates version twenty-three saves with empty NOIP and CSP registration ledgers', () => {
    const state = createState();
    const legacyParticipants = {
      participants: state.participants.participants,
      results: state.participants.results.map(({ registrationId, ...result }) => {
        void registrationId;
        return result;
      }),
    };
    const legacySave = {
      schemaVersion: 23,
      savedAt: '2026-12-12T01:00:00.000Z',
      gameState: { ...withoutNationalTeam(state), resources: legacyResourcesOf(state), participants: legacyParticipants },
    };
    const migrated = deserializeSaveFile(JSON.stringify(legacySave));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.participants).toMatchObject({
      registrations: [],
      stageRegistrations: [],
    });
    expect(migrated.value.gameState.participants.results).toEqual([]);
  });

  it('migrates version twenty-four saves without inferring historical CSP registrations', () => {
    const base = createState();
    const state = {
      ...withoutNationalTeam(base),
      resources: legacyResourcesOf(base),
      participants: {
        participants: [{
          id: 'legacy-csp-participant',
          name: '历史选手',
          schoolStage: 'junior-high',
          registeredAt: '2027-09-01T00:00:00.000Z',
        }],
        results: [{
          id: 'legacy-csp-result',
          participantId: 'legacy-csp-participant',
          seasonStartYear: 2027,
          competitionStage: 'csp-s-preliminary',
          schoolStageAtTime: 'junior-high',
          participationType: 'formal',
          outcome: 'formal-qualification',
          recordedAt: '2027-09-15T00:00:00.000Z',
        }],
        registrations: [],
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 24,
      savedAt: '2026-12-12T01:00:00.000Z',
      gameState: state,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.participants.stageRegistrations).toEqual([]);
    expect(migrated.value.gameState.participants.results).toMatchObject([{ id: 'legacy-csp-result', registrationId: null, contestInstanceId: null }]);
  });

  it('migrates version twenty-five results without inferring a historical contest instance', () => {
    const base = createState();
    const { provincialRegistrations, ...legacyParticipantBase } = base.participants;
    void provincialRegistrations;
    const state = {
      ...withoutNationalTeam(base),
      resources: legacyResourcesOf(base),
      participants: {
        ...legacyParticipantBase,
        participants: [{
          id: 'legacy-p', name: '历史选手', schoolStage: 'junior-high',
          registeredAt: '2027-07-01T00:00:00.000Z',
        }],
        results: [{
          id: 'legacy-result', participantId: 'legacy-p', seasonStartYear: 2027,
          competitionStage: 'csp-j-preliminary', schoolStageAtTime: 'junior-high',
          participationType: 'formal', outcome: 'participated', registrationId: null,
          recordedAt: '2027-09-15T00:00:00.000Z',
        }],
      },
    };
    const legacy = JSON.parse(JSON.stringify({
      schemaVersion: 25,
      savedAt: '2026-12-12T01:00:00.000Z',
      gameState: state,
    })) as { schemaVersion: number; savedAt: string; gameState: Record<string, unknown> };
    const results = (legacy.gameState.participants as { results: Record<string, unknown>[] }).results;
    for (const result of results) delete result.contestInstanceId;
    const migrated = deserializeSaveFile(JSON.stringify(legacy));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.participants.results).toMatchObject([
      { id: 'legacy-result', registrationId: null, contestInstanceId: null },
    ]);
  });

  it('migrates version twenty-one saves without auto-starting onboarding for existing players', () => {
    const state = createState();
    const { tutorial, participants, nationalTeam, ...legacyState } = state;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 21,
      savedAt: '2026-12-12T01:00:00.000Z',
      gameState: { ...legacyState, resources: legacyResourcesOf(state) },
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.tutorial).toEqual({
      onboardingStatus: 'dismissed',
      completedStepIds: [],
    });
  });

  it('migrates version one saves by adding an empty free timeline', () => {
    const state = createState();
    const legacyState = {
      meta: state.meta,
      time: state.time,
      association: state.association,
      rng: state.rng,
    };
    const legacySave = {
      schemaVersion: 1,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyState,
    };

    const migrated = deserializeSaveFile(JSON.stringify(legacySave));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.timeline).toEqual({
      phase: 'free',
      scheduledTasks: [],
      resolution: null,
      monthlyReports: [],
      seasonArchives: [],
    });
    expect(migrated.value.gameState.time).toEqual(state.time);
    expect(migrated.value.gameState.rng).toEqual(state.rng);
  });

  it('migrates version two saves by adding empty organization and competition state', () => {
    const state = createState();
    const versionTwoState = {
      meta: state.meta,
      time: state.time,
      timeline: state.timeline,
      association: state.association,
      rng: state.rng,
    };
    const versionTwoSave = {
      schemaVersion: 2,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: versionTwoState,
    };

    const migrated = deserializeSaveFile(JSON.stringify(versionTwoSave));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization).toEqual({ personnel: [], personnelServiceProfiles: [], personnelAvailabilityOverrides: [], personnelContestRoleProfiles: [], experienceUnits: 0, experienceHistory: [], externalRecognitionHistory: [], cooperationOpportunities: [], partnerships: [] });
    expect(migrated.value.gameState.competition).toEqual({ problemSettingProjects: [] });
    expect(migrated.value.gameState.contests).toEqual({ instances: [], reports: [] });
  });


  it('migrates version three saves by adding an empty contest state', () => {
    const state = createState();
    const versionThreeState = {
      meta: state.meta,
      time: state.time,
      timeline: state.timeline,
      association: state.association,
      organization: { personnel: state.organization.personnel },
      competition: state.competition,
      rng: state.rng,
    };
    const versionThreeSave = {
      schemaVersion: 3,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: versionThreeState,
    };

    const migrated = deserializeSaveFile(JSON.stringify(versionThreeSave));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;

    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.contests).toEqual({ instances: [], reports: [] });
  });


  it('migrates version four saves with an empty experience ledger', () => {
    const state = createState();
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = state;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const legacyState = {
      ...legacyGameState,
      organization: { personnel: state.organization.personnel },
      contests: { instances: [], reports: [] },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 4,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.experienceUnits).toBe(0);
    expect(migrated.value.gameState.organization.experienceHistory).toEqual([]);
    expect(migrated.value.gameState.organization.externalRecognitionHistory).toEqual([]);
    expect(migrated.value.gameState.organization.cooperationOpportunities).toEqual([]);
    expect(migrated.value.gameState.contests).toEqual({ instances: [], reports: [] });
  });

  it('migrates version five saves by adding empty experience applicability metadata', () => {
    const state = createState();
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = state;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const legacyState = {
      ...legacyGameState,
      organization: { personnel: state.organization.personnel, experienceUnits: 0, experienceHistory: [] },
      contests: { instances: [], reports: [] },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 5,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.experienceHistory).toEqual([]);
    expect(migrated.value.gameState.organization.externalRecognitionHistory).toEqual([]);
    expect(migrated.value.gameState.organization.cooperationOpportunities).toEqual([]);
    expect(migrated.value.gameState.contests).toEqual({ instances: [], reports: [] });
  });
  it('migrates version nine saves with an empty finance ledger and no invented transactions', () => {
    const state = createState();
    const { finance, resources, tutorial, participants, nationalTeam, ...withoutFinance } = state;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = withoutFinance.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const legacyState = { ...withoutFinance, organization: legacyOrganization };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 9,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.finance).toEqual({ openingBalance: 0, transactions: [] });
  });

  it('migrates version eight saves without inventing negotiation outcomes or partnerships', () => {
    const state = createState();
    const {
      partnerships,
      personnelServiceProfiles,
      personnelAvailabilityOverrides,
      personnelContestRoleProfiles,
      ...legacyOrganization
    } = state.organization;
    void partnerships;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const legacyOpportunities = legacyOrganization.cooperationOpportunities.map((item) => {
      const { resolvedAt, ...legacyItem } = item;
      void resolvedAt;
      return legacyItem;
    });
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = state;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyState = {
      ...legacyGameState,
      organization: {
        ...legacyOrganization,
        cooperationOpportunities: legacyOpportunities,
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 8,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.cooperationOpportunities).toEqual([]);
    expect(migrated.value.gameState.organization.partnerships).toEqual([]);
  });

  it('migrates version six saves without inventing historical external influence', () => {
    const state = createState();
    const { finance, resources, tutorial, participants, nationalTeam, ...legacyGameState } = state;
    void finance;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyState = {
      ...legacyGameState,
      organization: { personnel: state.organization.personnel, experienceUnits: 0, experienceHistory: [] },
      contests: { instances: [], reports: [] },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 6,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.externalRecognitionHistory).toEqual([]);
    expect(migrated.value.gameState.organization.cooperationOpportunities).toEqual([]);
  });

  it('migrates version sixteen saves without inventing historical participation', () => {
    const state = createState();
    const { personnelContestRoleProfiles, ...legacyOrganization } = state.organization;
    void personnelContestRoleProfiles;
    const { maintenanceAssessments, regional, siteAllocations, siteAllocationHistory, ...legacyResourceBase } = state.resources;
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const legacyResources = { ...legacyResourceBase, reservations: legacyResourceBase.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => { void _examSiteId; return reservation; }) };
    const { tutorial, participants, nationalTeam, ...stateWithoutTutorial } = state;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const legacyState = { ...stateWithoutTutorial, organization: legacyOrganization, resources: legacyResources };
    const migrated = deserializeSaveFile(JSON.stringify({ schemaVersion: 16, savedAt: '2026-12-06T01:00:00.000Z', gameState: legacyState }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.contests).toEqual({ instances: [], reports: [] });
  });

  it('migrates version nineteen saves without inventing historical maintenance charges', () => {
    const state = createState();
    const { tutorial, participants, nationalTeam, ...stateWithoutTutorial } = state;
    void tutorial;
    void participants;
    void nationalTeam;
    void nationalTeam;
    const legacyState = {
      ...stateWithoutTutorial,
      resources: {
        personnelSupplyMode: 'manual',
        pools: [{ id: 'legacy-venue', kind: 'venue', name: '历史场地', capacityUnits: 4, createdAt: '2026-12-06T00:00:00.000Z' }],
        reservations: [],
        capacityOverrides: [],
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 19, savedAt: '2026-12-06T01:00:00.000Z', gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources.pools[0]).toMatchObject({ id: 'legacy-venue', monthlyMaintenanceCostPerUnit: 0 });
    expect(migrated.value.gameState.resources.maintenanceAssessments).toEqual([]);
    expect(migrated.value.gameState.finance.transactions).toEqual([]);
  });

  it('migrates version twenty-seven saves without inferring participant provinces or provincial registrations', () => {
    const base = createState();
    const legacyRegional = { provinces: [], examSites: [], contestAssignments: [] };
    const legacyState = {
      ...((({ nationalTeam: _nationalTeam, ...legacyState }) => { void _nationalTeam; return legacyState; })(base)),
      resources: { ...legacyResourcesOf(base), regional: legacyRegional },
      participants: {
        participants: [{
          id: 'legacy-participant',
          name: '历史选手',
          schoolStage: 'senior-high',
          registeredAt: '2027-07-01T00:00:00.000Z',
        }],
        results: [],
        registrations: [],
        stageRegistrations: [],
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 27,
      savedAt: '2026-12-12T11:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.participants).toMatchObject({
      participants: [{ id: 'legacy-participant', provinceId: null }],
      provincialRegistrations: [],
    });
  });


  it('migrates version twenty-eight saves by adding an empty national-team workflow without inventing history', () => {
    const base = createState();
    const legacyState = { ...base, resources: { ...legacyResourcesOf(base), regional: { provinces: [], examSites: [], contestAssignments: [] } } } as Record<string, unknown>;
    delete legacyState.nationalTeam;
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 28,
      savedAt: '2026-12-12T12:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.nationalTeam).toEqual({ cycles: [] });
  });

  it('migrates v30 staffing records without inventing site assignments or staffing targets', () => {
    const state = createState();
    const legacyState = {
      ...state,
      contests: {
        ...state.contests,
        instances: state.contests.instances.map((instance) => ({
          ...instance,
          staffingAssignments: instance.staffingAssignments.map(({ examSiteId: _examSiteId, ...assignment }) => {
            void _examSiteId;
            return assignment;
          }),
        })),
      },
      resources: {
        ...legacyResourcesOf(state),
        regional: {
          ...state.resources.regional,
          contestAssignments: state.resources.regional.contestAssignments.map(({ requiredStaffingUnits: _required, ...assignment }) => {
            void _required;
            return assignment;
          }),
        },
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 30,
      savedAt: '2026-12-13T01:00:00.000Z',
      gameState: legacyState,
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.contests.instances).toEqual([]);
    expect(migrated.value.gameState.resources.regional.contestAssignments).toEqual([]);
  });

  it('migrates v31 saves with empty site resource mappings and no inferred historical reservations', () => {
    const state = createState();
    const { siteAllocations: _siteAllocations, siteAllocationHistory: _history, ...resources } = state.resources;
    void _siteAllocations;
    void _history;
    const legacyResources = {
      ...resources,
      reservations: resources.reservations.map(({ examSiteId: _examSiteId, ...reservation }) => {
        void _examSiteId;
        return reservation;
      }),
      maintenanceAssessments: resources.maintenanceAssessments.map(({ siteBreakdown: _siteBreakdown, ...assessment }) => {
        void _siteBreakdown;
        return assessment;
      }),
      regional: {
        ...resources.regional,
        contestAssignments: resources.regional.contestAssignments.map(({ requiredEquipmentUnits: _equipment, requiredVenueUnits: _venue, ...assignment }) => {
          void _equipment;
          void _venue;
          return assignment;
        }),
      },
    };
    const migrated = deserializeSaveFile(JSON.stringify({
      schemaVersion: 31,
      savedAt: '2026-12-13T02:00:00.000Z',
      gameState: { ...state, resources: legacyResources },
    }));
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources.siteAllocations).toEqual([]);
    expect(migrated.value.gameState.resources.siteAllocationHistory).toEqual([]);
    expect(migrated.value.gameState.resources.reservations.every((item) => item.examSiteId === null)).toBe(true);
    expect(migrated.value.gameState.resources.maintenanceAssessments.every((item) => item.siteBreakdown.length === 0)).toBe(true);
  });

});
