import type { ContestDefinition } from '../../core/domain/contest/types';
import { noipContestDefinition } from './noip';

/**
 * Creates a province-scoped provincial-selection template.
 * Demand remains an explicit player input on each instance; the template's
 * zero values are placeholders only and are never treated as a forecast.
 */
export const createProvincialSelectionContestDefinition = (
  provinceId: string,
  provinceName: string,
): ContestDefinition => ({
  ...noipContestDefinition,
  id: `provincial-selection-${provinceId}`,
  name: `${provinceName} 省选`,
  calendarEntryId: 'provincial-selection',
  demandRules: { expectedParticipants: 0, maxDeviation: 0 },
});
