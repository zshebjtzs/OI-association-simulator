export interface GameTime {
  readonly year: number;
  readonly month: number;
}

export const isValidGameTime = (value: unknown): value is GameTime => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.year === 'number' &&
    Number.isInteger(candidate.year) &&
    candidate.year >= 1 &&
    typeof candidate.month === 'number' &&
    Number.isInteger(candidate.month) &&
    candidate.month >= 1 &&
    candidate.month <= 12
  );
};
