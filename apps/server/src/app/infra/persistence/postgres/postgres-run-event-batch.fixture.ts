import type { PendingSessionEvent } from 'harnesys';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import type { OrgSession } from '../persistence-provider.ts';
import type { PostgresRuntimeNode } from './postgres-run-path.fixture.ts';

export const LEASE_MS = 60_000;

export function event(text: string, clientEventId?: string): PendingSessionEvent {
  return {
    type: 'user',
    text,
    ...(clientEventId === undefined ? {} : { clientEventId }),
  } as PendingSessionEvent;
}

export function batch(prefix: string): PendingSessionEvent[] {
  return Array.from({ length: 8 }, (_, index) => ({
    type: index % 2 === 0 ? 'tool' : 'text-delta',
    text: `${prefix}-${index}`,
  })) as PendingSessionEvent[];
}

export async function insertRun(
  session: OrgSession,
  org: string,
  threadId: string,
  runId: string,
  status: string,
): Promise<void> {
  const at = new Date().toISOString();
  await session.kysely
    .insertInto('agents')
    .values({
      org_id: org,
      id: 'agent-1',
      name: 'agent-1',
      role: 'coder',
      instructions: '',
      model: 'test-model',
      created_at: at,
      updated_at: at,
    })
    .onConflict((conflict) => conflict.columns(['org_id', 'id']).doNothing())
    .execute();
  await session.kysely
    .insertInto('runs')
    .values({
      run_id: runId,
      org_id: org,
      thread_id: threadId,
      agent_id: 'agent-1',
      agent_name: 'Coder',
      status,
      interrupt_id: null,
      wait_fire_at: null,
      wake_key: null,
      parent_run_id: null,
      attempt: 1,
      lease_instance_id: null,
      lease_expires_at: null,
      lease_epoch: 1,
      last_seq: 0,
      started_by_user_id: null,
      via: 'direct',
      on_node_id: null,
      environment: null,
      purpose: null,
      created_at: at,
      updated_at: at,
    })
    .execute();
}

export async function createRun(
  node: PostgresRuntimeNode,
  org: string,
  threadId: string,
  runId: string,
): Promise<void> {
  const stores = await node.stores(org);
  await stores.lifecycle.create({ runId, threadId, agentId: 'agent-1', agentName: 'Coder' });
  await stores.lifecycle.claim(runId, 'node-1', LEASE_MS);
}

export class GatedTransactions extends OrgTransactionPort {
  private gate: Promise<void> | undefined;
  private open: (() => void) | undefined;
  private started: (() => void) | undefined;
  active = 0;
  peak = 0;

  constructor(private readonly inner: OrgTransactionPort) {
    super();
  }

  holdNext(): Promise<void> {
    this.gate = new Promise<void>((resolve) => {
      this.open = resolve;
    });
    return new Promise<void>((resolve) => {
      this.started = resolve;
    });
  }

  release(): void {
    this.open?.();
    this.open = undefined;
  }

  override runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    const gate = this.gate;
    const started = this.started;
    return this.inner.runInTransaction(orgId, async () => {
      this.active += 1;
      this.peak = Math.max(this.peak, this.active);
      try {
        if (gate !== undefined) {
          this.gate = undefined;
          this.started = undefined;
          started?.();
          await gate;
        }
        return await work();
      } finally {
        this.active -= 1;
      }
    });
  }

  override afterCommit(orgId: string, work: () => void | Promise<void>): void {
    this.inner.afterCommit(orgId, work);
  }
}
