import type { ContestDefinition } from '../../core/domain/contest/types';
import { noipContestDefinition } from './noip';

const createCspDefinition = (
  id: string,
  name: string,
  calendarEntryId: 'csp-js-preliminary' | 'csp-js-semifinal',
): ContestDefinition => ({
  ...noipContestDefinition,
  id,
  name,
  calendarEntryId,
  // A player-entered demand forecast is required when creating each CSP instance.
  // Zero here is only a template placeholder, never a shipped forecast.
  demandRules: { expectedParticipants: 0, maxDeviation: 0 },
});

export const cspContestDefinitions: readonly ContestDefinition[] = [
  createCspDefinition('csp-j-preliminary', 'CSP-J 初赛', 'csp-js-preliminary'),
  createCspDefinition('csp-j-semifinal', 'CSP-J 复赛', 'csp-js-semifinal'),
  createCspDefinition('csp-s-preliminary', 'CSP-S 初赛', 'csp-js-preliminary'),
  createCspDefinition('csp-s-semifinal', 'CSP-S 复赛', 'csp-js-semifinal'),
];

export const getCspContestDefinition = (id: string): ContestDefinition | undefined =>
  cspContestDefinitions.find((definition) => definition.id === id);
