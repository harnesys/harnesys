import {
  emptyModelConcurrencyState,
  grantModelConcurrency,
  type ModelConcurrencyState,
  modelConcurrencySnapshot,
  pruneModelConcurrency,
  releaseModelConcurrency,
} from '../domain/model-concurrency.ts';
import type {
  ModelConcurrencyAdmission,
  ModelConcurrencyCounters,
  ModelConcurrencyPort,
  ModelConcurrencySnapshot,
} from '../ports/model-concurrency.ts';

export class InMemoryModelConcurrency implements ModelConcurrencyPort {
  private readonly state: ModelConcurrencyState = emptyModelConcurrencyState();
  private seq = 0;

  async acquire(counters: ModelConcurrencyCounters): Promise<ModelConcurrencyAdmission> {
    const nowMs = Date.now();
    pruneModelConcurrency(this.state, nowMs);
    this.seq += 1;
    return grantModelConcurrency({
      state: this.state,
      counters,
      leaseId: `concurrency-${this.seq}`,
      nowMs,
    }).admission;
  }

  async release(leaseId: string): Promise<void> {
    releaseModelConcurrency(this.state, leaseId);
  }

  async snapshot(): Promise<ModelConcurrencySnapshot> {
    pruneModelConcurrency(this.state, Date.now());
    return modelConcurrencySnapshot(this.state);
  }

  dispose(): void {
    this.state.leases.clear();
  }
}
