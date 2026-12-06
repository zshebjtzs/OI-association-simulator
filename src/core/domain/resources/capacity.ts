import type { GameTime } from '../shared/game-time';
import type { ResourcesState } from './types';

export const getResourcePoolCapacity = (
  resources: ResourcesState,
  resourcePoolId: string,
  time: GameTime,
): number | null => {
  const pool = resources.pools.find((item) => item.id === resourcePoolId);
  if (!pool) return null;

  const override = resources.capacityOverrides.find((item) =>
    item.resourcePoolId === resourcePoolId &&
    item.year === time.year &&
    item.month === time.month,
  );
  return override?.capacityUnits ?? pool.capacityUnits;
};
