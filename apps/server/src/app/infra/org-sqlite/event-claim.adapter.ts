import { Injectable } from '@harnesys/brix';
import type { Selectable } from 'kysely';
import {
  EventClaimPort,
  type EventClaimRecord,
  type GrantEventClaimInput,
} from '../../domain/fleet/event-claim.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { conflictColumns } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { EventClaimsTable } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type EventClaimRow = Selectable<EventClaimsTable>;

@Injectable()
export class EventClaimAdapter extends EventClaimPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async grant(input: GrantEventClaimInput): Promise<EventClaimRecord | null> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        const session = await this.provider.openOrg(input.orgId);
        const now = new Date().toISOString();
        const row = await writeExecutorFor(input.orgId)
          .insertInto('event_claims')
          .values({
            run_id: input.runId,
            org_id: input.orgId,
            node_id: input.nodeId,
            lease_epoch: input.leaseEpoch,
            lease_until: input.leaseUntil,
            token: input.token,
            done_at: null,
          })
          .onConflict((conflict) =>
            conflict
              .columns(conflictColumns(session, ['run_id'] as const))
              .doUpdateSet((eb) => ({
                node_id: eb.ref('excluded.node_id'),
                lease_epoch: eb.ref('excluded.lease_epoch'),
                lease_until: eb.ref('excluded.lease_until'),
                token: eb.ref('excluded.token'),
                done_at: null,
              }))
              .where('event_claims.org_id', '=', input.orgId)
              .where((eb) =>
                eb.or([
                  eb('event_claims.done_at', 'is not', null),
                  eb('event_claims.lease_until', '<=', now),
                  eb('event_claims.node_id', '=', input.nodeId),
                ]),
              ),
          )
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : toRecord(row);
      },
      'event claim grant',
    );
  }

  async findByRun(orgId: string, runId: string): Promise<EventClaimRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('event_claims')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    return row === undefined ? null : toRecord(row);
  }

  async findActiveByNode(
    orgId: string,
    nodeId: string,
    nowIso: string,
  ): Promise<EventClaimRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('event_claims')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('node_id', '=', nodeId)
      .where('done_at', 'is', null)
      .where('lease_until', '>', nowIso)
      .execute();
    return rows.map(toRecord);
  }

  async findExpired(orgId: string, nowIso: string): Promise<EventClaimRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('event_claims')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('done_at', 'is', null)
      .where('lease_until', '<=', nowIso)
      .execute();
    return rows.map(toRecord);
  }

  async countActiveByNode(orgId: string, nodeId: string, nowIso: string): Promise<number> {
    return (await this.findActiveByNode(orgId, nodeId, nowIso)).length;
  }

  async renew(input: {
    orgId: string;
    runId: string;
    nodeId: string;
    leaseEpoch: number;
    leaseUntil: string;
  }): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const row = await writeExecutorFor(input.orgId)
          .updateTable('event_claims')
          .set({ lease_epoch: input.leaseEpoch, lease_until: input.leaseUntil })
          .where('org_id', '=', input.orgId)
          .where('run_id', '=', input.runId)
          .where('node_id', '=', input.nodeId)
          .where('done_at', 'is', null)
          .returning('run_id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'event claim renew',
    );
  }

  async markDone(orgId: string, runId: string, nodeId: string, doneAt: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('event_claims')
          .set({ done_at: doneAt })
          .where('org_id', '=', orgId)
          .where('run_id', '=', runId)
          .where('node_id', '=', nodeId)
          .where('done_at', 'is', null)
          .returning('run_id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'event claim mark done',
    );
  }

  async releaseExpired(orgId: string, nowIso: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const removed = await writeExecutorFor(orgId)
          .deleteFrom('event_claims')
          .where('org_id', '=', orgId)
          .where('done_at', 'is', null)
          .where('lease_until', '<=', nowIso)
          .returning('run_id')
          .execute();
        return removed.length;
      },
      'event claim release expired',
    );
  }
}

function toRecord(row: EventClaimRow): EventClaimRecord {
  return {
    runId: row.run_id,
    nodeId: row.node_id,
    leaseEpoch: row.lease_epoch,
    leaseUntil: row.lease_until,
    token: row.token,
    doneAt: row.done_at,
  };
}
