import { Injectable } from '@harnesys/brix';
import type { Kysely, Selectable, Transaction } from 'kysely';
import {
  EventClaimPort,
  type EventClaimRecord,
  type GrantEventClaimInput,
} from '../../domain/fleet/event-claim.port.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { EventClaimsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type EventClaimRow = Selectable<EventClaimsTable>;

@Injectable()
export class EventClaimAdapter extends EventClaimPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async grant(input: GrantEventClaimInput): Promise<EventClaimRecord | null> {
    const session = await this.provider.openOrg(input.orgId);
    const now = new Date().toISOString();
    const conflictColumns =
      session.dialect === 'postgres' ? (['org_id', 'run_id'] as const) : (['run_id'] as const);
    const row = await this.writeExecutor(input.orgId, session)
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
          .columns(conflictColumns)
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
    const session = await this.provider.openOrg(input.orgId);
    const row = await this.writeExecutor(input.orgId, session)
      .updateTable('event_claims')
      .set({ lease_epoch: input.leaseEpoch, lease_until: input.leaseUntil })
      .where('org_id', '=', input.orgId)
      .where('run_id', '=', input.runId)
      .where('node_id', '=', input.nodeId)
      .where('done_at', 'is', null)
      .returning('run_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async markDone(orgId: string, runId: string, nodeId: string, doneAt: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
      .updateTable('event_claims')
      .set({ done_at: doneAt })
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .where('node_id', '=', nodeId)
      .where('done_at', 'is', null)
      .returning('run_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async releaseExpired(orgId: string, nowIso: string): Promise<number> {
    const session = await this.provider.openOrg(orgId);
    const removed = await this.writeExecutor(orgId, session)
      .deleteFrom('event_claims')
      .where('org_id', '=', orgId)
      .where('done_at', 'is', null)
      .where('lease_until', '<=', nowIso)
      .returning('run_id')
      .execute();
    return removed.length;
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
