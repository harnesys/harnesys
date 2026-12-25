import { Database } from 'bun:sqlite';
import {
  type AgentDefinition,
  createRunClaimer,
  createRunEngine,
  InMemoryRunEventStore,
  InMemoryRunLifecycleStore,
  type ModelsPort,
  NOOP_LOGGER,
  type PendingSessionEvent,
  type PermissionMap,
  type RunClaimer,
  type ToolDefinition,
} from 'harnesys';
import { CREATE_RUN_SNAPSHOTS_SQL } from '../org-sqlite/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createBranchSeed } from './branch-state-seed.ts';
import { immediateCheckpointSinkOf } from './immediate-checkpoint.sink.ts';
import { MemoryThreads } from './prepare-org-target.fakes.ts';
import { RuntimeStateStore } from './runtime-state.adapter.ts';

class MemoryOrgProvider extends PersistenceProvider {
  readonly dialect = 'sqlite' as const;

  constructor(private readonly session: OrgSession) {
    super();
  }

  override openOrg(): Promise<OrgSession> {
    return Promise.resolve(this.session);
  }
}

export const THREAD_ID = 'thread-hitl';
export const CWD = '/private/var/folders/9n/rd8dcm_j16g_hg2pv661mn3w0000gn/T/opencode';
export const counts = { spawn: 0, deploy: 0 };

function tool(name: string, op: string, bump: () => void): ToolDefinition {
  return {
    name,
    description: 'side effect',
    operations: [op],
    input: { type: 'object', properties: {} },
    execute: () => {
      bump();
      return name;
    },
  };
}

const SPAWN = tool('spawn_thing', 'process', () => {
  counts.spawn += 1;
});
const DEPLOY = tool('deploy_thing', 'deploy', () => {
  counts.deploy += 1;
});

const PERMISSIONS: PermissionMap = { 'tool:spawn_thing': 'ask', 'tool:deploy_thing': 'ask' };

export function agentOf(): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'prov', model: 'main-model' },
    budget: { maxSteps: 50, policy: 'error' },
    graph: {
      nodes: {
        start: { type: 'core:start' },
        think: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          tools: ['spawn_thing', 'deploy_thing'],
        },
        act: { type: 'tool:call', calls: '$output.toolCalls', concurrency: 'parallel' },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'think' },
        { from: 'think', to: 'act', when: '$output.finishReason = "tool-calls"' },
        { from: 'think', to: 'end', when: '$output.finishReason = "stop"' },
        { from: 'think', to: 'end' },
        { from: 'act', to: 'think' },
      ],
    },
  };
}

const originalFetch = globalThis.fetch;

export function restoreFetch(): void {
  globalThis.fetch = originalFetch;
}

function sse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function chunk(delta: object, finish?: string): string {
  return JSON.stringify({
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'main-model',
    choices: [{ index: 0, delta, ...(finish ? { finish_reason: finish } : {}) }],
  });
}

function toolCallChunk(id: string, name: string, args: Record<string, unknown>, index = 0): string {
  return JSON.stringify({
    id: 'c1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'main-model',
    choices: [
      {
        index: 0,
        delta: {
          role: 'assistant',
          tool_calls: [
            { index, id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
          ],
        },
      },
    ],
  });
}

export interface ModelToolCall {
  name: string;
  args?: Record<string, unknown>;
}
export type ModelScript = Array<ModelToolCall | ModelToolCall[] | null>;

export function installModelScript(script: ModelScript): void {
  let step = 0;
  globalThis.fetch = Object.assign(
    async () => {
      const next = script[step];
      step += 1;
      if (!next) {
        return sse([chunk({ role: 'assistant', content: 'done' }, 'stop')]);
      }
      const calls = Array.isArray(next) ? next : [next];
      const ids =
        calls.length === 1
          ? [`call_${step}`]
          : calls.map((_, index) => `call_${step}_${index + 1}`);
      return sse([
        ...calls.map((call, index) =>
          toolCallChunk(
            ids[index] ?? `call_${step}_${index + 1}`,
            call.name,
            call.args ?? {},
            index,
          ),
        ),
        chunk({}, 'tool_calls'),
      ]);
    },
    { preconnect: () => {} },
  );
}

const MODELS: ModelsPort = {
  get: async () =>
    ({
      name: 'main-model',
      driver: 'openai-compatible',
      apiUrl: 'http://127.0.0.1:9/v1',
      enabled: true,
      model: { name: 'main-model', context_length: 128000 },
    }) as never,
};

const sqlite = new Database(':memory:');
sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
const stateSession = (() => {
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  return { kysely, kyselyReader: kysely };
})();
const stateTransactions = new OrgTransactionStore(
  new MemoryOrgProvider({
    orgId: 'org-1',
    dialect: 'sqlite',
    kysely: stateSession.kysely,
    kyselyReader: stateSession.kyselyReader,
  }),
  new RecordingLogger(),
);

export interface Stack {
  claimer: RunClaimer;
  lifecycle: InMemoryRunLifecycleStore;
  events: InMemoryRunEventStore;
}

export function snapshotStatus(runId: string): string | null {
  const row = sqlite.query('SELECT status FROM run_snapshots WHERE run_id = ?').get(runId) as {
    status: string;
  } | null;
  return row?.status ?? null;
}

export async function approve(
  stack: Stack,
  runId: string,
  askId: string,
  payload: unknown,
): Promise<void> {
  const rec = await stack.lifecycle.get(runId);
  if (rec?.status !== 'needs_input') {
    throw new Error(`run ${runId} is ${rec?.status ?? 'unknown'}, not needs_input`);
  }
  const answer = { type: 'hitl.answer', interruptId: askId, payload } as PendingSessionEvent;
  await stack.lifecycle.transition(runId, rec.leaseEpoch, {
    from: rec.status,
    to: 'queued',
    interruptId: null,
    waitFireAt: null,
    events: [answer],
  });
  stack.claimer.kick();
}

export function buildStack(): Stack {
  const events = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(events);
  const engine = createRunEngine({
    lifecycle,
    events,
    instanceId: 'test-node',
    models: MODELS,
    toolRegistry: new Map([
      [SPAWN.name, SPAWN],
      [DEPLOY.name, DEPLOY],
    ]),
    toolMessages: 'ordered',
    agents: { resolve: () => undefined },
    logger: NOOP_LOGGER,
  });
  const threads = new MemoryThreads();
  const now = new Date().toISOString();
  threads.thread = {
    id: THREAD_ID,
    orgId: 'org-1',
    title: 't',
    kind: 'chat',
    visibility: 'org',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 1 },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    workspaceRef: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const branchSeed = createBranchSeed({
    orgId: 'org-1',
    sessions: new Map(),
    threads,
    events,
    lifecycle,
    stateFactory: (threadId, runId) =>
      new RuntimeStateStore(
        'org-1',
        threadId,
        runId,
        stateSession,
        immediateCheckpointSinkOf('org-1', stateTransactions),
      ),
  });
  const claimer = createRunClaimer({
    lifecycle,
    engine,
    instanceId: 'test-node',
    targets: {
      resolve: (threadId, runId) =>
        branchSeed.seededRunState(threadId, runId ?? null).then((state) => ({
          state,
          agent: agentOf(),
          permissions: PERMISSIONS,
          paths: { cwd: CWD },
        })),
    },
  });
  return { claimer, lifecycle, events };
}
