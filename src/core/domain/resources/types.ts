export type ResourceKind = 'personnel' | 'equipment' | 'venue';
export type ResourceReservationStatus = 'reserved' | 'released' | 'fulfilled';

export interface ResourcePool {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly name: string;
  readonly capacityUnits: number;
  readonly createdAt: string;
}

export interface ResourceReservation {
  readonly id: string;
  readonly resourcePoolId: string;
  readonly contestInstanceId: string;
  readonly units: number;
  readonly reservedAt: string;
  readonly status: ResourceReservationStatus;
  readonly resolvedAt: string | null;
}

export interface ResourcesState {
  readonly pools: readonly ResourcePool[];
  readonly reservations: readonly ResourceReservation[];
}

export const createInitialResourcesState = (): ResourcesState => ({
  pools: [],
  reservations: [],
});
