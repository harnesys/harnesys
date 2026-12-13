import type { ModelQuotaPort } from './model-quota.ts';

export interface ModelConcurrencyCounters {
  providerKey: string;
  providerLimit: number | null;
  modelKey: string;
  modelLimit: number | null;
}

export type ModelConcurrencyAdmission =
  | { kind: 'granted'; leaseId: string }
  | { kind: 'blocked'; blockedBy: 'provider' | 'model' };

export interface ModelConcurrencySnapshot {
  provider: ReadonlyMap<string, number>;
  model: ReadonlyMap<string, number>;
}

export interface ModelGatePorts {
  quota: ModelQuotaPort;
  concurrency: ModelConcurrencyPort;
}

export abstract class ModelConcurrencyPort {
  abstract acquire(counters: ModelConcurrencyCounters): Promise<ModelConcurrencyAdmission>;
  abstract release(leaseId: string): Promise<void>;
  abstract snapshot(): Promise<ModelConcurrencySnapshot>;
  abstract dispose(): void;
}
