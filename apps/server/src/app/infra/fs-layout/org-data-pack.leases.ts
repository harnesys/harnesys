import { randomUUID } from 'node:crypto';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import type { OrgDataPackContext } from './org-data-pack.types.ts';
import { BACKUP_LEASE_TTL_MS } from './org-data-pack.types.ts';

export async function acquireLease(
  ctx: OrgDataPackContext,
  orgId: string,
  sourceId: string,
  nodeId: string,
): Promise<boolean> {
  let acquired = false;
  await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await ctx.persistence.openOrg(orgId);
      const db = writeExecutorFor(orgId);
      const now = new Date();
      const existing = await db
        .selectFrom('source_write_leases')
        .select(['expires_at'])
        .where('org_id', '=', orgId)
        .where('source_id', '=', sourceId)
        .executeTakeFirst();
      if (existing !== undefined && new Date(existing.expires_at).getTime() > now.getTime()) {
        return;
      }
      await db
        .insertInto('source_write_leases')
        .values({
          org_id: orgId,
          source_id: sourceId,
          run_id: `backup-${randomUUID()}`,
          node_id: nodeId,
          expires_at: new Date(now.getTime() + BACKUP_LEASE_TTL_MS).toISOString(),
        })
        .onConflict((conflict) =>
          conflict.columns(['org_id', 'source_id']).doUpdateSet({
            run_id: `backup-${randomUUID()}`,
            node_id: nodeId,
            expires_at: new Date(now.getTime() + BACKUP_LEASE_TTL_MS).toISOString(),
          }),
        )
        .execute();
      acquired = true;
    },
    'backup source quiesce',
  );
  return acquired;
}

export async function releaseLease(
  ctx: OrgDataPackContext,
  orgId: string,
  sourceId: string,
): Promise<void> {
  await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await ctx.persistence.openOrg(orgId);
      await writeExecutorFor(orgId)
        .deleteFrom('source_write_leases')
        .where('org_id', '=', orgId)
        .where('source_id', '=', sourceId)
        .where('run_id', 'like', 'backup-%')
        .execute();
    },
    'backup source release',
  );
}
