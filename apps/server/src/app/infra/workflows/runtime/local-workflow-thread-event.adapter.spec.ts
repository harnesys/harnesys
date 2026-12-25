import { describe, expect, test } from 'bun:test';
import { parseThreadEventText, threadWakeView } from '@harnesys/studio-shared';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import {
  ThreadEventsPort,
  type ThreadRunEvent,
} from '../../../domain/thread/thread-events.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type {
  WorkflowRunSettledThreadEventInput,
  WorkflowRunStartedThreadEventInput,
} from '../../../domain/workflow/run/workflow-thread-event.port.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import {
  LocalWorkflowThreadEventAdapter,
  workflowRunSettledThreadEventClientId,
  workflowRunThreadEventClientId,
} from './local-workflow-thread-event.adapter.ts';
import {
  createSqliteWorkflowRuntimeStore,
  type SqliteWorkflowRuntimeStore,
} from './sql/workflow-runtime.sql.test-fixtures.ts';

class FakeThreadEvents extends ThreadEventsPort {
  emitted: Array<{ orgId: string; event: ThreadRunEvent }> = [];
  override subscribe(): () => void {
    return () => {};
  }
  override emit(orgId: string, event: ThreadRunEvent): void {
    this.emitted.push({ orgId, event });
  }
}

const RUN_ID = '00000000-0000-4000-8000-000000000777';
const WORKFLOW_ID = '00000000-0000-4000-8000-000000000888';
const THREAD_ID = '00000000-0000-4000-8000-000000000999';
const HIDDEN_THREAD_ID = '00000000-0000-4000-8000-000000000aaa';
const NOW = '2026-01-02T03:04:05.000Z';

async function insertThread(
  store: SqliteWorkflowRuntimeStore,
  id: string,
  kind: 'chat' | 'workflow',
): Promise<void> {
  await store.transactions.runInTransaction(store.orgId, async () => {
    await store.provider.openOrg(store.orgId);
    await writeExecutorFor(store.orgId)
      .insertInto('threads')
      .values({
        id,
        org_id: store.orgId,
        title: `thread ${id}`,
        kind,
        visibility: 'org',
        dm_key: null,
        auto_reply_agent_id: null,
        policy: '{"version":1}',
        last_thread_seq: 0,
        conversation_count: 0,
        parent_thread_id: null,
        fork_at: null,
        inherited_event_count: '0',
        metadata: '{}',
        issue_id: null,
        run_profile_id: null,
        workspace_ref: null,
        archived_at: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
  });
}

async function insertAgent(store: SqliteWorkflowRuntimeStore, id: string): Promise<void> {
  await store.transactions.runInTransaction(store.orgId, async () => {
    await store.provider.openOrg(store.orgId);
    await writeExecutorFor(store.orgId)
      .insertInto('agents')
      .values({
        id,
        org_id: store.orgId,
        name: `agent ${id}`,
        role: 'assistant',
        instructions: '',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
  });
}

function setup(
  threads: Array<{ id: string; kind: 'chat' | 'workflow' }>,
  executor?: LocalExecutorPort,
) {
  const store = createSqliteWorkflowRuntimeStore();
  bindOrgTransactions(store.transactions);
  const events = new FakeThreadEvents();
  const threadsRepo = {
    findById: async (_orgId: string, id: string) => {
      const thread = threads.find((entry) => entry.id === id);
      return thread === undefined ? undefined : ({ id, kind: thread.kind } as ThreadRecord);
    },
  } as ThreadRepositoryPort;
  const adapter = new LocalWorkflowThreadEventAdapter(
    threadsRepo,
    store.transactions,
    store.provider,
    events,
    executor,
  );
  return { store, adapter, events };
}

function input(
  overrides: Partial<WorkflowRunStartedThreadEventInput> = {},
): WorkflowRunStartedThreadEventInput {
  return {
    orgId: 'org-placeholder',
    runId: RUN_ID,
    workflowId: WORKFLOW_ID,
    workflowName: 'Nightly audit',
    status: 'queued',
    origin: 'thread',
    originRef: { threadId: THREAD_ID, messageId: 'msg-1' },
    at: NOW,
    ...overrides,
  };
}

describe('LocalWorkflowThreadEventAdapter', () => {
  test('writes a parseable kind:workflow event into the origin transcript without waking an agent', async () => {
    const { store, adapter, events } = setup([{ id: THREAD_ID, kind: 'chat' }]);
    try {
      await insertThread(store, THREAD_ID, 'chat');
      const orgId = store.orgId;
      await adapter.recordRunStarted(input({ orgId }));
      const session = await store.provider.openOrg(orgId);
      const rows = await session.kyselyReader
        .selectFrom('run_events')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('thread_id', '=', THREAD_ID)
        .where('conversational', '=', 1)
        .execute();
      expect(rows).toHaveLength(1);
      const row = rows[0];
      if (row === undefined) {
        throw new Error('expected a run event row');
      }
      expect(row.client_event_id).toBe(workflowRunThreadEventClientId(RUN_ID));
      const metadata = JSON.parse(row.metadata ?? '{}') as { text: string; origin?: string };
      expect(metadata.origin).toBe('workflow');
      const parsed = parseThreadEventText(metadata.text);
      expect(parsed).not.toBeNull();
      expect(parsed).toMatchObject({
        kind: 'workflow',
        source: WORKFLOW_ID,
        code: RUN_ID,
        badge: 'Nightly audit',
        status: 'queued',
        at: NOW,
        title: 'Nightly audit',
        fields: [
          { label: 'Workflow', value: 'Nightly audit' },
          { label: 'Run', value: RUN_ID },
        ],
        body: '',
      });
      expect(threadWakeView(metadata.text)).toEqual(parsed);
      const queued = await session.kyselyReader
        .selectFrom('thread_message_queue')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('thread_id', '=', THREAD_ID)
        .execute();
      expect(queued).toHaveLength(0);
      expect(events.emitted).toHaveLength(1);
      expect(events.emitted[0]).toMatchObject({
        orgId,
        event: { type: 'events', threadId: THREAD_ID },
      });

      // A repeated call for the same run is deduplicated by clientEventId.
      await adapter.recordRunStarted(input({ orgId }));
      const afterReplay = await session.kyselyReader
        .selectFrom('run_events')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('thread_id', '=', THREAD_ID)
        .where('conversational', '=', 1)
        .execute();
      expect(afterReplay).toHaveLength(1);
      expect(events.emitted).toHaveLength(1);
    } finally {
      unbindOrgTransactions(store.transactions);
      store.close();
    }
  });

  test('queues a targeted settle report and drains the thread for the calling agent', async () => {
    const drained: string[] = [];
    const executor = {
      drainMessageQueue: async (_orgId: string, threadId: string) => {
        drained.push(threadId);
        return { status: 'empty' as const };
      },
    } as LocalExecutorPort;
    const { store, adapter, events } = setup([{ id: THREAD_ID, kind: 'chat' }], executor);
    try {
      await insertThread(store, THREAD_ID, 'chat');
      const orgId = store.orgId;
      const agentId = '00000000-0000-4000-8000-000000000123';
      await insertAgent(store, agentId);
      const settledInput: WorkflowRunSettledThreadEventInput = {
        ...input({ orgId, originRef: { threadId: THREAD_ID, agentId } }),
        status: 'completed',
        outcome: 'completed',
        verdict: 'ok',
        stopReason: null,
        errorCode: null,
        errorMessage: null,
        at: NOW,
      };
      await adapter.recordRunSettled(settledInput);
      await adapter.recordRunSettled(settledInput);
      const session = await store.provider.openOrg(orgId);
      const rows = await session.kyselyReader
        .selectFrom('run_events')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('thread_id', '=', THREAD_ID)
        .where('conversational', '=', 1)
        .execute();
      expect(rows).toHaveLength(1);
      const metadata = JSON.parse(rows[0]?.metadata ?? '{}') as { text: string };
      expect(rows[0]?.client_event_id).toBe(workflowRunSettledThreadEventClientId(RUN_ID));
      const parsed = parseThreadEventText(metadata.text);
      expect(parsed).toMatchObject({
        kind: 'workflow',
        code: RUN_ID,
        status: 'completed',
        instructions: expect.stringContaining('workflow_run_admin'),
      });
      const queued = await session.kyselyReader
        .selectFrom('thread_message_queue')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('thread_id', '=', THREAD_ID)
        .execute();
      expect(queued).toHaveLength(1);
      expect(queued[0]?.target_agent_id).toBe(agentId);
      expect(drained).toEqual([THREAD_ID]);
      expect(events.emitted).toHaveLength(1);
    } finally {
      unbindOrgTransactions(store.transactions);
      store.close();
    }
  });

  test('skips hidden workflow threads, non-thread origins and missing threads', async () => {
    const { store, adapter, events } = setup([
      { id: HIDDEN_THREAD_ID, kind: 'workflow' },
      { id: THREAD_ID, kind: 'chat' },
    ]);
    try {
      await insertThread(store, HIDDEN_THREAD_ID, 'workflow');
      await insertThread(store, THREAD_ID, 'chat');
      const orgId = store.orgId;
      await adapter.recordRunStarted(input({ orgId, originRef: { threadId: HIDDEN_THREAD_ID } }));
      await adapter.recordRunStarted(input({ orgId, origin: 'subflow' }));
      await adapter.recordRunStarted(input({ orgId, origin: 'api' }));
      await adapter.recordRunStarted(
        input({ orgId, originRef: { threadId: '00000000-0000-4000-8000-000000000bbb' } }),
      );
      const session = await store.provider.openOrg(orgId);
      const rows = await session.kyselyReader
        .selectFrom('run_events')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('conversational', '=', 1)
        .execute();
      expect(rows).toHaveLength(0);
      expect(events.emitted).toHaveLength(0);
    } finally {
      unbindOrgTransactions(store.transactions);
      store.close();
    }
  });
});
