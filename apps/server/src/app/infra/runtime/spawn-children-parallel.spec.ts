import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type AgentDefinition,
  type AgentsResolve,
  createRunEngine,
  type ModelsPort,
  NOOP_LOGGER,
  type RunLifecycleStatus,
} from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  openOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import { agentsTable, runsTable, threadsTable } from '../org-sqlite/schema/index.ts';
import {
  sessionOfOrg,
  transactionStoreOf,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import type { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { PendingCheckpointSink } from './pending-checkpoint.sink.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { runStoreSessionOf } from './run-append-context.ts';
import { RuntimeStateStore } from './runtime-state.adapter.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';

const ORG_ID = 'org-spawn-parallel';
const THREAD_ID = 'thread-spawn-parallel';
const PARENT_RUN = 'parent-run';
const AT = '2026-12-03T00:00:00.000Z';
const MODELS: ModelsPort = {
  get: async () => ({
    name: 'test',
    driver: 'openai-compatible',
    enabled: true,
    model: { name: 'test', context_length: 128000 },
  }),
};
const CHILD: AgentDefinition = {
  id: 'child',
  prompts: { main: { instructions: 'work' } },
  graph: {
    nodes: {
      start: { type: 'core:start' },
      end: { type: 'core:end' },
    },
    edges: [{ from: 'start', to: 'end' }],
  },
};

const PLUGIN_CHILD: AgentDefinition = { ...CHILD, id: 'plugin-child' };

function parentOf(count: number, agentId = 'child'): AgentDefinition {
  return {
    id: 'parent',
    prompts: { main: { instructions: 'delegate' } },
    state: {
      initial: {
        spawns: Array.from({ length: count }, (_, index) => ({
          agentId,
          input: `task ${index + 1}`,
          spawnId: `spawn-${index + 1}`,
          budget: { maxSteps: 10 },
        })),
      },
    },
    graph: {
      nodes: {
        start: { type: 'core:start' },
        spawn: { type: 'control:spawn', calls: '$state.spawns' },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'spawn' },
        { from: 'spawn', to: 'end' },
      ],
    },
  };
}

interface Harness {
  home: string;
  layout: HostFsLayoutPort;
  handle: OrgSqliteHandle;
  transactions: OrgTransactionStore;
  lifecycle: SqliteRunLifecycleStore;
  events: SqliteRunEventStore;
  checkpoints: PendingCheckpointStore;
}

function layoutOf(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function setup(options: { hostChild?: boolean } = {}): Harness {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-spawn-parallel-'));
  const layout = layoutOf(home);
  const handle = openOrgSqlite(layout, ORG_ID);
  const now = new Date().toISOString();
  for (const id of options.hostChild === false ? ['parent'] : ['parent', 'child']) {
    handle.db
      .insert(agentsTable)
      .values({
        id,
        orgId: ORG_ID,
        name: id,
        role: 'worker',
        instructions: 'x',
        level: id === 'parent' ? 'top' : 'delegate',
        parentId: id === 'child' ? 'parent' : null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  handle.db
    .insert(threadsTable)
    .values({
      id: THREAD_ID,
      orgId: ORG_ID,
      title: THREAD_ID,
      createdAt: AT,
      updatedAt: AT,
    })
    .run();
  const session = sessionOfOrg(handle, ORG_ID);
  const transactions = transactionStoreOf(session);
  const checkpoints = new PendingCheckpointStore(ORG_ID);
  const events = new SqliteRunEventStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions,
    checkpoints,
  });
  const lifecycle = new SqliteRunLifecycleStore({
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions,
    checkpoints,
    appendWithinTx: (tx, runId, threadId, pending) =>
      events.appendWithinTx(tx, runId, threadId, pending),
  });
  return { home, layout, handle, transactions, lifecycle, events, checkpoints };
}

interface ExecuteOptions {
  agentId?: string;
  agents?: AgentsResolve;
}

async function executeParent(
  harness: Harness,
  spawns: number,
  options: ExecuteOptions = {},
): Promise<void> {
  await harness.lifecycle.create({
    runId: PARENT_RUN,
    threadId: THREAD_ID,
    agentId: 'parent',
    agentName: 'parent',
  });
  await harness.transactions.runInTransaction(ORG_ID, () =>
    harness.lifecycle.claim(PARENT_RUN, 'node-1', 60_000),
  );
  const engine = createRunEngine({
    lifecycle: harness.lifecycle,
    events: harness.events,
    instanceId: 'node-1',
    models: MODELS,
    toolRegistry: new Map(),
    toolMessages: 'ordered',
    agents: options.agents ?? {
      resolve: (id) => (id === 'child' ? CHILD : undefined),
    },
    backgroundReport: () => {},
    logger: NOOP_LOGGER,
  });
  await engine.execute(PARENT_RUN, {
    state: new RuntimeStateStore(
      ORG_ID,
      THREAD_ID,
      PARENT_RUN,
      { kysely: harness.handle.kysely, kyselyReader: harness.handle.kyselyReader },
      new PendingCheckpointSink(harness.checkpoints),
    ),
    agent: parentOf(spawns, options.agentId),
    paths: { cwd: tmpdir() },
  });
  await engine.whenIdle();
}

async function waitForChildren(
  lifecycle: SqliteRunLifecycleStore,
  count: number,
  status: RunLifecycleStatus,
): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const children = await lifecycle.childrenByParent(PARENT_RUN);
    if (children.length === count && children.every((run) => run.status === status)) {
      return;
    }
    await Bun.sleep(10);
  }
}

function foreignKeyErrors(handle: OrgSqliteHandle): unknown[] {
  return handle.sqlite
    .query("SELECT metadata FROM run_events WHERE metadata LIKE '%SQLITE_CONSTRAINT_FOREIGNKEY%'")
    .all();
}

function dispose(harness: Harness): void {
  invalidateOrgSqliteCache(harness.layout, ORG_ID);
  rmSync(harness.home, { recursive: true, force: true });
}

describe('background spawn children on SQLite', () => {
  test('three parallel children of one parent all start and complete', async () => {
    const harness = setup();
    try {
      await executeParent(harness, 3);
      await waitForChildren(harness.lifecycle, 3, 'completed');
      const children = await harness.lifecycle.childrenByParent(PARENT_RUN);
      expect(children.map((run) => run.runId).sort()).toEqual(['spawn-1', 'spawn-2', 'spawn-3']);
      expect(children.every((run) => run.status === 'completed')).toBe(true);
      expect(children.every((run) => run.agentId === 'child')).toBe(true);
      const rows = harness.handle.db
        .select({
          runId: runsTable.runId,
          parentRunId: runsTable.parentRunId,
          agentId: runsTable.agentId,
        })
        .from(runsTable)
        .all()
        .filter((row) => row.runId.startsWith('spawn-'));
      expect(rows.every((row) => row.parentRunId === PARENT_RUN)).toBe(true);
      expect(rows.every((row) => row.agentId === 'child')).toBe(true);
      expect(foreignKeyErrors(harness.handle)).toHaveLength(0);
      await harness.events.close();
    } finally {
      dispose(harness);
    }
  });

  test('a single child still starts and completes', async () => {
    const harness = setup();
    try {
      await executeParent(harness, 1);
      await waitForChildren(harness.lifecycle, 1, 'completed');
      const children = await harness.lifecycle.childrenByParent(PARENT_RUN);
      expect(children).toHaveLength(1);
      expect(children[0]?.runId).toBe('spawn-1');
      expect(children[0]?.parentRunId).toBe(PARENT_RUN);
      expect(children[0]?.agentId).toBe('child');
      expect(foreignKeyErrors(harness.handle)).toHaveLength(0);
      await harness.events.close();
    } finally {
      dispose(harness);
    }
  });

  test('a plugin child persists a null agent_id and completes', async () => {
    const harness = setup({ hostChild: false });
    try {
      await executeParent(harness, 1, {
        agentId: 'plugin-child',
        agents: {
          resolve: (id) => (id === 'plugin-child' ? PLUGIN_CHILD : undefined),
          list: () => [{ id: 'plugin-child', name: 'plugin-child', plugin: 'demo' }],
        },
      });
      await waitForChildren(harness.lifecycle, 1, 'completed');
      const children = await harness.lifecycle.childrenByParent(PARENT_RUN);
      expect(children).toHaveLength(1);
      expect(children[0]?.runId).toBe('spawn-1');
      expect(children[0]?.agentId).toBeUndefined();
      const rows = harness.handle.db
        .select({
          runId: runsTable.runId,
          parentRunId: runsTable.parentRunId,
          agentId: runsTable.agentId,
          agentName: runsTable.agentName,
        })
        .from(runsTable)
        .all()
        .filter((row) => row.runId === 'spawn-1');
      expect(rows).toEqual([
        {
          runId: 'spawn-1',
          parentRunId: PARENT_RUN,
          agentId: null,
          agentName: 'plugin-child',
        },
      ]);
      expect(foreignKeyErrors(harness.handle)).toHaveLength(0);
      await harness.events.close();
    } finally {
      dispose(harness);
    }
  });

  test('an active child run is listed by agent after its parent completed', async () => {
    const harness = setup();
    try {
      await harness.lifecycle.create({
        runId: PARENT_RUN,
        threadId: THREAD_ID,
        agentId: 'parent',
        agentName: 'parent',
      });
      await harness.lifecycle.transition(PARENT_RUN, 0, { from: 'queued', to: 'running' });
      await harness.lifecycle.transition(PARENT_RUN, 1, { from: 'running', to: 'completed' });
      await harness.lifecycle.create({
        runId: 'run-child',
        threadId: THREAD_ID,
        agentId: 'child',
        agentName: 'child',
        parentRunId: PARENT_RUN,
      });

      expect(await harness.lifecycle.activeByThread(THREAD_ID)).toBeNull();
      expect((await harness.lifecycle.listActiveByAgent('child')).map((run) => run.runId)).toEqual([
        'run-child',
      ]);
      expect(
        (await harness.lifecycle.listActiveByThreads([THREAD_ID])).map((run) => run.runId),
      ).toEqual(['run-child']);
      expect(await harness.lifecycle.listActiveByAgent('parent')).toEqual([]);
      await harness.events.close();
    } finally {
      dispose(harness);
    }
  });
});
