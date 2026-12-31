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
  once: boolean;
  archivedAt: string | null;
  archivedFromEnabled: boolean;
  clientKey?: string;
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
  once?: boolean;
  archivedAt?: string | null;
  archivedFromEnabled?: boolean;
}

export interface TriggerInstanceListFilter {
  /** Undefined lists live instances only; true lists archived instances only. */
  archived?: boolean;
}

export interface TriggerFireListFilter {
  outcome?: string;
  sinceMs?: number;
}

export interface TriggerFireRecordDetails {
  title?: string | null;
  summary?: string | null;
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
  abstract list(
    orgId: string,
    addonId?: string,
    filter?: TriggerInstanceListFilter,
  ): Promise<TriggerInstanceRow[]>;

  abstract find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null>;

  abstract create(row: TriggerInstanceRow): Promise<TriggerInstanceRow>;

  createOrFind(row: TriggerInstanceRow): Promise<{ row: TriggerInstanceRow; created: boolean }> {
    return this.create(row).then((created) => ({ row: created, created: true }));
  }

  findByClientKey(_orgId: string, _clientKey: string): Promise<TriggerInstanceRow | null> {
    return Promise.resolve(null);
  }

  abstract update(orgId: string, instanceId: string, patch: TriggerInstancePatch): Promise<void>;

  /**
   * Atomically archives a one-shot instance. Returns false when another fire
   * already claimed it (or the row is not a live one-shot instance).
   */
  claimOnce(_orgId: string, _instanceId: string, _archivedAt: string): Promise<boolean> {
    return Promise.resolve(false);
  }

  abstract remove(orgId: string, instanceId: string): Promise<void>;

  abstract removeAddon(orgId: string, addonId: string): Promise<void>;

  abstract recordFire(
    instanceId: string,
    runKey: string,
    firedAt: number,
    details?: TriggerFireRecordDetails,
  ): Promise<boolean>;

  completeFire(_completion: TriggerFireCompletion): Promise<void> {
    return Promise.resolve();
  }

  listFires(
    _orgId: string,
    _instanceId?: string,
    _limit?: number,
    _filter?: TriggerFireListFilter,
  ): Promise<TriggerFireLogEntry[]> {
    return Promise.resolve([]);
  }

  abstract cleanupFires(olderThan: number): Promise<void>;
}
