import { describe, expect, it } from 'vitest';
import {
  createInitialTutorialState,
  createLegacyTutorialState,
  isValidTutorialState,
} from './types';

describe('tutorial state validation', () => {
  it('accepts initial and legacy tutorial states', () => {
    expect(isValidTutorialState(createInitialTutorialState())).toBe(true);
    expect(isValidTutorialState(createLegacyTutorialState())).toBe(true);
  });

  it('rejects unknown, duplicate, and impossible completion steps', () => {
    expect(isValidTutorialState({
      onboardingStatus: 'in-progress',
      completedStepIds: ['unknown-step'],
    })).toBe(false);
    expect(isValidTutorialState({
      onboardingStatus: 'in-progress',
      completedStepIds: ['workspace-overview', 'workspace-overview'],
    })).toBe(false);
    expect(isValidTutorialState({
      onboardingStatus: 'completed',
      completedStepIds: ['workspace-overview'],
    })).toBe(false);
    expect(isValidTutorialState({
      onboardingStatus: 'not-started',
      completedStepIds: ['workspace-overview'],
    })).toBe(false);
  });
});
