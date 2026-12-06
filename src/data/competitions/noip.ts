import type { ContestDefinition } from '../../core/domain/contest/types';

/**
 * First concrete contest template. Evaluation dimensions expose evidence only;
 * risk and experience rules are explicit, versioned inputs to the contest simulation.
 */
export const noipContestDefinition: ContestDefinition = {
  id: 'noip',
  name: '全国青少年信息学奥林匹克联赛（NOIP）',
  calendarEntryId: 'noip',
  // Abstract prototype capacity units; balance values are intentionally configurable.
  resourceRequirements: [
    { kind: 'personnel', units: 2 },
    { kind: 'equipment', units: 1 },
    { kind: 'venue', units: 1 },
  ],
  // Prototype gameplay parameters, not a claim about real NOIP enrollment.
  demandRules: { expectedParticipants: 1000, maxDeviation: 200 },
  // Neutral prototype rates until balance testing calibrates in-game currency costs.
  operatingCostRules: {
    fixedCost: 0,
    costPerParticipant: 0,
    personnelServiceCostPerUnit: 0,
    equipmentReservationCostPerUnit: 0,
    venueReservationCostPerUnit: 0,
  },
  evaluationDimensions: [
    { id: 'problem-setting-quality', label: '命题质量', source: 'problem-setting-quality' },
    { id: 'verification-status', label: '质量控制', source: 'verification-status' },
    { id: 'defect-exposure', label: '缺陷状态', source: 'defect-exposure' },
  ],
  riskRules: {
    probabilityBySeverity: { low: 0.08, medium: 0.2, high: 0.4 },
    verifiedMultiplier: 0.65,
    skippedMultiplier: 1,
    impactBySeverity: { low: 1, medium: 3, high: 6 },
  },
  experienceRules: {
    baseUnits: 4,
    scale: 3,
    scaleWeight: 2,
    complexityWeight: 3,
    qualityWeight: 5,
    completedMultiplier: 1,
    degradedMultiplier: 0.75,
    riskReductionPerUnit: 0.005,
    maxRiskReduction: 0.25,
  },
  externalImpactRules: {
    qualityBaseline: 70,
    qualityWeight: 0.1,
    completedBonus: 1,
    degradedPenalty: 1,
    notHeldPenalty: 2,
    incidentPenaltyPerImpact: 0.5,
    maxChange: 5,
    cooperationOpportunityThreshold: 3,
  },
};
