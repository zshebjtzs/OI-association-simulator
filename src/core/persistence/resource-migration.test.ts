import { describe, expect, it } from 'vitest';
import { createNewGame } from '../domain/new-game';
import { migrateSaveFile } from './save-file';

describe('resource ledger save migration', () => {
  it('migrates v11 saves through the resource ledger and requirement snapshot versions without inventing history', () => {
    const created = createNewGame({
      id: 'resource-migration',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '迁移测试协会',
      rngSeed: 20261206,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const { resources, tutorial, participants, nationalTeam, ...withoutResources } = created.value;
    void resources;
    void tutorial;
    void participants;
    void nationalTeam;
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = withoutResources.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const legacyGameState = { ...withoutResources, organization: legacyOrganization };
    const migrated = migrateSaveFile({
      schemaVersion: 11,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyGameState,
    });

    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources).toEqual({ personnelSupplyMode: 'manual', pools: [], reservations: [], siteAllocations: [], siteAllocationHistory: [], capacityOverrides: [], maintenanceAssessments: [], regional: { provinces: [], examSites: [], contestAssignments: [], siteOperations: [], partnerships: [], operationHistory: [] } });
  });
  it('migrates v12 saves by adding an empty requirement list to historical contest snapshots', () => {
    const created = createNewGame({
      id: 'resource-requirement-migration',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '赛事资源需求迁移测试协会',
      rngSeed: 20261206,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const { capacityOverrides, personnelSupplyMode, maintenanceAssessments, regional, siteAllocations, siteAllocationHistory, ...legacyResources } = created.value.resources;
    void capacityOverrides;
    void personnelSupplyMode;
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = created.value.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const { tutorial, participants, nationalTeam, ...createdWithoutTutorial } = created.value;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyGameState = { ...createdWithoutTutorial, organization: legacyOrganization, resources: legacyResources };
    const migrated = migrateSaveFile({
      schemaVersion: 12,
      savedAt: '2026-12-06T01:00:00.000Z',
      gameState: legacyGameState,
    });
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources).toEqual({ personnelSupplyMode: 'manual', pools: [], reservations: [], siteAllocations: [], siteAllocationHistory: [], capacityOverrides: [], maintenanceAssessments: [], regional: { provinces: [], examSites: [], contestAssignments: [], siteOperations: [], partnerships: [], operationHistory: [] } });
  });

  it('migrates v13 resource pools without changing historical capacity or reservations', () => {
    const created = createNewGame({
      id: 'resource-v13-migration',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '资源池迁移测试协会',
      rngSeed: 20261206,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const pool = {
      id: 'historical-venue', kind: 'venue' as const, name: '历史场地容量',
      capacityUnits: 7, createdAt: '2026-12-06T01:00:00.000Z',
    };
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = created.value.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const { tutorial, participants, nationalTeam, ...createdWithoutTutorial } = created.value;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyGameState = {
      ...createdWithoutTutorial,
      organization: legacyOrganization,
      resources: { pools: [pool], reservations: [] },
    };
    const migrated = migrateSaveFile({
      schemaVersion: 13,
      savedAt: '2026-12-06T02:00:00.000Z',
      gameState: legacyGameState,
    });
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.resources).toEqual({
      personnelSupplyMode: 'manual', pools: [{ ...pool, monthlyMaintenanceCostPerUnit: 0 }], reservations: [], siteAllocations: [], siteAllocationHistory: [], capacityOverrides: [], maintenanceAssessments: [], regional: { provinces: [], examSites: [], contestAssignments: [], siteOperations: [], partnerships: [], operationHistory: [] },
    });
  });

  it('migrates v14 personnel records with zero operational capacity and preserves their problem-setting attributes', () => {
    const created = createNewGame({
      id: 'personnel-v14-migration',
      createdAt: '2026-12-06T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '人员迁移测试协会',
      rngSeed: 20261206,
      initialPersonnel: [{ id: 'legacy-member', name: '历史成员', problemSettingSkill: 88, stability: 76 }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacyOrganization } = created.value.organization;
    void personnelServiceProfiles;
    void personnelAvailabilityOverrides;
    void personnelContestRoleProfiles;
    const { personnelSupplyMode, maintenanceAssessments, regional, siteAllocations, siteAllocationHistory, ...legacyResources } = created.value.resources;
    void personnelSupplyMode;
    void maintenanceAssessments;
    void regional;
    void siteAllocations;
    void siteAllocationHistory;
    const { tutorial, participants, nationalTeam, ...createdWithoutTutorial } = created.value;
    void tutorial;
    void participants;
    void nationalTeam;
    const legacyGameState = { ...createdWithoutTutorial, organization: legacyOrganization, resources: legacyResources };
    const migrated = migrateSaveFile({
      schemaVersion: 14,
      savedAt: '2026-12-06T02:00:00.000Z',
      gameState: legacyGameState,
    });
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(33);
    expect(migrated.value.gameState.organization.personnel).toEqual([
      { id: 'legacy-member', name: '历史成员', problemSettingSkill: 88, stability: 76 },
    ]);
    expect(migrated.value.gameState.organization.personnelServiceProfiles).toEqual([
      { personnelId: 'legacy-member', contestSupportCapacityUnits: 0 },
    ]);
    expect(migrated.value.gameState.organization.personnelAvailabilityOverrides).toEqual([]);
    expect(migrated.value.gameState.resources.personnelSupplyMode).toBe('manual');
  });

});
