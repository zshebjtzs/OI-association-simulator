export interface GameTime {
  readonly year: number;
  readonly month: number;
}

export const isValidGameTime = (value: unknown): value is GameTime => {
  if (typeof value !== 'object' || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    Number.isInteger(candidate.year) &&
    typeof candidate.year === 'number' &&
    candidate.year >= 1 &&
    Number.isInteger(candidate.month) &&
    typeof candidate.month === 'number' &&
    candidate.month >= 1 &&
    candidate.month <= 12
  );
};
