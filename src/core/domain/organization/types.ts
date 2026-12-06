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

export interface OrganizationState {
  readonly personnel: readonly PersonnelMember[];
  readonly experienceUnits: number;
  readonly experienceHistory: readonly OrganizationExperienceRecord[];
}

export const createInitialOrganizationState = (
  personnel: readonly PersonnelMember[] = [],
): OrganizationState => ({
  personnel: personnel.map((person) => ({ ...person })),
  experienceUnits: 0,
  experienceHistory: [],
});
