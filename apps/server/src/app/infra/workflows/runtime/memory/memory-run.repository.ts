import type {
  WorkflowLeaseClaimInput,
  WorkflowLeaseClaimResult,
  WorkflowLeasedUpdateInput,
  WorkflowLeaseReleaseInput,
  WorkflowLeaseRenewInput,
  WorkflowRunListFilter,
  WorkflowRunListPage,
  WorkflowRunPatch,
  WorkflowRunRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import {
  isRecoverableRunStatus,
  isTerminalRun,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../../domain/workflow/run/workflow-run-repository.port.ts';
import { cloneValue, MemoryWorkflowStore } from './memory-workflow-store.ts';

function applyPatch(record: WorkflowRunRecord, patch: WorkflowRunPatch): void {
  Object.assign(record, cloneValue(patch));
}

function sortKey(record: WorkflowRunRecord): string {
  return `${record.createdAt}\u0000${record.id}`;
}

function afterCursor(record: WorkflowRunRecord, cursor: string): boolean {
  const [createdAt, id] = cursor.split('\u0000');
  if (createdAt === undefined || id === undefined) {
    return false;
  }
  if (record.createdAt !== createdAt) {
    return record.createdAt < createdAt;
  }
  return record.id < id;
}

export class MemoryWorkflowRunRepository extends WorkflowRunRepositoryPort {
  constructor(private readonly store: MemoryWorkflowStore) {
    super();
  }

  override async find(orgId: string, runId: string): Promise<WorkflowRunRecord | undefined> {
    const record = this.store.runs.get(runId);
    if (record === undefined || record.orgId !== orgId) {
      return undefined;
    }
    return cloneValue(record);
  }

  override async findByIdempotencyKey(
    orgId: string,
    idempotencyKey: string,
  ): Promise<WorkflowRunRecord | undefined> {
    for (const record of this.store.runs.values()) {
      if (record.orgId === orgId && record.idempotencyKey === idempotencyKey) {
        return cloneValue(record);
      }
    }
    return undefined;
  }

  override async insert(record: WorkflowRunRecord): Promise<WorkflowRunRecord> {
    const key = record.idempotencyKey;
    if (key !== null) {
      for (const existing of this.store.runs.values()) {
        if (existing.orgId === record.orgId && existing.idempotencyKey === key) {
          throw new Error(`duplicate workflow idempotency key: ${key}`);
        }
      }
    }
    const stored = { ...cloneValue(record), archivedAt: record.archivedAt ?? null };
    this.store.runs.set(record.id, stored);
    return cloneValue(stored);
  }

  override async update(
    orgId: string,
    runId: string,
    patch: WorkflowRunPatch,
  ): Promise<WorkflowRunRecord | undefined> {
    const record = this.store.runs.get(runId);
    if (record === undefined || record.orgId !== orgId) {
      return undefined;
    }
    applyPatch(record, patch);
    return cloneValue(record);
  }

  override async list(orgId: string, filter: WorkflowRunListFilter): Promise<WorkflowRunListPage> {
    let items = [...this.store.runs.values()]
      .filter((record) => record.orgId === orgId)
      .filter(
        (record) => filter.workflowId === undefined || record.definitionId === filter.workflowId,
      )
      .filter((record) => filter.status === undefined || record.status === filter.status)
      .filter((record) => filter.origin === undefined || record.origin === filter.origin)
      .filter((record) => filter.rootOnly !== true || record.parentRunId === null)
      .filter((record) => filter.includeArchived === true || (record.archivedAt ?? null) === null)
      .sort((left, right) => {
        const leftKey = sortKey(left);
        const rightKey = sortKey(right);
        if (leftKey < rightKey) {
          return 1;
        }
        if (leftKey > rightKey) {
          return -1;
        }
        return 0;
      });
    if (filter.cursor !== undefined) {
      items = items.filter((record) => afterCursor(record, filter.cursor as string));
    }
    const page = items.slice(0, filter.limit);
    const nextCursor =
      items.length > filter.limit && page.length > 0
        ? sortKey(page[page.length - 1] as WorkflowRunRecord)
        : null;
    return { items: page.map(cloneValue), nextCursor };
  }

  override async listByDefinition(
    orgId: string,
    definitionId: string,
  ): Promise<WorkflowRunRecord[]> {
    return [...this.store.runs.values()]
      .filter((record) => record.orgId === orgId && record.definitionId === definitionId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(cloneValue);
  }

  override async listRecoverable(orgId: string, limit = 100): Promise<WorkflowRunRecord[]> {
    return [...this.store.runs.values()]
      .filter((record) => record.orgId === orgId && isRecoverableRunStatus(record.status))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .slice(0, limit)
      .map(cloneValue);
  }

  override async listChildRuns(orgId: string, parentRunId: string): Promise<WorkflowRunRecord[]> {
    return [...this.store.runs.values()]
      .filter((record) => record.orgId === orgId && record.parentRunId === parentRunId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(cloneValue);
  }

  override async claimLease(input: WorkflowLeaseClaimInput): Promise<WorkflowLeaseClaimResult> {
    const record = this.store.runs.get(input.runId);
    if (
      record === undefined ||
      record.orgId !== input.orgId ||
      isTerminalRun(record) ||
      record.status === 'paused'
    ) {
      return { claimed: false, leaseEpoch: record?.leaseEpoch ?? 0 };
    }
    if (input.expectedEpoch !== undefined && record.leaseEpoch !== input.expectedEpoch) {
      return { claimed: false, leaseEpoch: record.leaseEpoch };
    }
    const activeLease =
      record.leaseOwner !== null &&
      record.leaseExpiresAt !== null &&
      record.leaseExpiresAt > input.now;
    if (activeLease) {
      return { claimed: false, leaseEpoch: record.leaseEpoch };
    }
    record.leaseOwner = input.owner;
    record.leaseExpiresAt = input.expiresAt;
    record.leaseEpoch += 1;
    return { claimed: true, leaseEpoch: record.leaseEpoch };
  }

  override async renewLease(input: WorkflowLeaseRenewInput): Promise<boolean> {
    const record = this.store.runs.get(input.runId);
    if (
      record === undefined ||
      record.orgId !== input.orgId ||
      isTerminalRun(record) ||
      record.leaseOwner !== input.owner ||
      record.leaseEpoch !== input.epoch
    ) {
      return false;
    }
    record.leaseExpiresAt = input.expiresAt;
    return true;
  }

  override async releaseLease(input: WorkflowLeaseReleaseInput): Promise<boolean> {
    const record = this.store.runs.get(input.runId);
    if (
      record === undefined ||
      record.orgId !== input.orgId ||
      record.leaseOwner !== input.owner ||
      record.leaseEpoch !== input.epoch
    ) {
      return false;
    }
    record.leaseOwner = null;
    record.leaseExpiresAt = null;
    return true;
  }

  override async updateLeased(
    input: WorkflowLeasedUpdateInput,
  ): Promise<WorkflowRunRecord | undefined> {
    const record = this.store.runs.get(input.runId);
    if (
      record === undefined ||
      record.orgId !== input.orgId ||
      record.status === 'paused' ||
      isTerminalRun(record) ||
      record.leaseOwner !== input.owner ||
      record.leaseEpoch !== input.epoch
    ) {
      return undefined;
    }
    applyPatch(record, input.patch);
    return cloneValue(record);
  }
}
