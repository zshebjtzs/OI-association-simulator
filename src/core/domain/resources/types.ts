import { createInitialRegionalNetworkState } from './regional-types';
import type { RegionalNetworkState } from './regional-types';
export type ResourceKind = 'personnel' | 'equipment' | 'venue';
export type ResourceReservationStatus = 'reserved' | 'released' | 'fulfilled';

export interface ResourcePool {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly name: string;
  readonly capacityUnits: number;
  /** Monthly operating cost per configured capacity unit. Personnel is charged per contest assignment instead. */
  readonly monthlyMaintenanceCostPerUnit: number;
  readonly createdAt: string;
}

export interface ResourceCapacityOverride {
  readonly resourcePoolId: string;
  readonly year: number;
  readonly month: number;
  readonly capacityUnits: number;
  readonly updatedAt: string;
}

export interface ResourcePoolSiteAllocationChange {
  readonly id: string;
  readonly resourcePoolId: string;
  readonly examSiteId: string;
  readonly previousUnits: number;
  readonly nextUnits: number;
  readonly occurredAt: string;
}

export interface ResourcePoolSiteAllocation {
  readonly resourcePoolId: string;
  readonly examSiteId: string;
  readonly units: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ResourceReservation {
  readonly id: string;
  readonly resourcePoolId: string;
  readonly contestInstanceId: string;
  readonly examSiteId: string | null;
  readonly units: number;
  readonly reservedAt: string;
  readonly status: ResourceReservationStatus;
  readonly resolvedAt: string | null;
}

export interface ResourceMaintenancePoolCost {
  readonly resourcePoolId: string;
  readonly capacityUnits: number;
  readonly costPerUnit: number;
  readonly amount: number;
}

export interface ResourceMaintenanceSiteCost {
  readonly resourcePoolId: string;
  readonly examSiteId: string;
  readonly capacityUnits: number;
  readonly costPerUnit: number;
  readonly amount: number;
}

export interface ResourceMaintenanceAssessment {
  readonly id: string;
  readonly year: number;
  readonly month: number;
  readonly poolBreakdown: readonly ResourceMaintenancePoolCost[];
  /** Accounting attribution snapshot; included in poolBreakdown, never an additional charge. */
  readonly siteBreakdown: readonly ResourceMaintenanceSiteCost[];
  readonly totalDue: number;
  readonly paidAmount: number;
  readonly shortfall: number;
  readonly status: 'maintained' | 'partial' | 'deferred';
  readonly capacityFactor: number;
  readonly transactionId: string | null;
  readonly assessedAt: string;
}

export interface ResourcesState {
  readonly personnelSupplyMode: 'manual' | 'organization';
  readonly pools: readonly ResourcePool[];
  readonly reservations: readonly ResourceReservation[];
  readonly siteAllocations: readonly ResourcePoolSiteAllocation[];
  readonly siteAllocationHistory: readonly ResourcePoolSiteAllocationChange[];
  readonly capacityOverrides: readonly ResourceCapacityOverride[];
  readonly maintenanceAssessments: readonly ResourceMaintenanceAssessment[];
  readonly regional: RegionalNetworkState;
}

export const createInitialResourcesState = (): ResourcesState => ({
  personnelSupplyMode: 'manual',
  pools: [],
  reservations: [],
  siteAllocations: [],
  siteAllocationHistory: [],
  capacityOverrides: [],
  maintenanceAssessments: [],
  regional: createInitialRegionalNetworkState(),
});
