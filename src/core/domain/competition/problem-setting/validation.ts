import { isValidGameTime } from '../../shared/game-time';
import type { GameTime } from '../../shared/game-time';
import type {
  CompetitionState,
  DefectSeverity,
  DefectType,
  ProblemSetDefect,
  ProblemSetResult,
  ProblemSettingProject,
  ProblemSettingRules,
} from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);

const isStringArray = (value: unknown): value is readonly string[] =>
  isDenseArray(value) && value.every((item) => typeof item === 'string' && item.trim().length > 0);

const isProbability = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

const isNonNegativeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isUnitSum = (values: readonly number[]): boolean =>
  Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) < 1e-9;

const isRulesRecord = (value: unknown): value is ProblemSettingRules => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['quality', 'difficulty', 'defects', 'verification']) ||
    !isRecord(value.quality) ||
    !hasExactKeys(value.quality, [
      'skillWeight',
      'stabilityWeight',
      'leaderInfluence',
      'durationBonusPerMonth',
      'maxDurationBonusMonths',
      'randomAmplitude',
    ]) ||
    !isRecord(value.difficulty) ||
    !hasExactKeys(value.difficulty, ['easy', 'medium', 'hard', 'randomShift']) ||
    !isRecord(value.defects) ||
    !hasExactKeys(value.defects, ['probability', 'severityWeights', 'stabilityMitigation']) ||
    !isRecord(value.defects.probability) ||
    !hasExactKeys(value.defects.probability, ['data', 'statement', 'difficulty', 'quality']) ||
    !isRecord(value.defects.severityWeights) ||
    !hasExactKeys(value.defects.severityWeights, ['low', 'medium', 'high']) ||
    !isRecord(value.verification) ||
    !hasExactKeys(value.verification, ['detectionProbability', 'verificationCostUnits', 'correctionCostUnits']) ||
    !isRecord(value.verification.detectionProbability) ||
    !hasExactKeys(value.verification.detectionProbability, ['low', 'medium', 'high'])
  ) {
    return false;
  }

  const quality = value.quality;
  const difficulty = value.difficulty;
  const defects = value.defects;
  const probability = defects.probability as Record<string, unknown>;
  const severityWeights = defects.severityWeights as Record<string, unknown>;
  const verification = value.verification;
  const detection = verification.detectionProbability as Record<string, unknown>;

  return (
    isProbability(quality.skillWeight) &&
    isProbability(quality.stabilityWeight) &&
    isUnitSum([quality.skillWeight, quality.stabilityWeight]) &&
    isProbability(quality.leaderInfluence) &&
    isNonNegativeNumber(quality.durationBonusPerMonth) &&
    typeof quality.maxDurationBonusMonths === 'number' &&
    Number.isSafeInteger(quality.maxDurationBonusMonths) &&
    quality.maxDurationBonusMonths >= 1 &&
    typeof quality.randomAmplitude === 'number' &&
    Number.isSafeInteger(quality.randomAmplitude) &&
    quality.randomAmplitude >= 0 &&
    quality.randomAmplitude <= 100 &&
    typeof difficulty.easy === 'number' &&
    Number.isSafeInteger(difficulty.easy) &&
    difficulty.easy >= 0 &&
    typeof difficulty.medium === 'number' &&
    Number.isSafeInteger(difficulty.medium) &&
    difficulty.medium >= 0 &&
    typeof difficulty.hard === 'number' &&
    Number.isSafeInteger(difficulty.hard) &&
    difficulty.hard >= 0 &&
    difficulty.easy + difficulty.medium + difficulty.hard === 100 &&
    typeof difficulty.randomShift === 'number' &&
    Number.isSafeInteger(difficulty.randomShift) &&
    difficulty.randomShift >= 0 &&
    difficulty.randomShift <= 50 &&
    isProbability(probability.data) &&
    isProbability(probability.statement) &&
    isProbability(probability.difficulty) &&
    isProbability(probability.quality) &&
    isProbability(defects.stabilityMitigation) &&
    isProbability(severityWeights.low) &&
    isProbability(severityWeights.medium) &&
    isProbability(severityWeights.high) &&
    isUnitSum([severityWeights.low, severityWeights.medium, severityWeights.high]) &&
    isProbability(detection.low) &&
    isProbability(detection.medium) &&
    isProbability(detection.high) &&
    isNonNegativeNumber(verification.verificationCostUnits) &&
    isNonNegativeNumber(verification.correctionCostUnits)
  );
};

export const isValidProblemSettingRules = (value: unknown): value is ProblemSettingRules =>
  isRulesRecord(value);

const isDefect = (value: unknown): value is ProblemSetDefect => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['id', 'type', 'severity', 'status']) ||
    typeof value.id !== 'string' ||
    value.id.trim().length === 0
  ) {
    return false;
  }

  const types: readonly DefectType[] = ['data', 'statement', 'difficulty', 'quality'];
  const severities: readonly DefectSeverity[] = ['low', 'medium', 'high'];
  return (
    types.includes(value.type as DefectType) &&
    severities.includes(value.severity as DefectSeverity) &&
    (value.status === 'latent' || value.status === 'discovered' || value.status === 'fixed')
  );
};

const isProblemSetResult = (value: unknown): value is ProblemSetResult => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['qualityScore', 'difficultyDistribution', 'defects']) ||
    typeof value.qualityScore !== 'number' ||
    !Number.isFinite(value.qualityScore) ||
    value.qualityScore < 0 ||
    value.qualityScore > 100 ||
    !isRecord(value.difficultyDistribution) ||
    !hasExactKeys(value.difficultyDistribution, ['easy', 'medium', 'hard']) ||
    !isDenseArray(value.defects) ||
    !value.defects.every(isDefect)
  ) {
    return false;
  }

  const distribution = value.difficultyDistribution;
  const defects = value.defects as readonly ProblemSetDefect[];
  if (
    !['easy', 'medium', 'hard'].every((key) =>
      typeof distribution[key] === 'number' &&
      Number.isSafeInteger(distribution[key]) &&
      (distribution[key] as number) >= 0,
    )
  ) {
    return false;
  }

  const easy = distribution.easy as number;
  const medium = distribution.medium as number;
  const hard = distribution.hard as number;

  return (
    easy + medium + hard === 100 &&
    new Set(defects.map((defect) => defect.id)).size === defects.length
  );
};

const isNullableGameTime = (value: unknown): value is GameTime | null =>
  value === null ||
  (isRecord(value) &&
    hasExactKeys(value, ['year', 'month']) &&
    isValidGameTime(value));

const addMonths = (time: GameTime, months: number): GameTime => {
  const absoluteMonth = time.year * 12 + (time.month - 1) + months;
  return {
    year: Math.floor(absoluteMonth / 12),
    month: (absoluteMonth % 12) + 1,
  };
};

export const isValidProblemSettingProject = (value: unknown): value is ProblemSettingProject => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'id',
      'competitionId',
      'title',
      'teamMemberIds',
      'leaderId',
      'durationMonths',
      'rules',
      'status',
      'startedAt',
      'dueAt',
      'result',
      'verificationStatus',
      'resourceCostUnits',
    ]) ||
    typeof value.id !== 'string' ||
    value.id.trim().length === 0 ||
    typeof value.competitionId !== 'string' ||
    value.competitionId.trim().length === 0 ||
    typeof value.title !== 'string' ||
    value.title.trim().length === 0 ||
    !isStringArray(value.teamMemberIds) ||
    new Set(value.teamMemberIds).size !== value.teamMemberIds.length ||
    typeof value.leaderId !== 'string' ||
    !value.teamMemberIds.includes(value.leaderId) ||
    typeof value.durationMonths !== 'number' ||
    !Number.isSafeInteger(value.durationMonths) ||
    value.durationMonths < 1 ||
    !isValidProblemSettingRules(value.rules) ||
    !['planned', 'working', 'awaiting-verification', 'awaiting-corrections', 'ready'].includes(String(value.status)) ||
    !isNullableGameTime(value.startedAt) ||
    !isNullableGameTime(value.dueAt) ||
    (value.result !== null && !isProblemSetResult(value.result)) ||
    !['not-started', 'completed', 'skipped'].includes(String(value.verificationStatus)) ||
    !isNonNegativeNumber(value.resourceCostUnits)
  ) {
    return false;
  }

  const status = value.status;
  const startedAt = value.startedAt as GameTime | null;
  const dueAt = value.dueAt as GameTime | null;
  const result = value.result as ProblemSetResult | null;
  const verificationStatus = value.verificationStatus;
  const resourceCostUnits = value.resourceCostUnits as number;
  const hasDates = startedAt !== null && dueAt !== null;
  const hasResult = result !== null;
  const discoveredCount = result?.defects.filter((defect) => defect.status === 'discovered').length ?? 0;

  if (hasDates && (dueAt.year !== addMonths(startedAt, value.durationMonths).year ||
      dueAt.month !== addMonths(startedAt, value.durationMonths).month)) {
    return false;
  }

  if (status === 'planned') {
    return !hasDates && !hasResult && verificationStatus === 'not-started' && resourceCostUnits === 0;
  }
  if (status === 'working') {
    return hasDates && !hasResult && verificationStatus === 'not-started' && resourceCostUnits === 0;
  }
  if (status === 'awaiting-verification') {
    return hasDates && hasResult && verificationStatus === 'not-started' && resourceCostUnits === 0;
  }
  if (status === 'awaiting-corrections') {
    return hasDates && hasResult && verificationStatus === 'completed' && discoveredCount > 0;
  }
  return (
    hasDates &&
    hasResult &&
    (verificationStatus === 'completed' || verificationStatus === 'skipped') &&
    (verificationStatus !== 'skipped' || resourceCostUnits === 0) &&
    discoveredCount === 0
  );
};

export const isValidCompetitionState = (value: unknown): value is CompetitionState =>
  isRecord(value) &&
  hasExactKeys(value, ['problemSettingProjects']) &&
  isDenseArray(value.problemSettingProjects) &&
  value.problemSettingProjects.every(isValidProblemSettingProject) &&
  new Set(value.problemSettingProjects.map((project) => project.id)).size === value.problemSettingProjects.length;
