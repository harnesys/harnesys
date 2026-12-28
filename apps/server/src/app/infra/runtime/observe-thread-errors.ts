import type { SessionEvent } from 'harnesys';
import type { Kysely } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { ThreadRunEvent } from '../../domain/thread/thread-events.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export interface ThreadErrorSession {
  readonly kysely: Kysely<OrgDB>;
  readonly kyselyReader: Kysely<OrgDB>;
}

const OBSERVED_THREAD_EVENT_TYPES: ReadonlySet<string> = new Set([
  'run.failed',
  'run.completed',
  'run.cancelled',
  'done',
  'ask',
  'run.started',
]);

export async function observeThreadErrors(
  session: ThreadErrorSession,
  orgId: string,
  threadId: string,
  runId: string,
  events: SessionEvent[],
): Promise<ThreadRunEvent[]> {
  if (!events.some((event) => OBSERVED_THREAD_EVENT_TYPES.has(event.type))) {
    return [];
  }
  if (await isChildRun(session, orgId, runId)) {
    return [];
  }
  const observed: ThreadRunEvent[] = [];
  for (const event of events) {
    const threadEvent = await observeThreadEvent(session, orgId, threadId, runId, event);
    if (threadEvent !== null) {
      observed.push(threadEvent);
    }
  }
  return observed;
}

async function isChildRun(
  session: ThreadErrorSession,
  orgId: string,
  runId: string,
): Promise<boolean> {
  const row = await kyselyExecutorFor(orgId, session)
    .selectFrom('runs')
    .select('parent_run_id')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return row?.parent_run_id != null;
}

async function observeThreadEvent(
  session: ThreadErrorSession,
  orgId: string,
  threadId: string,
  runId: string,
  event: SessionEvent,
): Promise<ThreadRunEvent | null> {
  if (event.type === 'run.failed') {
    const message = readMessage(event);
    const at = new Date().toISOString();
    await writeLastError(session, orgId, threadId, { runId, message, at });
    return { type: 'failed', threadId, runId, message, at };
  }
  if (event.type === 'run.completed' || event.type === 'run.cancelled' || event.type === 'done') {
    const reason = event.type === 'run.cancelled' ? readReason(event) : undefined;
    return {
      type: 'finished',
      threadId,
      runId,
      status: terminalStatusOf(event.type),
      ...(reason === undefined ? {} : { reason }),
    };
  }
  if (event.type === 'ask') {
    const source = (event as { source?: unknown }).source;
    return {
      type: 'parked',
      threadId,
      runId,
      source: typeof source === 'string' ? source : 'interrupt',
    };
  }
  if (event.type === 'run.started') {
    await clearLastError(session, orgId, threadId);
    return { type: 'cleared', threadId, runId };
  }
  return null;
}

function terminalStatusOf(
  type: 'run.completed' | 'run.cancelled' | 'done',
): 'completed' | 'cancelled' {
  return type === 'run.cancelled' ? 'cancelled' : 'completed';
}

function readMessage(event: SessionEvent): string {
  const message = (event as { message?: unknown }).message;
  return typeof message === 'string' && message ? message : 'run failed';
}

function readReason(event: SessionEvent): string | undefined {
  const reason = (event as { reason?: unknown }).reason;
  return typeof reason === 'string' && reason ? reason : undefined;
}

async function writeLastError(
  session: ThreadErrorSession,
  orgId: string,
  threadId: string,
  lastError: { runId: string; message: string; at: string },
): Promise<void> {
  await orgTransactions().runInTransaction(
    orgId,
    async () => {
      const row = await kyselyExecutorFor(orgId, session)
        .selectFrom('threads')
        .select('metadata')
        .where('org_id', '=', orgId)
        .where('id', '=', threadId)
        .executeTakeFirst();
      if (!row) {
        return;
      }
      const metadata = parseMetadata(row.metadata);
      metadata.lastError = lastError;
      await writeExecutorFor(orgId)
        .updateTable('threads')
        .set({ metadata: JSON.stringify(metadata) })
        .where('org_id', '=', orgId)
        .where('id', '=', threadId)
        .execute();
    },
    'thread last error write',
  );
}

async function clearLastError(
  session: ThreadErrorSession,
  orgId: string,
  threadId: string,
): Promise<void> {
  await orgTransactions().runInTransaction(
    orgId,
    async () => {
      const row = await kyselyExecutorFor(orgId, session)
        .selectFrom('threads')
        .select('metadata')
        .where('org_id', '=', orgId)
        .where('id', '=', threadId)
        .executeTakeFirst();
      if (!row) {
        return;
      }
      const metadata = parseMetadata(row.metadata);
      if (metadata.lastError === undefined) {
        return;
      }
      delete metadata.lastError;
      await writeExecutorFor(orgId)
        .updateTable('threads')
        .set({ metadata: JSON.stringify(metadata) })
        .where('org_id', '=', orgId)
        .where('id', '=', threadId)
        .execute();
    },
    'thread last error clear',
  );
}

function parseMetadata(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
