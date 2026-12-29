import type {
  WorkerLeaseClaim,
  WorkerLeaseRelease,
  WorkerLeaseState,
} from '../../domain/addons/ports/worker-lease.port.ts';
import { AddonWorkerLeasePort } from '../../domain/addons/ports/worker-lease.port.ts';

export class FakeWorkerLeasePort extends AddonWorkerLeasePort {
  private readonly held = new Map<
    string,
    { holderId: string; epoch: number; expiresAtMs: number }
  >();

  override async claim(input: WorkerLeaseClaim): Promise<WorkerLeaseState> {
    const key = `${input.orgId}/${input.addonId}/${input.workerId}`;
    const existing = this.held.get(key);
    if (
      existing !== undefined &&
      existing.holderId !== input.holderId &&
      existing.expiresAtMs > input.nowMs
    ) {
      return {
        held: false,
        epoch: existing.epoch,
        expiresAt: new Date(existing.expiresAtMs).toISOString(),
      };
    }
    const epoch = (existing?.epoch ?? 0) + 1;
    const expiresAtMs = input.nowMs + input.ttlMs;
    this.held.set(key, { holderId: input.holderId, epoch, expiresAtMs });
    return {
      held: true,
      epoch,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  override async release(input: WorkerLeaseRelease): Promise<boolean> {
    const key = `${input.orgId}/${input.addonId}/${input.workerId}`;
    const existing = this.held.get(key);
    if (existing === undefined || existing.holderId !== input.holderId) {
      return false;
    }
    this.held.delete(key);
    return true;
  }
}
