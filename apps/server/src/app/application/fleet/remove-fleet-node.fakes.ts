import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { PendingPlacement } from '../../domain/fleet/pending-placement.ts';

export class FakePending extends PendingPlacementPort {
  async upsert(row: PendingPlacement): Promise<PendingPlacement> {
    return row;
  }
  async findByRun(): Promise<PendingPlacement | null> {
    return null;
  }
  async listByOrg(): Promise<PendingPlacement[]> {
    return [];
  }
  async listByProfile(): Promise<PendingPlacement[]> {
    return [];
  }
  async claim(): Promise<boolean> {
    return true;
  }
  async release(): Promise<void> {}
  async removeClaimed(): Promise<boolean> {
    return true;
  }
  async remove(): Promise<void> {}
  async updateReason(): Promise<void> {}
}
