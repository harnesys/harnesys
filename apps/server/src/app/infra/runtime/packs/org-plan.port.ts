import type {
  CapabilityScope,
  PlanItem,
  PlanItemStatus,
  PlanItemUpdateInput,
  PlanPort,
  PlanSaveItemInput,
  PlanSnapshot,
  PlanStatus,
} from 'harnesys';
import { PlanEventsPort } from '../../../domain/plan/plan-events.port.ts';
import { toSnapshot } from '../../../domain/threads/plan-snapshot.ts';
import type { ThreadPlanRow } from '../../../domain/threads/thread-plan-row.ts';
import { ThreadPlanStorePort } from '../../../domain/threads/thread-plan-store.port.ts';
import { toRecord } from './plan-record.ts';

export class OrgPlanPort implements PlanPort {
  constructor(
    private readonly store: ThreadPlanStorePort,
    private readonly events?: PlanEventsPort,
  ) {}

  async save(
    scope: CapabilityScope,
    input: { overview: string; items: PlanSaveItemInput[] },
  ): Promise<PlanSnapshot> {
    const now = new Date().toISOString();
    const existing = await this.readSnapshot(scope);
    const existingById = new Map((existing?.items ?? []).map((item) => [item.id, item]));
    const seenIds = new Set<string>();
    const items = input.items.map((item, index) => {
      if (item.id === undefined) {
        return toPlanItem(item, index);
      }
      if (seenIds.has(item.id)) {
        throw new Error(
          `Duplicate plan item id "${item.id}" in save; each existing item may appear once.`,
        );
      }
      seenIds.add(item.id);
      const previous = existingById.get(item.id);
      if (previous === undefined) {
        throw new Error(
          `Unknown plan item id "${item.id}" in plan action "save". Use ids from plan action "get", or omit id to add a new item.`,
        );
      }
      return {
        id: previous.id,
        order: index,
        title: item.title,
        description: item.description,
        status: previous.status,
        subagentRole: item.subagentRole ?? null,
        resultNote: previous.resultNote ?? null,
      };
    });
    const snapshot: PlanSnapshot = {
      id: crypto.randomUUID(),
      status: derivePlanStatus(items),
      overview: input.overview,
      items,
    };
    const row = await this.store.upsert(scope.orgId, scope.threadId, JSON.stringify(snapshot), now);
    this.emitSaved(scope, snapshot, row);
    return snapshot;
  }

  async updateItems(
    scope: CapabilityScope,
    input: { planId: string; updates: PlanItemUpdateInput[] },
  ): Promise<PlanSnapshot> {
    if (input.updates.length === 0) {
      throw new Error('updates is empty');
    }
    const current = await this.readSnapshot(scope);
    if (!current || current.id !== input.planId) {
      throw new Error(`plan not found for thread ${scope.threadId}`);
    }
    const unknown = input.updates
      .map((update) => update.itemId)
      .filter((itemId) => !current.items.some((item) => item.id === itemId));
    if (unknown.length > 0) {
      throw new Error(`unknown plan item ids for thread ${scope.threadId}: ${unknown.join(', ')}`);
    }
    const byId = new Map(input.updates.map((update) => [update.itemId, update]));
    const items = current.items.map((item) => {
      const update = byId.get(item.id);
      if (!update) {
        return item;
      }
      return {
        ...item,
        status: update.status,
        resultNote: update.resultNote === undefined ? item.resultNote : update.resultNote,
      };
    });
    const next: PlanSnapshot = {
      ...current,
      items,
      status: derivePlanStatus(items),
    };
    const row = await this.store.updateSnapshot(
      scope.orgId,
      scope.threadId,
      JSON.stringify(next),
      new Date().toISOString(),
    );
    if (row !== null) {
      this.emitSaved(scope, next, row);
    }
    return next;
  }

  async get(scope: CapabilityScope): Promise<PlanSnapshot | null> {
    return this.readSnapshot(scope);
  }

  async delete(scope: CapabilityScope): Promise<{ deleted: boolean }> {
    const deleted = await this.store.delete(scope.orgId, scope.threadId);
    if (deleted) {
      this.events?.emit(scope.orgId, { type: 'deleted', threadId: scope.threadId });
    }
    return { deleted };
  }

  private emitSaved(scope: CapabilityScope, snapshot: PlanSnapshot, row: ThreadPlanRow): void {
    if (!this.events) {
      return;
    }
    this.events.emit(scope.orgId, { type: 'saved', plan: toRecord(scope.threadId, snapshot, row) });
  }

  private async readSnapshot(scope: CapabilityScope): Promise<PlanSnapshot | null> {
    const row = await this.store.get(scope.orgId, scope.threadId);
    return row === null ? null : toSnapshot(row);
  }
}

function toPlanItem(item: PlanSaveItemInput, index: number): PlanItem {
  return {
    id: item.id ?? crypto.randomUUID(),
    order: index,
    title: item.title,
    description: item.description,
    status: 'pending',
    subagentRole: item.subagentRole ?? null,
    resultNote: null,
  };
}

export function derivePlanStatus(items: readonly { status: PlanItemStatus }[]): PlanStatus {
  if (items.length === 0 || items.every((item) => item.status === 'pending')) {
    return 'draft';
  }
  if (items.every((item) => item.status === 'completed' || item.status === 'cancelled')) {
    return 'completed';
  }
  if (
    items.every(
      (item) =>
        item.status === 'completed' || item.status === 'cancelled' || item.status === 'failed',
    )
  ) {
    return 'failed';
  }
  return 'in_progress';
}
