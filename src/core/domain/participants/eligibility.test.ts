import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../../application/scenarios/starter-game';
import { registerParticipant, registerParticipantForStage, recordCompetitionResult } from './engine';
import { getParticipantEligibility } from './eligibility';

const createState = (year = 2027, month = 9) => {
  const result = createStarterGame({
    id: 'participant-eligibility-test',
    createdAt: '2026-12-12T00:00:00.000Z',
    initialTime: { year, month },
    associationName: '资格测试协会',
    rngSeed: 20261212,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const register = (state: ReturnType<typeof createState>, id: string, schoolStage: 'junior-high' | 'senior-high') => {
  const result = registerParticipant(state, { id, name: id, schoolStage }, '2027-09-01T00:00:00.000Z');
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const record = (
  state: ReturnType<typeof createState>,
  id: string,
  participantId: string,
  competitionStage: 'csp-j-preliminary' | 'csp-j-semifinal' | 'csp-s-preliminary' | 'csp-s-semifinal' | 'noip' | 'provincial-selection',
  outcome: 'formal-qualification' | 'first-prize' | 'strong-performance' | 'participated',
) => {
  const seasonStartYear = state.time.month >= 9 ? state.time.year : state.time.year - 1;
  const month = competitionStage.includes('preliminary') ? 9
    : competitionStage.includes('semifinal') ? 10
      : competitionStage === 'noip' ? 11 : 3;
  const year = competitionStage === 'provincial-selection' ? seasonStartYear + 1 : seasonStartYear;
  const eventState = { ...state, time: { year, month } };
  const timestamp = `${year}-${String(month).padStart(2, '0')}-01T00:00:00.000Z`;
  let ready = eventState;
  if (competitionStage.startsWith('csp-')) {
    const registration = registerParticipantForStage(ready, {
      id: `${id}-registration`, participantId, competitionStage,
    }, timestamp);
    if (!registration.ok) throw new Error(registration.error.message);
    ready = registration.value;
  }
  const result = recordCompetitionResult(ready, { id, participantId, competitionStage, outcome }, `${year}-${String(month).padStart(2, '0')}-01T00:01:00.000Z`);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('participant eligibility', () => {
  it('allows junior-high participants in J and S, but excludes senior-high from J', () => {
    const state = register(register(createState(), 'junior', 'junior-high'), 'senior', 'senior-high');
    expect(getParticipantEligibility(state, 'junior', 'csp-j-preliminary')?.status).toBe('formal');
    expect(getParticipantEligibility(state, 'junior', 'csp-s-preliminary')?.status).toBe('formal');
    expect(getParticipantEligibility(state, 'senior', 'csp-j-preliminary')?.status).toBe('ineligible');
    expect(getParticipantEligibility(state, 'senior', 'csp-s-preliminary')?.status).toBe('formal');
  });

  it('keeps J group terminal and does not let its result unlock NOIP', () => {
    let state = register(createState(), 'junior', 'junior-high');
    state = record(state, 'j-pre', 'junior', 'csp-j-preliminary', 'formal-qualification');
    state = record(state, 'j-final', 'junior', 'csp-j-semifinal', 'participated');
    expect(getParticipantEligibility(state, 'junior', 'noip')?.status).toBe('ineligible');
  });

  it('grants a junior-high CSP-S semifinal first-prize holder NOIP experience only', () => {
    let state = register(createState(), 'junior', 'junior-high');
    state = record(state, 's-pre', 'junior', 'csp-s-preliminary', 'formal-qualification');
    state = record(state, 's-final', 'junior', 'csp-s-semifinal', 'first-prize');
    expect(getParticipantEligibility(state, 'junior', 'noip')).toMatchObject({
      status: 'experience',
      evidenceResultId: 's-final',
    });
  });

  it('grants senior-high formal NOIP eligibility only after CSP-S formal qualification', () => {
    let state = register(createState(), 'senior', 'senior-high');
    state = record(state, 's-pre', 'senior', 'csp-s-preliminary', 'formal-qualification');
    state = record(state, 's-final', 'senior', 'csp-s-semifinal', 'formal-qualification');
    expect(getParticipantEligibility(state, 'senior', 'noip')?.status).toBe('formal');
  });

  it('passes junior-high experience eligibility forward without converting it to formal eligibility', () => {
    let state = register(createState(), 'junior', 'junior-high');
    state = record(state, 's-pre', 'junior', 'csp-s-preliminary', 'formal-qualification');
    state = record(state, 's-final', 'junior', 'csp-s-semifinal', 'first-prize');
    state = record(state, 'noip-exp', 'junior', 'noip', 'strong-performance');
    expect(getParticipantEligibility(state, 'junior', 'provincial-selection')?.status).toBe('experience');
    state = record(state, 'prov-exp', 'junior', 'provincial-selection', 'strong-performance');
    expect(getParticipantEligibility(state, 'junior', 'noi-summer-camp')?.status).toBe('experience');
    expect(getParticipantEligibility(state, 'junior', 'noi')?.status).toBe('ineligible');
  });

  it('requires an explicit formal result at each stage for the senior route', () => {
    let state = register(createState(), 'senior', 'senior-high');
    state = record(state, 's-pre', 'senior', 'csp-s-preliminary', 'formal-qualification');
    state = record(state, 's-final', 'senior', 'csp-s-semifinal', 'formal-qualification');
    state = record(state, 'noip', 'senior', 'noip', 'formal-qualification');
    expect(getParticipantEligibility(state, 'senior', 'provincial-selection')?.status).toBe('formal');
  });

  it('does not reuse qualification records from a previous season', () => {
    let state = register(createState(), 'senior', 'senior-high');
    state = record(state, 's-pre-2027', 'senior', 'csp-s-preliminary', 'formal-qualification');
    state = record(state, 's-final-2027', 'senior', 'csp-s-semifinal', 'formal-qualification');
    state = { ...state, time: { year: 2028, month: 9 } };
    expect(getParticipantEligibility(state, 'senior', 'noip')?.status).toBe('ineligible');
  });

  it('does not allow a result before its scheduled competition month', () => {
    let state = register(createState(2027, 9), 'senior', 'senior-high');
    state = record(state, 's-pre', 'senior', 'csp-s-preliminary', 'formal-qualification');
    const result = recordCompetitionResult(state, {
      id: 's-final-too-early',
      participantId: 'senior',
      competitionStage: 'csp-s-semifinal',
      outcome: 'formal-qualification',
    }, '2028-08-02T00:00:00.000Z');
    expect(result).toMatchObject({ ok: false, error: { code: 'competition-not-reached' } });
  });

  it('returns null for an unknown participant and does not mutate state', () => {
    const state = register(createState(), 'junior', 'junior-high');
    const before = JSON.stringify(state);
    expect(getParticipantEligibility(state, 'missing', 'noip')).toBeNull();
    expect(JSON.stringify(state)).toBe(before);
  });
});
