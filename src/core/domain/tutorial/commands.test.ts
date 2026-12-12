import { describe, expect, it } from 'vitest';
import {
  completeOnboardingStep,
  dismissOnboarding,
  startOnboarding,
} from './commands';
import { createInitialTutorialState } from './types';

describe('onboarding lifecycle', () => {
  it('starts only once from the initial state', () => {
    const started = startOnboarding(createInitialTutorialState());
    expect(started.onboardingStatus).toBe('in-progress');
    expect(startOnboarding(started)).toEqual(started);
  });

  it('completes steps only from actual application actions', () => {
    const started = startOnboarding(createInitialTutorialState());
    const overview = completeOnboardingStep(started, 'workspace-overview');
    expect(overview).toMatchObject({
      onboardingStatus: 'in-progress',
      completedStepIds: ['workspace-overview'],
    });
    const completed = completeOnboardingStep(overview, 'create-first-contest');
    expect(completed).toMatchObject({
      onboardingStatus: 'completed',
      completedStepIds: ['workspace-overview', 'create-first-contest'],
    });
    expect(completeOnboardingStep(completed, 'create-first-contest')).toEqual(completed);
  });

  it('allows the player to dismiss onboarding permanently for this save', () => {
    const started = startOnboarding(createInitialTutorialState());
    const partial = completeOnboardingStep(started, 'workspace-overview');
    const dismissed = dismissOnboarding(partial);
    expect(dismissed).toMatchObject({
      onboardingStatus: 'dismissed',
      completedStepIds: ['workspace-overview'],
    });
    expect(startOnboarding(dismissed)).toEqual(dismissed);
    expect(completeOnboardingStep(dismissed, 'create-first-contest')).toEqual(dismissed);
  });
});
