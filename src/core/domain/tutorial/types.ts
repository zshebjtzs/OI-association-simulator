export const ONBOARDING_STEP_IDS = [
  'workspace-overview',
  'create-first-contest',
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];
export type OnboardingStatus = 'not-started' | 'in-progress' | 'completed' | 'dismissed';

export interface TutorialState {
  readonly onboardingStatus: OnboardingStatus;
  readonly completedStepIds: readonly OnboardingStepId[];
}

export const createInitialTutorialState = (): TutorialState => ({
  onboardingStatus: 'not-started',
  completedStepIds: [],
});

export const createLegacyTutorialState = (): TutorialState => ({
  onboardingStatus: 'dismissed',
  completedStepIds: [],
});

export const isValidTutorialState = (value: unknown): value is TutorialState => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  const keys = Reflect.ownKeys(candidate);
  if (
    keys.length !== 2 ||
    !keys.includes('onboardingStatus') ||
    !keys.includes('completedStepIds') ||
    !['not-started', 'in-progress', 'completed', 'dismissed'].includes(String(candidate.onboardingStatus)) ||
    !Array.isArray(candidate.completedStepIds)
  ) return false;

  const completed = candidate.completedStepIds;
  if (
    completed.some((id) => typeof id !== 'string' || !ONBOARDING_STEP_IDS.includes(id as OnboardingStepId)) ||
    new Set(completed).size !== completed.length
  ) return false;

  if (candidate.onboardingStatus === 'not-started' && completed.length > 0) return false;
  if (candidate.onboardingStatus === 'completed' && ONBOARDING_STEP_IDS.some((id) => !completed.includes(id))) return false;
  return true;
};
