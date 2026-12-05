import { Injectable } from '@harnesys/brix';
import {
  type AcquireWriteLeaseResult,
  SourceWriteLeasePort,
  type SourceWriteLeaseRecord,
} from '../../domain/fleet/source-write-lease.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class SourceWriteLeaseAdapter extends SourceWriteLeasePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async acquire(input: {
    orgId: string;
    sourceId: string;
    runId: string;
    nodeId: string;
    expiresAt: string;
  }): Promise<AcquireWriteLeaseResult> {
    let attempt = 0;
    while (true) {
      try {
        return await this.acquireOnce(input);
      } catch (error) {
        if (attempt === 0 && isUniqueViolation(error)) {
          attempt += 1;
          continue;
        }
        throw error;
      }
    }
  }

  private acquireOnce(input: {
    orgId: string;
    sourceId: string;
    runId: string;
    nodeId: string;
    expiresAt: string;
  }): Promise<AcquireWriteLeaseResult> {
    return this.transactions.runInTransaction(input.orgId, async () => {
      const session = await this.provider.openOrg(input.orgId);
      const executor = writeExecutorFor(input.orgId);
      const now = new Date().toISOString();
      const existing = await rowLocked(
        executor
          .selectFrom('source_write_leases')
          .selectAll()
          .where('org_id', '=', input.orgId)
          .where('source_id', '=', input.sourceId),
        session,
      ).executeTakeFirst();
      if (existing && existing.expires_at > now && existing.run_id !== input.runId) {
        return { ok: false as const, holder: toRecord(existing) };
      }
      if (existing) {
        const nextEpoch = existing.run_id === input.runId ? existing.lease_epoch + 1 : 1;
        await executor
          .updateTable('source_write_leases')
          .set({
            run_id: input.runId,
            node_id: input.nodeId,
            lease_epoch: nextEpoch,
            expires_at: input.expiresAt,
          })
          .where('org_id', '=', input.orgId)
          .where('source_id', '=', input.sourceId)
          .execute();
      } else {
        await executor
          .insertInto('source_write_leases')
          .values({
            org_id: input.orgId,
            source_id: input.sourceId,
            run_id: input.runId,
            node_id: input.nodeId,
            lease_epoch: 1,
            expires_at: input.expiresAt,
          })
          .execute();
      }
      const row = await executor
        .selectFrom('source_write_leases')
        .selectAll()
        .where('org_id', '=', input.orgId)
        .where('source_id', '=', input.sourceId)
        .executeTakeFirst();
      if (!row) {
        throw new Error('source write lease missing after acquire');
      }
      return { ok: true as const, lease: toRecord(row) };
    });
  }

  async release(orgId: string, sourceId: string, runId: string): Promise<boolean> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .deleteFrom('source_write_leases')
          .where('org_id', '=', orgId)
          .where('source_id', '=', sourceId)
          .where('run_id', '=', runId)
          .returning('source_id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'lease release',
    );
  }

  async find(orgId: string, sourceId: string): Promise<SourceWriteLeaseRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('source_write_leases')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .executeTakeFirst();
    return row ? toRecord(row) : null;
  }

  async renew(input: {
    orgId: string;
    sourceId: string;
    runId: string;
    expiresAt: string;
  }): Promise<boolean> {
    return await this.transactions.runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const row = await writeExecutorFor(input.orgId)
          .updateTable('source_write_leases')
          .set({ expires_at: input.expiresAt })
          .where('org_id', '=', input.orgId)
          .where('source_id', '=', input.sourceId)
          .where('run_id', '=', input.runId)
          .returning('source_id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'lease renew',
    );
  }
}

interface SourceWriteLeaseRow {
  source_id: string;
  run_id: string;
  node_id: string;
  lease_epoch: number;
  expires_at: string;
}

function toRecord(row: SourceWriteLeaseRow): SourceWriteLeaseRecord {
  return {
    sourceId: row.source_id,
    runId: row.run_id,
    nodeId: row.node_id,
    leaseEpoch: row.lease_epoch,
    expiresAt: row.expires_at,
  };
}
