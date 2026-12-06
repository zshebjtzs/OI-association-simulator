export type ResourceKind = 'personnel' | 'equipment' | 'venue';
export type ResourceReservationStatus = 'reserved' | 'released' | 'fulfilled';

export interface ResourcePool {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly name: string;
  readonly capacityUnits: number;
  readonly createdAt: string;
}

export interface ResourceCapacityOverride {
  readonly resourcePoolId: string;
  readonly year: number;
  readonly month: number;
  readonly capacityUnits: number;
  readonly updatedAt: string;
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
  readonly personnelSupplyMode: 'manual' | 'organization';
  readonly pools: readonly ResourcePool[];
  readonly reservations: readonly ResourceReservation[];
  readonly capacityOverrides: readonly ResourceCapacityOverride[];
}

export const createInitialResourcesState = (): ResourcesState => ({
  personnelSupplyMode: 'manual',
  pools: [],
  reservations: [],
  capacityOverrides: [],
});
