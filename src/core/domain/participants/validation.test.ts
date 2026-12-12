import { describe, expect, it } from 'vitest';
import { createInitialParticipantState } from './types';
import { isValidParticipantState } from './validation';

describe('participant state validation', () => {
  it('accepts an empty initial state', () => {
    expect(isValidParticipantState(createInitialParticipantState())).toBe(true);
  });

  it('rejects duplicate participant IDs and dangling result references', () => {
    const participant = {
      id: 'p1', name: '选手一', schoolStage: 'junior-high', provinceId: null,
      registeredAt: '2027-09-01T00:00:00.000Z',
    } as const;
    expect(isValidParticipantState({ participants: [participant, participant], results: [], registrations: [], stageRegistrations: [], provincialRegistrations: [] })).toBe(false);
    expect(isValidParticipantState({
      participants: [],
      results: [{
        id: 'r1', participantId: 'missing', seasonStartYear: 2027,
        competitionStage: 'noip', schoolStageAtTime: 'junior-high',
        participationType: 'experience', outcome: 'strong-performance', registrationId: null, contestInstanceId: null,
        recordedAt: '2027-11-01T00:00:00.000Z',
      }],
      registrations: [],
      stageRegistrations: [], provincialRegistrations: [],
    })).toBe(false);
  });

  it('rejects a senior-high participant result recorded in the J group', () => {
    const participant = {
      id: 'p1', name: '选手一', schoolStage: 'senior-high', provinceId: null,
      registeredAt: '2027-09-01T00:00:00.000Z',
    } as const;
    const result = {
      id: 'r1', participantId: 'p1', seasonStartYear: 2027,
      competitionStage: 'csp-j-preliminary', schoolStageAtTime: 'senior-high',
      participationType: 'formal', outcome: 'participated', registrationId: null, contestInstanceId: null,
      recordedAt: '2027-09-15T00:00:00.000Z',
    } as const;
    expect(isValidParticipantState({ participants: [participant], results: [result], registrations: [], stageRegistrations: [], provincialRegistrations: [] })).toBe(false);
  });

  it('requires new CSP result provenance to match its frozen stage registration', () => {
    const participant = {
      id: 'p1', name: '选手一', schoolStage: 'junior-high', provinceId: null,
      registeredAt: '2027-09-01T00:00:00.000Z',
    } as const;
    const registration = {
      id: 'csp-registration', participantId: 'p1',
      competitionStage: 'csp-s-preliminary', seasonStartYear: 2027,
      schoolStageAtRegistration: 'junior-high', participationType: 'formal',
      eligibilityEvidenceResultId: null, registeredAt: '2027-09-02T00:00:00.000Z',
    } as const;
    const result = {
      id: 'csp-result', participantId: 'p1', seasonStartYear: 2027,
      competitionStage: 'csp-s-preliminary', schoolStageAtTime: 'junior-high',
      participationType: 'formal', outcome: 'formal-qualification',
      registrationId: 'csp-registration', contestInstanceId: null, recordedAt: '2027-09-03T00:00:00.000Z',
    } as const;
    const state = { participants: [participant], results: [result], registrations: [], stageRegistrations: [registration], provincialRegistrations: [] };
    expect(isValidParticipantState(state)).toBe(true);
    expect(isValidParticipantState({
      ...state,
      results: [{ ...result, registrationId: 'missing-registration' }],
    })).toBe(false);
    expect(isValidParticipantState({
      ...state,
      results: [{ ...result, schoolStageAtTime: 'senior-high' }],
    })).toBe(false);
  });

  it('rejects duplicate result records for the same stage and season', () => {
    const participant = {
      id: 'p1', name: '选手一', schoolStage: 'junior-high', provinceId: null,
      registeredAt: '2027-09-01T00:00:00.000Z',
    } as const;
    const result = {
      id: 'r1', participantId: 'p1', seasonStartYear: 2027,
      competitionStage: 'csp-s-semifinal', schoolStageAtTime: 'junior-high',
      participationType: 'formal', outcome: 'first-prize', registrationId: null, contestInstanceId: null,
      recordedAt: '2027-10-01T00:00:00.000Z',
    } as const;
    expect(isValidParticipantState({ participants: [participant], results: [result, { ...result, id: 'r2' }], registrations: [], stageRegistrations: [], provincialRegistrations: [] })).toBe(false);
  });

  it('validates province-scoped registration identity and frozen NOIP evidence', () => {
    const participant = {
      id: 'p1', name: '正式选手', schoolStage: 'senior-high', provinceId: 'province-a',
      registeredAt: '2027-07-01T00:00:00.000Z',
    } as const;
    const evidence = {
      id: 'noip-result', participantId: 'p1', seasonStartYear: 2027,
      competitionStage: 'noip', schoolStageAtTime: 'senior-high',
      participationType: 'formal', outcome: 'formal-qualification',
      registrationId: null, contestInstanceId: null,
      recordedAt: '2027-11-20T00:00:00.000Z',
    } as const;
    const registration = {
      id: 'provincial-registration', participantId: 'p1',
      contestInstanceId: 'provincial-selection-province-a-2027',
      competitionStage: 'provincial-selection', seasonStartYear: 2027,
      provinceId: 'province-a', provinceName: '测试省',
      schoolStageAtRegistration: 'senior-high', participationType: 'formal',
      eligibilityEvidenceResultId: 'noip-result', registeredAt: '2027-12-01T00:00:00.000Z',
    } as const;
    const state = {
      participants: [participant], results: [evidence], registrations: [],
      stageRegistrations: [], provincialRegistrations: [registration],
    };
    expect(isValidParticipantState(state)).toBe(true);
    expect(isValidParticipantState({
      ...state,
      provincialRegistrations: [{ ...registration, provinceId: 'province-b' }],
    })).toBe(true);
    expect(isValidParticipantState({
      ...state,
      provincialRegistrations: [{ ...registration, participationType: 'experience' }],
    })).toBe(false);
  });

  it('requires provincial result provenance to match its registration and contest instance', () => {
    const participant = {
      id: 'p1', name: '正式选手', schoolStage: 'senior-high', provinceId: 'province-a',
      registeredAt: '2027-07-01T00:00:00.000Z',
    } as const;
    const evidence = {
      id: 'noip-result', participantId: 'p1', seasonStartYear: 2027,
      competitionStage: 'noip', schoolStageAtTime: 'senior-high',
      participationType: 'formal', outcome: 'formal-qualification',
      registrationId: null, contestInstanceId: null,
      recordedAt: '2027-11-20T00:00:00.000Z',
    } as const;
    const registration = {
      id: 'provincial-registration', participantId: 'p1',
      contestInstanceId: 'provincial-selection-province-a-2027',
      competitionStage: 'provincial-selection', seasonStartYear: 2027,
      provinceId: 'province-a', provinceName: '测试省',
      schoolStageAtRegistration: 'senior-high', participationType: 'formal',
      eligibilityEvidenceResultId: 'noip-result', registeredAt: '2027-12-01T00:00:00.000Z',
    } as const;
    const result = {
      id: 'provincial-result', participantId: 'p1', seasonStartYear: 2027,
      competitionStage: 'provincial-selection', schoolStageAtTime: 'senior-high',
      participationType: 'formal', outcome: 'formal-qualification',
      registrationId: 'provincial-registration',
      contestInstanceId: 'provincial-selection-province-a-2027',
      recordedAt: '2028-03-02T00:00:00.000Z',
    } as const;
    const state = {
      participants: [participant], results: [evidence, result], registrations: [],
      stageRegistrations: [], provincialRegistrations: [registration],
    };
    expect(isValidParticipantState(state)).toBe(true);
    expect(isValidParticipantState({
      ...state,
      results: [evidence, { ...result, contestInstanceId: 'provincial-selection-province-b-2027' }],
    })).toBe(false);
  });

});
