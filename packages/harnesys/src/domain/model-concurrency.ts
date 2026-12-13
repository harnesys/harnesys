import type {
  ModelConcurrencyAdmission,
  ModelConcurrencyCounters,
  ModelConcurrencySnapshot,
} from '../ports/model-concurrency.ts';

export const MODEL_CONCURRENCY_LEASE_TTL_MS = 6 * 60 * 60_000;
export const MODEL_CONCURRENCY_RETRY_MS = 250;

export interface ModelConcurrencyUsage {
  provider: number;
  model: number;
}

export interface ModelConcurrencyLease {
  providerKey: string;
  modelKey: string;
  expiresAt: number;
}

export interface ModelConcurrencyState {
  leases: Map<string, ModelConcurrencyLease>;
}

export function emptyModelConcurrencyState(): ModelConcurrencyState {
  return { leases: new Map() };
}

function saturated(limit: number | null, usage: number): boolean {
  return limit !== null && limit > 0 && usage >= limit;
}

export function decideModelConcurrency(input: {
  counters: ModelConcurrencyCounters;
  usage: ModelConcurrencyUsage;
  leaseId: string;
}): ModelConcurrencyAdmission {
  if (saturated(input.counters.providerLimit, input.usage.provider)) {
    return { kind: 'blocked', blockedBy: 'provider' };
  }
  if (saturated(input.counters.modelLimit, input.usage.model)) {
    return { kind: 'blocked', blockedBy: 'model' };
  }
  return { kind: 'granted', leaseId: input.leaseId };
}

export function modelConcurrencyUsage(
  state: ModelConcurrencyState,
  counters: ModelConcurrencyCounters,
): ModelConcurrencyUsage {
  let provider = 0;
  let model = 0;
  for (const lease of state.leases.values()) {
    if (lease.providerKey === counters.providerKey) {
      provider += 1;
    }
    if (lease.modelKey === counters.modelKey) {
      model += 1;
    }
  }
  return { provider, model };
}

export function pruneModelConcurrency(state: ModelConcurrencyState, nowMs: number): string[] {
  const expired: string[] = [];
  for (const [leaseId, lease] of state.leases) {
    if (lease.expiresAt <= nowMs) {
      state.leases.delete(leaseId);
      expired.push(leaseId);
    }
  }
  return expired;
}

export interface ModelConcurrencyGrant {
  admission: ModelConcurrencyAdmission;
  lease?: ModelConcurrencyLease;
}

export function grantModelConcurrency(input: {
  state: ModelConcurrencyState;
  counters: ModelConcurrencyCounters;
  leaseId: string;
  nowMs: number;
}): ModelConcurrencyGrant {
  const admission = decideModelConcurrency({
    counters: input.counters,
    usage: modelConcurrencyUsage(input.state, input.counters),
    leaseId: input.leaseId,
  });
  if (admission.kind === 'blocked') {
    return { admission };
  }
  const lease: ModelConcurrencyLease = {
    providerKey: input.counters.providerKey,
    modelKey: input.counters.modelKey,
    expiresAt: input.nowMs + MODEL_CONCURRENCY_LEASE_TTL_MS,
  };
  input.state.leases.set(input.leaseId, lease);
  return { admission, lease };
}

export function releaseModelConcurrency(state: ModelConcurrencyState, leaseId: string): void {
  state.leases.delete(leaseId);
}

export function modelConcurrencySnapshot(state: ModelConcurrencyState): ModelConcurrencySnapshot {
  const provider = new Map<string, number>();
  const model = new Map<string, number>();
  for (const lease of state.leases.values()) {
    provider.set(lease.providerKey, (provider.get(lease.providerKey) ?? 0) + 1);
    model.set(lease.modelKey, (model.get(lease.modelKey) ?? 0) + 1);
  }
  return { provider, model };
}
