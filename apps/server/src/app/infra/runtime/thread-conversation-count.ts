import { sql } from 'kysely';
import type { RunWriteExecutor } from './run-append-context.ts';

export async function bumpRunThreadConversationCount(
  executor: RunWriteExecutor,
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
      conversation_count: sql<number>`MAX(0, conversation_count + ${delta})`,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .execute();
}
