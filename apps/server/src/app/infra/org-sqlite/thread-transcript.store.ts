import type { MessageQuote } from '@harnesys/contracts';
import type { Attachment } from 'harnesys';
import { type Kysely, sql, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';
import { bumpThreadConversationCount } from './thread-conversation-count.ts';

export interface ThreadAuthor {
  provider: string;
  providerUserId: string;
  displayName: string;
  actorId?: string;
}

export interface AppendPeopleMessageInput {
  threadId: string;
  text: string;
  attachments?: Attachment[] | null;
  origin?: string | null;
  clientEventId?: string | null;
  quote?: MessageQuote | null;
  author?: ThreadAuthor | null;
  mentionedActorIds?: string[] | null;
}

export interface AppendPeopleMessageResult {
  threadSeq: number;
  duplicate: boolean;
}

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

async function nextThreadSeq(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
): Promise<number> {
  const row = await executor
    .updateTable('threads')
    .set({ last_thread_seq: sql<number>`last_thread_seq + 1` })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .returning('last_thread_seq')
    .executeTakeFirst();
  if (row === undefined) {
    throw new ThreadValidationException(`thread not found: ${threadId}`);
  }
  return row.last_thread_seq;
}

export async function appendPeopleMessage(
  persistence: PersistenceProvider,
  orgId: string,
  input: AppendPeopleMessageInput,
): Promise<AppendPeopleMessageResult> {
  return await orgTransactions().runInTransaction(
    orgId,
    async () => {
      await persistence.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      if (input.clientEventId) {
        const existing = await executor
          .selectFrom('run_events')
          .select('thread_seq')
          .where('org_id', '=', orgId)
          .where('thread_id', '=', input.threadId)
          .where('client_event_id', '=', input.clientEventId)
          .where('conversational', '=', 1)
          .executeTakeFirst();
        if (existing !== undefined) {
          return { threadSeq: existing.thread_seq, duplicate: true };
        }
      }
      const threadSeq = await nextThreadSeq(executor, orgId, input.threadId);
      await insertPeopleEvent(executor, orgId, input, threadSeq);
      await bumpThreadConversationCount(executor, orgId, input.threadId, 1);
      return { threadSeq, duplicate: false };
    },
    'transcript append',
  );
}

async function insertPeopleEvent(
  executor: OrgExecutor,
  orgId: string,
  input: AppendPeopleMessageInput,
  threadSeq: number,
): Promise<void> {
  const event = {
    type: 'user',
    text: input.text,
    ...(input.attachments && input.attachments.length > 0
      ? { attachments: input.attachments }
      : {}),
    ...(input.origin ? { origin: input.origin } : {}),
    ...(input.clientEventId ? { clientEventId: input.clientEventId } : {}),
    ...(input.quote ? { quote: input.quote } : {}),
    ...(input.author ? { author: input.author } : {}),
    ...(input.mentionedActorIds && input.mentionedActorIds.length > 0
      ? { mentionedActorIds: input.mentionedActorIds }
      : {}),
  };
  await executor
    .insertInto('run_events')
    .values({
      org_id: orgId,
      thread_id: input.threadId,
      thread_seq: threadSeq,
      run_id: null,
      seq: null,
      type: 'user',
      timestamp: Date.now(),
      metadata: JSON.stringify(event),
      client_event_id: input.clientEventId ?? null,
      conversational: 1,
    })
    .execute();
}

export interface ConversationalEventRow {
  threadSeq: number;
  type: string;
  metadata: Record<string, unknown>;
}

export async function getThreadEventRow(
  persistence: PersistenceProvider,
  orgId: string,
  threadId: string,
  threadSeq: number,
): Promise<ConversationalEventRow | undefined> {
  const session = await persistence.openOrg(orgId);
  const row = await kyselyExecutorFor(orgId, session)
    .selectFrom('run_events')
    .select(['thread_seq', 'type', 'metadata'])
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '=', threadSeq)
    .executeTakeFirst();
  return row === undefined
    ? undefined
    : { threadSeq: row.thread_seq, type: row.type, metadata: parseMetadata(row.metadata) };
}

function parseMetadata(raw: string | null): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
