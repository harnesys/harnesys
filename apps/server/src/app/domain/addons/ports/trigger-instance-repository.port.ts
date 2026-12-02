import type { TriggerFireLogEntry } from '@harnesys/contracts';
import type { TriggerFireOutcomeCode } from '../run-dispatch.ts';

export interface TriggerInstanceRow {
  id: string;
  orgId: string;
  addonId: string;
  triggerId: string;
  label: string;
  configJson: string;
  instructions: string;
  targetJson: string;
  enabled: boolean;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TriggerInstancePatch {
  label?: string;
  configJson?: string;
  instructions?: string;
  targetJson?: string;
  enabled?: boolean;
}

export interface TriggerFireCompletion {
  orgId: string;
  instanceId: string;
  runKey: string;
  outcome: TriggerFireOutcomeCode;
  reason?: string;
  runId?: string;
}

export abstract class TriggerInstanceRepositoryPort {
  abstract list(orgId: string, addonId?: string): Promise<TriggerInstanceRow[]>;

  abstract find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null>;

  abstract create(row: TriggerInstanceRow): Promise<TriggerInstanceRow>;

  abstract update(orgId: string, instanceId: string, patch: TriggerInstancePatch): Promise<void>;

  abstract remove(orgId: string, instanceId: string): Promise<void>;

  abstract removeAddon(orgId: string, addonId: string): Promise<void>;

  abstract recordFire(instanceId: string, runKey: string, firedAt: number): Promise<boolean>;

  completeFire(_completion: TriggerFireCompletion): Promise<void> {
    return Promise.resolve();
  }

  listFires(_orgId: string, _instanceId?: string, _limit?: number): Promise<TriggerFireLogEntry[]> {
    return Promise.resolve([]);
  }

  abstract cleanupFires(olderThan: number): Promise<void>;
}
