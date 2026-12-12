import type { TutorialState, OnboardingStepId } from './types';
import { ONBOARDING_STEP_IDS } from './types';

export const startOnboarding = (state: TutorialState): TutorialState => {
  if (state.onboardingStatus !== 'not-started') return state;
  return { ...state, onboardingStatus: 'in-progress' };
};

export const completeOnboardingStep = (
  state: TutorialState,
  stepId: OnboardingStepId,
): TutorialState => {
  if (state.onboardingStatus !== 'in-progress' || state.completedStepIds.includes(stepId)) return state;

  const completedStepIds = [...state.completedStepIds, stepId];
  const onboardingStatus = ONBOARDING_STEP_IDS.every((id) => completedStepIds.includes(id))
    ? 'completed'
    : 'in-progress';

  return { onboardingStatus, completedStepIds };
};

export const dismissOnboarding = (state: TutorialState): TutorialState => {
  if (state.onboardingStatus !== 'in-progress' && state.onboardingStatus !== 'not-started') return state;
  return { ...state, onboardingStatus: 'dismissed' };
};
