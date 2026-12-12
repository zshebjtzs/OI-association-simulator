import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../../application/scenarios/starter-game';
import { registerParticipant, registerParticipantForStage, registerParticipantForProvincialSelection, setParticipantProvince, recordCompetitionResult } from './engine';
import { getParticipantEligibility } from './eligibility';
import { cspContestDefinitions } from '../../../data/competitions/csp';
import { createProvincialSelectionContestDefinition } from '../../../data/competitions/provincial-selection';
import { executeRegionalCommand } from '../../application/commands/regional-command';

const createState = (year = 2027, month = 7) => {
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
  const result = registerParticipant(state, { id, name: id, schoolStage }, `${state.time.year}-${String(state.time.month).padStart(2, '0')}-01T00:00:00.000Z`);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const setCspContest = (
  state: ReturnType<typeof createState>,
  stage: 'csp-j-preliminary' | 'csp-j-semifinal' | 'csp-s-preliminary' | 'csp-s-semifinal',
  seasonStartYear: number,
  status: 'planned' | 'completed',
) => {
  const definition = cspContestDefinitions.find((item) => item.id === stage);
  if (!definition) throw new Error('CSP definition missing');
  const id = `${stage}-${seasonStartYear}`;
  const reportId = `report-${id}`;
  const month = stage.endsWith('preliminary') ? 9 : 10;
  const instance = {
    id, definitionId: stage, definitionSnapshot: { ...definition, demandRules: { expectedParticipants: 100, maxDeviation: 10 } },
    seasonId: `${seasonStartYear}-${seasonStartYear + 1}`, seasonStartYear,
    calendarEntryId: definition.calendarEntryId, scheduledAt: { year: seasonStartYear, month },
    problemSettingProjectId: `${stage}-project-${seasonStartYear}`, staffingAssignments: [],
    status, resultReportId: status === 'completed' ? reportId : null,
  };
  const reports = state.contests.reports.filter((item) => item.contestInstanceId !== id);
  const nextReports = status === 'completed'
    ? [...reports, { id: reportId, contestInstanceId: id, generatedAt: `${seasonStartYear}-${String(month).padStart(2, '0')}-01T00:00:00.000Z` } as never]
    : reports;
  return {
    ...state,
    contests: {
      ...state.contests,
      instances: [...state.contests.instances.filter((item) => item.id !== id), instance as never],
      reports: nextReports,
    },
  } as ReturnType<typeof createState>;
};


const prepareProvincialSelection = (
  state: ReturnType<typeof createState>,
  participantId: string,
  seasonStartYear: number,
  status: 'planned' | 'completed',
) => {
  const provinceId = 'province-a';
  let next = state;
  if (!next.resources.regional.provinces.some((item) => item.id === provinceId)) {
    const created = executeRegionalCommand(next, {
      type: 'regional.create-province', id: provinceId, name: '测试省',
      commissionerName: '省特派员', occurredAt: new Date(Date.parse(next.meta.updatedAt) + 1000).toISOString(),
    });
    if (!created.ok) throw new Error(created.error.message);
    next = created.value;
  }
  const participant = next.participants.participants.find((item) => item.id === participantId);
  if (participant?.provinceId !== provinceId) {
    const assigned = setParticipantProvince(next, { participantId, provinceId }, new Date(Date.parse(next.meta.updatedAt) + 1000).toISOString());
    if (!assigned.ok) throw new Error(assigned.error.message);
    next = assigned.value;
  }
  const definition = createProvincialSelectionContestDefinition(provinceId, '测试省');
  const id = `provincial-selection-${provinceId}-${seasonStartYear}`;
  const reportId = `report-${id}`;
  const instance = {
    id, definitionId: definition.id, definitionSnapshot: definition,
    seasonId: `${seasonStartYear}-${seasonStartYear + 1}`, seasonStartYear,
    calendarEntryId: definition.calendarEntryId,
    scheduledAt: { year: seasonStartYear + 1, month: 3 },
    problemSettingProjectId: `project-${id}`, staffingAssignments: [],
    status, resultReportId: status === 'completed' ? reportId : null,
  };
  const reports = next.contests.reports.filter((item) => item.contestInstanceId !== id);
  next = {
    ...next,
    contests: {
      ...next.contests,
      instances: [...next.contests.instances.filter((item) => item.id !== id), instance as never],
      reports: status === 'completed'
        ? [...reports, { id: reportId, contestInstanceId: id, generatedAt: `${seasonStartYear + 1}-03-01T00:00:00.000Z` } as never]
        : reports,
    },
  };
  return { state: next, contestInstanceId: id };
};

const record = (
  state: ReturnType<typeof createState>,
  id: string,
  participantId: string,
  competitionStage: 'csp-j-preliminary' | 'csp-j-semifinal' | 'csp-s-preliminary' | 'csp-s-semifinal' | 'noip' | 'provincial-selection',
  outcome: 'formal-qualification' | 'first-prize' | 'strong-performance' | 'participated',
) => {
  const month = competitionStage.includes('preliminary') ? 9
    : competitionStage.includes('semifinal') ? 10
      : competitionStage === 'noip' ? 11 : 3;
  const isCsp = competitionStage.startsWith('csp-');
  const seasonStartYear = isCsp
    ? (state.time.month < month ? state.time.year : state.time.year + 1)
    : (state.time.month >= 9 ? state.time.year : state.time.year - 1);
  const year = competitionStage === 'provincial-selection' ? seasonStartYear + 1 : seasonStartYear;
  let ready = state;
  let contestInstanceId: string | undefined;
  if (isCsp) {
    const stage = competitionStage as 'csp-j-preliminary' | 'csp-j-semifinal' | 'csp-s-preliminary' | 'csp-s-semifinal';
    contestInstanceId = `${stage}-${seasonStartYear}`;
    ready = setCspContest(ready, stage, seasonStartYear, 'planned');
    const registration = registerParticipantForStage(ready, {
      id: `${id}-registration`, participantId, competitionStage: stage,
    }, `${state.time.year}-${String(state.time.month).padStart(2, '0')}-15T00:00:00.000Z`);
    if (!registration.ok) throw new Error(registration.error.message);
    ready = setCspContest({ ...registration.value, time: { year, month } }, stage, seasonStartYear, 'completed');
  } else if (competitionStage === 'provincial-selection') {
    const prepared = prepareProvincialSelection(ready, participantId, seasonStartYear, 'planned');
    const registration = registerParticipantForProvincialSelection(prepared.state, {
      id: `${id}-registration`, participantId, contestInstanceId: prepared.contestInstanceId,
    }, `${state.time.year}-12-01T00:00:00.000Z`);
    if (!registration.ok) throw new Error(registration.error.message);
    ready = prepareProvincialSelection({ ...registration.value, time: { year, month } }, participantId, seasonStartYear, 'completed').state;
    contestInstanceId = prepared.contestInstanceId;
  } else {
    ready = { ...ready, time: { year, month } };
  }
  const result = recordCompetitionResult(ready, {
    id, participantId, competitionStage, outcome,
    ...(contestInstanceId ? { contestInstanceId } : {}),
  }, `${year}-${String(month).padStart(2, '0')}-02T00:01:00.000Z`);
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
    let state = register(createState(2027, 7), 'senior', 'senior-high');
    state = record(state, 's-pre', 'senior', 'csp-s-preliminary', 'formal-qualification');
    const result = recordCompetitionResult(state, {
      id: 's-final-too-early',
      participantId: 'senior',
      competitionStage: 'csp-s-semifinal',
      outcome: 'formal-qualification',
    }, '2028-08-02T00:00:00.000Z');
    expect(result).toMatchObject({ ok: false, error: { code: 'competition-not-reached' } });
  });

  it('requires a matching CSP registration before recording a new result and freezes its evidence', () => {
    let state = register(createState(), 'junior', 'junior-high');
    expect(recordCompetitionResult(state, {
      id: 'unregistered-result', participantId: 'junior',
      competitionStage: 'csp-j-preliminary', outcome: 'formal-qualification',
    }, '2027-09-02T00:00:00.000Z')).toMatchObject({
      ok: false, error: { code: 'not-registered' },
    });

    state = setCspContest(state, 'csp-j-preliminary', 2027, 'planned');
    const registration = registerParticipantForStage(state, {
      id: 'j-pre-registration', participantId: 'junior', competitionStage: 'csp-j-preliminary',
    }, '2027-07-20T00:00:00.000Z');
    expect(registration.ok).toBe(true);
    if (!registration.ok) return;
    state = registration.value;
    const duringContestMonth = { ...state, time: { year: 2027, month: 9 } };
    expect(recordCompetitionResult(duringContestMonth, {
      id: 'j-pre-result-before-execution', participantId: 'junior',
      competitionStage: 'csp-j-preliminary', outcome: 'formal-qualification',
      contestInstanceId: 'csp-j-preliminary-2027',
    }, '2027-09-02T00:00:00.000Z')).toMatchObject({
      ok: false, error: { code: 'competition-not-reached' },
    });
    expect(registerParticipantForStage(state, {
      id: 'j-pre-registration-duplicate', participantId: 'junior', competitionStage: 'csp-j-preliminary',
    }, '2027-07-21T00:00:00.000Z')).toMatchObject({
      ok: false, error: { code: 'duplicate-registration' },
    });
    state = setCspContest({ ...state, time: { year: 2027, month: 9 } }, 'csp-j-preliminary', 2027, 'completed');
    const result = recordCompetitionResult(state, {
      id: 'j-pre-result', participantId: 'junior',
      competitionStage: 'csp-j-preliminary', outcome: 'formal-qualification',
      contestInstanceId: 'csp-j-preliminary-2027',
    }, '2027-09-02T00:00:00.000Z');
    expect(result).toMatchObject({
      ok: true,
      value: { participants: { results: [{ registrationId: 'j-pre-registration' }] } },
    });
  });

  it('requires the matching preliminary qualification and closes stage registration after its month', () => {
    const junior = setCspContest(register(createState(), 'junior', 'junior-high'), 'csp-j-semifinal', 2027, 'planned');
    expect(registerParticipantForStage(junior, {
      id: 'j-semifinal-no-evidence', participantId: 'junior', competitionStage: 'csp-j-semifinal',
    }, '2027-09-01T00:00:00.000Z')).toMatchObject({
      ok: false, error: { code: 'not-eligible' },
    });
    const senior = setCspContest(register(createState(), 'senior', 'senior-high'), 'csp-j-preliminary', 2027, 'planned');
    expect(registerParticipantForStage(senior, {
      id: 'j-pre-senior', participantId: 'senior', competitionStage: 'csp-j-preliminary',
    }, '2027-09-01T00:00:00.000Z')).toMatchObject({
      ok: false, error: { code: 'not-eligible' },
    });
    const closed = { ...junior, time: { year: 2027, month: 10 } };
    expect(registerParticipantForStage(closed, {
      id: 'late-j-pre', participantId: 'junior', competitionStage: 'csp-j-preliminary',
    }, '2027-10-01T00:00:00.000Z')).toMatchObject({
      ok: false, error: { code: 'stage-not-open' },
    });
  });

  it('returns null for an unknown participant and does not mutate state', () => {
    const state = register(createState(), 'junior', 'junior-high');
    const before = JSON.stringify(state);
    expect(getParticipantEligibility(state, 'missing', 'noip')).toBeNull();
    expect(JSON.stringify(state)).toBe(before);
  });

  it('requires matching provincial ownership, registration, and a completed provincial report', () => {
    let state = register(createState(), 'senior', 'senior-high');
    state = record(state, 's-pre', 'senior', 'csp-s-preliminary', 'formal-qualification');
    state = record(state, 's-final', 'senior', 'csp-s-semifinal', 'formal-qualification');
    state = record(state, 'noip-formal', 'senior', 'noip', 'formal-qualification');
    const prepared = prepareProvincialSelection(state, 'senior', 2027, 'planned');
    const provinceB = executeRegionalCommand(prepared.state, {
      type: 'regional.create-province', id: 'province-b', name: '另一个省',
      commissionerName: '省特派员 B', occurredAt: new Date(Date.parse(prepared.state.meta.updatedAt) + 1000).toISOString(),
    });
    expect(provinceB.ok).toBe(true);
    if (!provinceB.ok) return;
    const moved = setParticipantProvince(provinceB.value, { participantId: 'senior', provinceId: 'province-b' },
      new Date(Date.parse(provinceB.value.meta.updatedAt) + 1000).toISOString());
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(registerParticipantForProvincialSelection(moved.value, {
      id: 'cross-province-registration', participantId: 'senior',
      contestInstanceId: prepared.contestInstanceId,
    }, '2027-12-01T00:00:00.000Z')).toMatchObject({ ok: false, error: { code: 'not-eligible' } });

    const assignedBack = setParticipantProvince(moved.value, { participantId: 'senior', provinceId: 'province-a' },
      '2027-12-02T00:00:00.000Z');
    expect(assignedBack.ok).toBe(true);
    if (!assignedBack.ok) return;
    const registration = registerParticipantForProvincialSelection(assignedBack.value, {
      id: 'valid-provincial-registration', participantId: 'senior',
      contestInstanceId: prepared.contestInstanceId,
    }, '2027-12-03T00:00:00.000Z');
    expect(registration.ok).toBe(true);
    if (!registration.ok) return;
    const duringContest = { ...registration.value, time: { year: 2028, month: 3 } };
    expect(recordCompetitionResult(duringContest, {
      id: 'provincial-result-too-early', participantId: 'senior',
      competitionStage: 'provincial-selection', outcome: 'formal-qualification',
      contestInstanceId: prepared.contestInstanceId,
    }, '2028-03-02T00:01:00.000Z')).toMatchObject({
      ok: false, error: { code: 'competition-not-reached' },
    });
    const completed = prepareProvincialSelection(duringContest, 'senior', 2027, 'completed').state;
    const result = recordCompetitionResult(completed, {
      id: 'provincial-result', participantId: 'senior',
      competitionStage: 'provincial-selection', outcome: 'formal-qualification',
      contestInstanceId: prepared.contestInstanceId,
    }, '2028-03-02T00:01:00.000Z');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.participants.results).toEqual(expect.arrayContaining([
        expect.objectContaining({
          id: 'provincial-result',
          registrationId: 'valid-provincial-registration',
          contestInstanceId: prepared.contestInstanceId,
        }),
      ]));
    }
  });

});
