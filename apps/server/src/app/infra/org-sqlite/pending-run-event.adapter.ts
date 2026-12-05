import { Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
import {
  type PendingRunEvent,
  PendingRunEventPort,
} from '../../domain/fleet/pending-run-event.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { scopeByOrg } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';
import { runAttributionOf } from './run-attribution.ts';

const EVENT_COLUMNS = [
  'run_id',
  'lease_epoch',
  'seq',
  'started_by_user_id',
  'via',
  'on_node_id',
  'payload_json',
  'created_at',
  'delivery_owner',
  'delivery_expires_at',
] as const;

interface PendingEventRow {
  run_id: string;
  lease_epoch: number;
  seq: number;
  started_by_user_id: string | null;
  via: string | null;
  on_node_id: string | null;
  payload_json: string;
  created_at: string;
  delivery_owner: string | null;
  delivery_expires_at: string | null;
}

@Injectable()
export class PendingRunEventAdapter extends PendingRunEventPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async insert(orgId: string, event: PendingRunEvent): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const values = {
          org_id: orgId,
          run_id: event.runId,
          lease_epoch: event.leaseEpoch,
          seq: event.seq,
          started_by_user_id: event.attribution?.startedByUserId ?? null,
          via: event.attribution?.via ?? 'direct',
          on_node_id: event.attribution?.onNodeId ?? null,
          payload_json: event.payloadJson,
          created_at: event.createdAt,
          delivery_owner: null,
          delivery_expires_at: null,
        };
        if (session.dialect === 'postgres') {
          await executor
            .insertInto('pending_run_events')
            .values(values)
            .onConflict((conflict) =>
              conflict.columns(['org_id', 'run_id', 'lease_epoch', 'seq']).doNothing(),
            )
            .execute();
          return;
        }
        await sql`INSERT INTO pending_run_events (
          run_id, lease_epoch, seq, started_by_user_id, via, on_node_id, payload_json, created_at,
          delivery_owner, delivery_expires_at
        ) VALUES (
          ${values.run_id}, ${values.lease_epoch}, ${values.seq}, ${values.started_by_user_id},
          ${values.via}, ${values.on_node_id}, ${values.payload_json}, ${values.created_at},
          NULL, NULL
        )
        ON CONFLICT(run_id, lease_epoch, seq) DO NOTHING`.execute(executor);
      },
      'pending event insert',
    );
  }

  async listPending(orgId: string, runId: string, leaseEpoch: number): Promise<PendingRunEvent[]> {
    const session = await this.provider.openOrg(orgId);
    const base = kyselyExecutorFor(orgId, session)
      .selectFrom('pending_run_events')
      .select(EVENT_COLUMNS)
      .where('run_id', '=', runId)
      .where('lease_epoch', '=', leaseEpoch);
    const query = scopeByOrg(base, session, orgId);
    const rows = await query.orderBy('seq').execute();
    return (rows as PendingEventRow[]).map(toEvent);
  }

  async claimForDelivery(
    orgId: string,
    owner: string,
    nowIso: string,
    claimExpiresAt: string,
  ): Promise<PendingRunEvent[]> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .updateTable('pending_run_events')
          .set({ delivery_owner: owner, delivery_expires_at: claimExpiresAt })
          .where((eb) =>
            eb.or([
              eb('delivery_owner', 'is', null),
              eb('delivery_expires_at', 'is', null),
              eb('delivery_expires_at', '<=', nowIso),
            ]),
          );
        const query = scopeByOrg(base, session, orgId);
        const rows = await query.returning(EVENT_COLUMNS).execute();
        return (rows as PendingEventRow[]).map(toEvent);
      },
      'pending event claim',
    );
  }

  async ackThrough(
    orgId: string,
    runId: string,
    leaseEpoch: number,
    lastSeq: number,
  ): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .deleteFrom('pending_run_events')
          .where('run_id', '=', runId)
          .where('lease_epoch', '=', leaseEpoch)
          .where('seq', '<=', lastSeq);
        const query = scopeByOrg(base, session, orgId);
        const removed = await query.returning('seq').execute();
        return removed.length;
      },
      'pending event ack',
    );
  }

  async listAllPending(orgId: string): Promise<PendingRunEvent[]> {
    const session = await this.provider.openOrg(orgId);
    const base = kyselyExecutorFor(orgId, session)
      .selectFrom('pending_run_events')
      .select(EVENT_COLUMNS);
    const query = scopeByOrg(base, session, orgId);
    const rows = await query.orderBy('run_id').orderBy('lease_epoch').orderBy('seq').execute();
    return (rows as PendingEventRow[]).map(toEvent);
  }

  async deleteRun(orgId: string, runId: string, leaseEpoch: number): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .deleteFrom('pending_run_events')
          .where('run_id', '=', runId)
          .where('lease_epoch', '=', leaseEpoch);
        const query = scopeByOrg(base, session, orgId);
        await query.execute();
      },
      'pending event delete run',
    );
  }
}

function toEvent(row: PendingEventRow): PendingRunEvent {
  return {
    runId: row.run_id,
    leaseEpoch: row.lease_epoch,
    seq: row.seq,
    attribution: runAttributionOf({
      startedByUserId: row.started_by_user_id,
      via: row.via,
      onNodeId: row.on_node_id,
    }),
    payloadJson: row.payload_json,
    createdAt: row.created_at,
  };
}
