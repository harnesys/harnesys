import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function findReflectedAt(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
): Promise<string | undefined> {
  const row = await executor
    .selectFrom('memory_reflects')
    .select('last_reflected_at')
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .executeTakeFirst();
  return row?.last_reflected_at;
}

export async function claimReflection(
  executor: OrgExecutor,
  input: {
    orgId: string;
    agentName: string;
    expectedLastReflectedAt?: string;
    reflectedAt: string;
  },
): Promise<boolean> {
  if (input.expectedLastReflectedAt === undefined) {
    await executor
      .insertInto('memory_reflects')
      .values({
        org_id: input.orgId,
        agent_name: input.agentName,
        last_reflected_at: input.reflectedAt,
      })
      .onConflict((conflict) => conflict.columns(['org_id', 'agent_name']).doNothing())
      .execute();
    const row = await executor
      .selectFrom('memory_reflects')
      .select('last_reflected_at')
      .where('org_id', '=', input.orgId)
      .where('agent_name', '=', input.agentName)
      .executeTakeFirstOrThrow();
    return row.last_reflected_at === input.reflectedAt;
  }
  const result = await executor
    .updateTable('memory_reflects')
    .set({ last_reflected_at: input.reflectedAt })
    .where('org_id', '=', input.orgId)
    .where('agent_name', '=', input.agentName)
    .where('last_reflected_at', '=', input.expectedLastReflectedAt)
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}
