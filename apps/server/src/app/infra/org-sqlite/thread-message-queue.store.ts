import type { MessageQuote } from '@harnesys/contracts';
import type { Attachment } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';
import { duplicateThreadMessage } from './thread-message-queue.duplicate.ts';
import { mapQueueRow, type QueuedThreadMessage } from './thread-message-queue.row.ts';
import { appendPeopleMessage } from './thread-transcript.store.ts';

export type { QueuedThreadMessage } from './thread-message-queue.row.ts';

export interface EnqueueThreadMessageInput {
  threadId: string;
  threadSeq?: number | null;
  text: string;
  attachments?: Attachment[] | null;
  origin?: string | null;
  clientEventId?: string | null;
  mode?: string | null;
  quote?: MessageQuote | null;
  author?: { provider: string; providerUserId: string; displayName: string } | null;
  targetAgentIds?: string[];
  threadScoped?: boolean;
  targetRunId?: string | null;
}

export interface EnqueueThreadMessageResult {
  threadSeq: number | null;
  itemIds: string[];
  duplicate: boolean;
}

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

function writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
  return transactionExecutorOf(orgId) ?? session.kysely;
}

async function insertTargets(
  executor: OrgExecutor,
  orgId: string,
  input: EnqueueThreadMessageInput,
  targets: string[],
  threadSeq: number,
): Promise<string[]> {
  const itemIds: string[] = [];
  for (const targetAgentId of targets) {
    const inserted = await executor
      .insertInto('thread_message_queue')
      .values({
        item_id: crypto.randomUUID(),
        org_id: orgId,
        thread_id: input.threadId,
        thread_seq: threadSeq,
        target_agent_id: targetAgentId,
        mode: input.mode ? input.mode : null,
        queued_at: new Date().toISOString(),
      })
      .onConflict((conflict) => conflict.doNothing())
      .returning('item_id')
      .executeTakeFirst();
    if (inserted !== undefined) {
      itemIds.push(inserted.item_id);
    }
  }
  return itemIds;
}

async function enqueueSingle(
  executor: OrgExecutor,
  orgId: string,
  input: EnqueueThreadMessageInput,
): Promise<EnqueueThreadMessageResult> {
  const duplicate = input.clientEventId
    ? await executor
        .selectFrom('thread_message_queue')
        .select('item_id')
        .where('org_id', '=', orgId)
        .where('thread_id', '=', input.threadId)
        .where('client_event_id', '=', input.clientEventId)
        .executeTakeFirst()
    : undefined;
  if (duplicate !== undefined) {
    return { threadSeq: null, itemIds: [], duplicate: true };
  }
  const inserted = await executor
    .insertInto('thread_message_queue')
    .values({
      item_id: crypto.randomUUID(),
      org_id: orgId,
      thread_id: input.threadId,
      thread_seq: input.threadSeq ?? null,
      text: input.text,
      attachments: input.attachments ? JSON.stringify(input.attachments) : null,
      origin: input.origin ? input.origin : null,
      client_event_id: input.clientEventId ? input.clientEventId : null,
      mode: input.mode ? input.mode : null,
      quote: input.quote ? JSON.stringify(input.quote) : null,
      target_run_id: input.targetRunId ? input.targetRunId : null,
      target_agent_id: input.targetAgentIds?.[0] ? input.targetAgentIds[0] : null,
      queued_at: new Date().toISOString(),
    })
    .onConflict((conflict) => conflict.doNothing())
    .returning('item_id')
    .executeTakeFirst();
  return {
    threadSeq: null,
    itemIds: inserted === undefined ? [] : [inserted.item_id],
    duplicate: inserted === undefined,
  };
}

export async function enqueueThreadMessage(
  transactions: OrgTransactionPort,
  persistence: PersistenceProvider,
  orgId: string,
  input: EnqueueThreadMessageInput,
): Promise<EnqueueThreadMessageResult> {
  try {
    return await transactions.runInTransaction(orgId, () =>
      enqueueInUnit(persistence, orgId, input),
    );
  } catch (error) {
    if (!isUniqueViolation(error) || !input.clientEventId) {
      throw error;
    }
    const existing = await duplicateThreadMessage(persistence, {
      orgId,
      threadId: input.threadId,
      clientEventId: input.clientEventId,
      threadScoped: input.threadScoped === true,
    });
    if (existing === null) {
      throw error;
    }
    return existing;
  }
}

async function enqueueInUnit(
  persistence: PersistenceProvider,
  orgId: string,
  input: EnqueueThreadMessageInput,
): Promise<EnqueueThreadMessageResult> {
  const session = await persistence.openOrg(orgId);
  const executor = writeExecutor(orgId, session);
  if (!input.threadScoped) {
    return enqueueSingle(executor, orgId, input);
  }
  const targets = input.targetAgentIds ?? [];
  const people = await appendPeopleMessage(persistence, orgId, {
    threadId: input.threadId,
    text: input.text,
    attachments: input.attachments ?? null,
    origin: input.origin ?? null,
    clientEventId: input.clientEventId ?? null,
    quote: input.quote ?? null,
    author: input.author ?? null,
  });
  if (people.duplicate) {
    return { threadSeq: people.threadSeq, itemIds: [], duplicate: true };
  }
  return {
    threadSeq: people.threadSeq,
    itemIds: await insertTargets(executor, orgId, input, targets, people.threadSeq),
    duplicate: false,
  };
}

function queuedSelect(executor: OrgExecutor, orgId: string, threadId: string) {
  return executor
    .selectFrom('thread_message_queue as queue')
    .leftJoin('run_events as event', (join) =>
      join
        .onRef('event.org_id', '=', 'queue.org_id')
        .onRef('event.thread_id', '=', 'queue.thread_id')
        .onRef('event.thread_seq', '=', 'queue.thread_seq'),
    )
    .select([
      'queue.item_id',
      'queue.thread_id',
      'queue.thread_seq',
      'queue.target_agent_id',
      'queue.target_run_id',
      'queue.text',
      'queue.attachments',
      'queue.origin',
      'queue.client_event_id',
      'queue.mode',
      'queue.quote',
      'queue.queued_at',
      'queue.delivered_at',
      'event.metadata as event_metadata',
    ])
    .where('queue.org_id', '=', orgId)
    .where('queue.thread_id', '=', threadId);
}

export async function listQueuedThreadMessages(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  targetAgentId?: string,
): Promise<QueuedThreadMessage[]> {
  const session = await persistence.openOrg(orgId);
  const filtered = queuedSelect(kyselyExecutorFor(orgId, session), orgId, threadId).where(
    'queue.delivered_at',
    'is',
    null,
  );
  const rows = await (targetAgentId === undefined
    ? filtered
    : filtered.where('queue.target_agent_id', '=', targetAgentId)
  )
    .orderBy('queue.queued_at', 'asc')
    .execute();
  return rows.map(mapQueueRow);
}

export async function listUndeliveredThreadMessages(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
): Promise<QueuedThreadMessage[]> {
  return (await listQueuedThreadMessages(persistence, orgId, threadId)).filter(
    (item) => item.targetRunId === null,
  );
}

export async function listUndeliveredRunMessages(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  runId: string,
): Promise<QueuedThreadMessage[]> {
  return (await listQueuedThreadMessages(persistence, orgId, threadId)).filter(
    (item) => item.targetRunId === runId,
  );
}

export async function getQueuedThreadMessage(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  itemId: string,
): Promise<QueuedThreadMessage | null> {
  const session = await persistence.openOrg(orgId);
  const row = await queuedSelect(kyselyExecutorFor(orgId, session), orgId, threadId)
    .where('queue.delivered_at', 'is', null)
    .where('queue.item_id', '=', itemId)
    .executeTakeFirst();
  return row === undefined ? null : mapQueueRow(row);
}

export async function latestDeliveredThreadMessage(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  targetAgentId: string,
): Promise<QueuedThreadMessage | null> {
  const session = await persistence.openOrg(orgId);
  const row = await queuedSelect(kyselyExecutorFor(orgId, session), orgId, threadId)
    .where('queue.target_agent_id', '=', targetAgentId)
    .where('queue.delivered_at', 'is not', null)
    .orderBy('queue.delivered_at', 'desc')
    .orderBy('queue.queued_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row === undefined ? null : mapQueueRow(row);
}

export async function listUndeliveredQueueThreadIds(
  persistence: PersistenceProvider,
  orgId: string,
): Promise<string[]> {
  const session = await persistence.openOrg(orgId);
  const rows = await kyselyExecutorFor(orgId, session)
    .selectFrom('thread_message_queue')
    .select('thread_id')
    .distinct()
    .where('org_id', '=', orgId)
    .where('delivered_at', 'is', null)
    .execute();
  return rows.map((row) => row.thread_id);
}

export async function markThreadMessageDelivered(
  persistence: PersistenceProvider,
  orgId: string,
  itemId: string,
  deliveredAt: string,
): Promise<void> {
  const session = await persistence.openOrg(orgId);
  await writeExecutor(orgId, session)
    .updateTable('thread_message_queue')
    .set({ delivered_at: deliveredAt })
    .where('org_id', '=', orgId)
    .where('item_id', '=', itemId)
    .execute();
}

export async function clearThreadMessageDelivered(
  persistence: PersistenceProvider,
  orgId: string,
  itemId: string,
): Promise<void> {
  const session = await persistence.openOrg(orgId);
  await writeExecutor(orgId, session)
    .updateTable('thread_message_queue')
    .set({ delivered_at: null })
    .where('org_id', '=', orgId)
    .where('item_id', '=', itemId)
    .execute();
}

export async function deleteQueuedThreadMessage(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  itemId: string,
): Promise<string[]> {
  const session = await persistence.openOrg(orgId);
  const removed = await writeExecutor(orgId, session)
    .deleteFrom('thread_message_queue')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('item_id', '=', itemId)
    .where('delivered_at', 'is', null)
    .returning('item_id')
    .execute();
  return removed.map((row) => row.item_id);
}
