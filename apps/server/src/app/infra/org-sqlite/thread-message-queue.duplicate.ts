import type { PersistenceProvider } from '../persistence/persistence-provider.ts';

export interface DuplicateThreadMessageInput {
  orgId: string;
  threadId: string;
  clientEventId: string;
  threadScoped: boolean;
}

export interface DuplicateThreadMessage {
  threadSeq: number | null;
  itemIds: string[];
  duplicate: true;
}

export async function duplicateThreadMessage(
  persistence: PersistenceProvider,
  input: DuplicateThreadMessageInput,
): Promise<DuplicateThreadMessage | null> {
  const session = await persistence.openOrg(input.orgId);
  if (input.threadScoped) {
    const row = await session.kysely
      .selectFrom('run_events')
      .select('thread_seq')
      .where('org_id', '=', input.orgId)
      .where('thread_id', '=', input.threadId)
      .where('client_event_id', '=', input.clientEventId)
      .where('conversational', '=', 1)
      .executeTakeFirst();
    return row === undefined ? null : { threadSeq: row.thread_seq, itemIds: [], duplicate: true };
  }
  const row = await session.kysely
    .selectFrom('thread_message_queue')
    .select('item_id')
    .where('org_id', '=', input.orgId)
    .where('thread_id', '=', input.threadId)
    .where('client_event_id', '=', input.clientEventId)
    .executeTakeFirst();
  return row === undefined ? null : { threadSeq: null, itemIds: [], duplicate: true };
}
