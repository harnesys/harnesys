import { type Kysely, sql, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export async function bumpThreadConversationCount(
  executor: Kysely<OrgDB> | Transaction<OrgDB>,
  orgId: string,
  threadId: string,
  delta: number,
): Promise<void> {
  if (delta === 0) {
    return;
  }
  await executor
    .updateTable('threads')
    .set({
      conversation_count: sql<number>`case when conversation_count + ${delta} < 0 then 0 else conversation_count + ${delta} end`,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .execute();
}
