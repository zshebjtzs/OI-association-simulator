export interface PersonnelMember {
  readonly id: string;
  readonly name: string;
  readonly problemSettingSkill: number;
  readonly stability: number;
}

export interface OrganizationExperienceRecord {
  readonly id: string;
  readonly contestInstanceId: string;
  readonly definitionId: string;
  readonly reportId: string;
  readonly awardedAt: string;
  readonly units: number;
  readonly qualityScore: number;
  readonly scale: number;
  readonly complexity: number;
  readonly outcome: 'completed' | 'degraded';
}

export interface ExternalRecognitionRecord {
  readonly id: string;
  readonly contestInstanceId: string;
  readonly definitionId: string;
  readonly reportId: string;
  readonly awardedAt: string;
  readonly value: number;
  readonly qualityScore: number | null;
  readonly incidentImpact: number;
  readonly outcome: 'completed' | 'degraded' | 'not-held';
}

export interface CooperationOpportunity {
  readonly id: string;
  readonly recognitionRecordId: string;
  readonly contestInstanceId: string;
  readonly reportId: string;
  readonly createdAt: string;
  readonly category: 'general';
  readonly recognitionValue: number;
  readonly status: 'available' | 'pursuing' | 'declined' | 'established' | 'unsuccessful';
  readonly decidedAt: string | null;
  readonly resolvedAt: string | null;
}

export interface CooperationPartnership {
  readonly id: string;
  readonly opportunityId: string;
  readonly recognitionRecordId: string;
  readonly contestInstanceId: string;
  readonly reportId: string;
  readonly category: 'general';
  readonly formedAt: string;
  readonly status: 'active';
}

export const CONTEST_PERSONNEL_ROLES = ['event-coordinator', 'judge', 'technical-support', 'venue-support'] as const;
export type ContestPersonnelRole = (typeof CONTEST_PERSONNEL_ROLES)[number];

export interface PersonnelContestRoleProfile {
  readonly personnelId: string;
  readonly roles: readonly ContestPersonnelRole[];
}

export interface PersonnelServiceProfile {
  readonly personnelId: string;
  readonly contestSupportCapacityUnits: number;
}

export interface PersonnelAvailabilityOverride {
  readonly personnelId: string;
  readonly year: number;
  readonly month: number;
  readonly capacityUnits: number;
  readonly updatedAt: string;
}

export interface OrganizationState {
  readonly personnel: readonly PersonnelMember[];
  readonly personnelServiceProfiles: readonly PersonnelServiceProfile[];
  readonly personnelAvailabilityOverrides: readonly PersonnelAvailabilityOverride[];
  readonly personnelContestRoleProfiles: readonly PersonnelContestRoleProfile[];
  readonly experienceUnits: number;
  readonly experienceHistory: readonly OrganizationExperienceRecord[];
  readonly externalRecognitionHistory: readonly ExternalRecognitionRecord[];
  readonly cooperationOpportunities: readonly CooperationOpportunity[];
  readonly partnerships: readonly CooperationPartnership[];
}

export const createInitialOrganizationState = (
  personnel: readonly PersonnelMember[] = [],
): OrganizationState => ({
  personnel: personnel.map((person) => ({ ...person })),
  personnelServiceProfiles: personnel.map((person) => ({
    personnelId: person.id,
    contestSupportCapacityUnits: 0,
  })),
  personnelAvailabilityOverrides: [],
  personnelContestRoleProfiles: personnel.map((person) => ({ personnelId: person.id, roles: [] })),
  experienceUnits: 0,
  experienceHistory: [],
  externalRecognitionHistory: [],
  cooperationOpportunities: [],
  partnerships: [],
});
