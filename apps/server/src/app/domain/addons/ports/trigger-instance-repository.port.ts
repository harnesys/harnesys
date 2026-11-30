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
  abstract list(orgId: string, addonId?: string): TriggerInstanceRow[];

  abstract find(orgId: string, instanceId: string): TriggerInstanceRow | null;

  abstract create(row: TriggerInstanceRow): TriggerInstanceRow;

  abstract update(orgId: string, instanceId: string, patch: TriggerInstancePatch): void;

  abstract remove(orgId: string, instanceId: string): void;

  abstract removeAddon(orgId: string, addonId: string): void;

  abstract recordFire(instanceId: string, runKey: string, firedAt: number): boolean;

  completeFire(_completion: TriggerFireCompletion): void {}

  listFires(_orgId: string, _instanceId?: string, _limit?: number): TriggerFireLogEntry[] {
    return [];
  }

  abstract cleanupFires(olderThan: number): void;
}
