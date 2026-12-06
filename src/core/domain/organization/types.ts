export interface PersonnelMember {
  readonly id: string;
  readonly name: string;
  readonly problemSettingSkill: number;
  readonly stability: number;
}

export interface OrganizationState {
  readonly personnel: readonly PersonnelMember[];
}

export const createInitialOrganizationState = (
  personnel: readonly PersonnelMember[] = [],
): OrganizationState => ({
  personnel: personnel.map((person) => ({ ...person })),
});
