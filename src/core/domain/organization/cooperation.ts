import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';

export type CooperationDecision = 'pursue' | 'decline';

export type CooperationDecisionError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-decision'; readonly message: string }
  | { readonly code: 'opportunity-not-found'; readonly message: string }
  | { readonly code: 'opportunity-already-decided'; readonly message: string };

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

/** Apply a one-time player decision without implying that a partnership or resource transfer has occurred. */
export const decideCooperationOpportunity = (
  state: GameState,
  opportunityId: string,
  decision: CooperationDecision,
  occurredAt: string,
): Result<GameState, CooperationDecisionError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Cooperation opportunities cannot be handled during monthly resolution.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be a canonical ISO timestamp.' });
  }
  if (decision !== 'pursue' && decision !== 'decline') {
    return err({ code: 'invalid-decision', message: 'Decision must be pursue or decline.' });
  }

  const opportunity = state.organization.cooperationOpportunities.find((item) => item.id === opportunityId);
  if (!opportunity) {
    return err({ code: 'opportunity-not-found', message: `Cooperation opportunity ${opportunityId} does not exist.` });
  }
  if (opportunity.status !== 'available') {
    return err({ code: 'opportunity-already-decided', message: 'This cooperation opportunity has already been handled.' });
  }
  if (Date.parse(occurredAt) < Date.parse(opportunity.createdAt)) {
    return err({ code: 'invalid-timestamp', message: 'A decision cannot precede the creation of its opportunity.' });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    organization: {
      ...state.organization,
      cooperationOpportunities: state.organization.cooperationOpportunities.map((item) =>
        item.id === opportunityId
          ? { ...item, status: decision === 'pursue' ? 'pursuing' as const : 'declined' as const, decidedAt: occurredAt }
          : item,
      ),
    },
  });
};


export type CooperationOutcome = 'established' | 'unsuccessful';

export type CooperationOutcomeError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-outcome'; readonly message: string }
  | { readonly code: 'opportunity-not-found'; readonly message: string }
  | { readonly code: 'opportunity-not-pursuing'; readonly message: string };

/**
 * Record an outcome supplied by the external negotiation simulation.
 * This is not a player-selectable success/failure action and does not grant resources.
 */
export const recordCooperationOutcome = (
  state: GameState,
  opportunityId: string,
  outcome: CooperationOutcome,
  occurredAt: string,
): Result<GameState, CooperationOutcomeError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Cooperation outcomes cannot be recorded during monthly resolution.' });
  }
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be a canonical ISO timestamp.' });
  }
  if (outcome !== 'established' && outcome !== 'unsuccessful') {
    return err({ code: 'invalid-outcome', message: 'Outcome must be established or unsuccessful.' });
  }

  const opportunity = state.organization.cooperationOpportunities.find((item) => item.id === opportunityId);
  if (!opportunity) {
    return err({ code: 'opportunity-not-found', message: `Cooperation opportunity ${opportunityId} does not exist.` });
  }
  if (opportunity.status !== 'pursuing' || opportunity.decidedAt === null) {
    return err({ code: 'opportunity-not-pursuing', message: 'Only a pursued cooperation opportunity can receive a negotiation outcome.' });
  }
  if (Date.parse(occurredAt) < Date.parse(opportunity.decidedAt)) {
    return err({ code: 'invalid-timestamp', message: 'A negotiation outcome cannot precede the follow-up decision.' });
  }

  const partnership = outcome === 'established' ? {
    id: `partnership:${opportunity.id}`,
    opportunityId: opportunity.id,
    recognitionRecordId: opportunity.recognitionRecordId,
    contestInstanceId: opportunity.contestInstanceId,
    reportId: opportunity.reportId,
    category: opportunity.category,
    formedAt: occurredAt,
    status: 'active' as const,
  } : null;

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    organization: {
      ...state.organization,
      cooperationOpportunities: state.organization.cooperationOpportunities.map((item) =>
        item.id === opportunityId ? { ...item, status: outcome, resolvedAt: occurredAt } : item,
      ),
      partnerships: partnership === null
        ? state.organization.partnerships
        : [...state.organization.partnerships, partnership],
    },
  });
};
