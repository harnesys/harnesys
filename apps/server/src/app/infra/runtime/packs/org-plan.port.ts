import { and, eq } from 'drizzle-orm';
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
import type { OrgSqliteDb } from '../../org-sqlite/org-sqlite-session.ts';
import { type ThreadPlanRow, threadPlansTable } from '../../org-sqlite/schema/thread-plans.ts';
import { toRecord } from './plan-record.ts';

export class OrgPlanPort implements PlanPort {
  constructor(
    private readonly db: OrgSqliteDb,
    private readonly events?: PlanEventsPort,
  ) {}

  save(
    scope: CapabilityScope,
    input: { overview: string; items: PlanSaveItemInput[] },
  ): Promise<PlanSnapshot> {
    const now = new Date().toISOString();
    const items = input.items.map((item, index) => toPlanItem(item, index));
    const snapshot: PlanSnapshot = {
      id: crypto.randomUUID(),
      status: derivePlanStatus(items),
      overview: input.overview,
      items,
    };
    const snapshotJson = JSON.stringify(snapshot);
    this.db
      .insert(threadPlansTable)
      .values({
        orgId: scope.orgId,
        threadId: scope.threadId,
        snapshotJson,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: threadPlansTable.threadId,
        set: { orgId: scope.orgId, snapshotJson, updatedAt: now },
      })
      .run();
    this.emitSaved(scope, snapshot);
    return Promise.resolve(snapshot);
  }

  updateItems(
    scope: CapabilityScope,
    input: { planId: string; updates: PlanItemUpdateInput[] },
  ): Promise<PlanSnapshot> {
    if (input.updates.length === 0) {
      throw new Error('updates is empty');
    }
    const current = this.readSnapshot(scope);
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
    this.db
      .update(threadPlansTable)
      .set({ snapshotJson: JSON.stringify(next), updatedAt: new Date().toISOString() })
      .where(
        and(eq(threadPlansTable.orgId, scope.orgId), eq(threadPlansTable.threadId, scope.threadId)),
      )
      .run();
    this.emitSaved(scope, next);
    return Promise.resolve(next);
  }

  get(scope: CapabilityScope): Promise<PlanSnapshot | null> {
    return Promise.resolve(this.readSnapshot(scope));
  }

  delete(scope: CapabilityScope): Promise<{ deleted: boolean }> {
    const current = this.readSnapshot(scope);
    if (!current) {
      return Promise.resolve({ deleted: false });
    }
    this.db
      .delete(threadPlansTable)
      .where(
        and(eq(threadPlansTable.orgId, scope.orgId), eq(threadPlansTable.threadId, scope.threadId)),
      )
      .run();
    this.events?.emit(scope.orgId, { type: 'deleted', threadId: scope.threadId });
    return Promise.resolve({ deleted: true });
  }

  private emitSaved(scope: CapabilityScope, snapshot: PlanSnapshot): void {
    if (!this.events) {
      return;
    }
    const row = this.readRow(scope);
    if (!row) {
      return;
    }
    this.events.emit(scope.orgId, { type: 'saved', plan: toRecord(scope.threadId, snapshot, row) });
  }

  private readRow(scope: CapabilityScope): ThreadPlanRow | null {
    return (
      this.db
        .select()
        .from(threadPlansTable)
        .where(
          and(
            eq(threadPlansTable.orgId, scope.orgId),
            eq(threadPlansTable.threadId, scope.threadId),
          ),
        )
        .get() ?? null
    );
  }

  private readSnapshot(scope: CapabilityScope): PlanSnapshot | null {
    const row = this.readRow(scope);
    return row ? toSnapshot(row) : null;
  }
}

function toPlanItem(item: PlanSaveItemInput, index: number): PlanItem {
  return {
    id: crypto.randomUUID(),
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
  return 'in_progress';
}
