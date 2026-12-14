import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from 'harnesys';
import { immediateCheckpointSinkOf } from '../../runtime/immediate-checkpoint.sink.ts';
import { RuntimeStateStore } from '../../runtime/runtime-state.adapter.ts';
import { directTransactions } from '../transaction/org-transaction.fixture.ts';
import { type ChatRuntimeHarness, openChatRuntime } from './postgres-chat-runtime.fixture.ts';
import { cleanupChatOrg, seedChat } from './postgres-chat-seed.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

const TERMINAL = new Set(['run.completed', 'run.failed', 'run.cancelled']);

interface CollectedRun {
  runId: string;
  events: SessionEvent[];
}

async function collectRun(harness: ChatRuntimeHarness, runId: string): Promise<CollectedRun> {
  const iterator = harness.runtime.stream(runId, 0)[Symbol.asyncIterator]();
  const events: SessionEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`run ${runId} did not finish`)), 15_000);
  });
  try {
    while (true) {
      const next = await Promise.race([iterator.next(), timeout]);
      if (next.done) {
        break;
      }
      events.push(next.value);
      if (TERMINAL.has(next.value.type)) {
        break;
      }
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    await iterator.return?.(undefined);
  }
  return { runId, events };
}

async function sendAndCollect(
  harness: ChatRuntimeHarness,
  threadId: string,
  agentId: string,
  text: string,
): Promise<CollectedRun> {
  const accepted = await harness.sendMessage.execute({
    orgId: harness.orgId,
    threadId,
    text,
    targetAgentIds: [agentId],
    attribution: { via: 'direct', startedByUserId: 'user-1' },
    triggerId: threadId,
  });
  if (accepted.status !== 'queued' || accepted.runId === undefined) {
    throw new Error(`run was not queued: ${JSON.stringify(accepted)}`);
  }
  return collectRun(harness, accepted.runId);
}

describePostgres('Postgres chat runtime end to end', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-p42d-chat-'));
  const harnesses: ChatRuntimeHarness[] = [];

  afterAll(async () => {
    for (const harness of harnesses) {
      await harness.close();
      await cleanupChatOrg(harness.provider, harness.orgId);
    }
    rmSync(home, { recursive: true, force: true });
  });

  test('creates the default workspace and runs a chat to completion without SQLite', async () => {
    const harness = await openChatRuntime({
      databaseUrl: DATABASE_URL,
      home,
      name: 'P42d chat org',
    });
    harnesses.push(harness);

    const session = await harness.provider.openOrg(harness.orgId);
    const db = session.kysely;
    const workspaceSources = await db
      .selectFrom('sources')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .where('is_default', '=', 1)
      .execute();
    expect(workspaceSources).toHaveLength(1);
    expect(workspaceSources[0]?.name).toBe('Workspace');
    const materializations = await db
      .selectFrom('source_materializations')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .where('source_id', '=', workspaceSources[0]?.id ?? '')
      .execute();
    expect(materializations).toHaveLength(1);
    const projections = await db
      .selectFrom('source_materialization_projections')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .execute();
    expect(projections).toHaveLength(1);
    const profiles = await db
      .selectFrom('execution_profiles')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .execute();
    expect(profiles).toHaveLength(1);

    await Promise.all([
      harness.ensureWorkspace.execute(harness.orgId),
      harness.ensureWorkspace.execute(harness.orgId),
    ]);
    expect(
      await db
        .selectFrom('sources')
        .selectAll()
        .where('org_id', '=', harness.orgId)
        .where('is_default', '=', 1)
        .execute(),
    ).toHaveLength(1);
    expect(
      await db
        .selectFrom('source_materialization_projections')
        .selectAll()
        .where('org_id', '=', harness.orgId)
        .execute(),
    ).toHaveLength(1);

    const agentId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await seedChat(harness.provider, {
      orgId: harness.orgId,
      agentId,
      threadId,
      providerId: 'provider-test',
      modelId: 'model-test',
    });

    const collected = await sendAndCollect(harness, threadId, agentId, 'hello runtime');
    const types = collected.events.map((event) => event.type);
    expect(types).toContain('run.started');
    expect(types).toContain('run.completed');
    expect(types).not.toContain('run.failed');

    const run = await harness.runtime.lifecycle.get(collected.runId);
    expect(run?.status).toBe('completed');

    const history = await harness.runtime.events.listByThread(threadId);
    expect(history.map((event) => event.threadSeq)).toEqual(history.map((_, index) => index + 1));
    expect(history[0]?.type).toBe('user');
    expect(history.some((event) => event.type === 'run.completed')).toBe(true);

    const usage = await db
      .selectFrom('usage')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .execute();
    expect(usage).toHaveLength(1);
    expect(usage[0]?.run_id).toBe(collected.runId);
    expect(usage[0]?.model).toBe('test-model');

    const audit = await db
      .selectFrom('org_audit')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .where('action', '=', 'run_requested')
      .execute();
    expect(audit).toHaveLength(1);
    expect(audit[0]?.resource).toBe(collected.runId);

    const snapshots = await db
      .selectFrom('run_snapshots')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .where('run_id', '=', collected.runId)
      .execute();
    expect(snapshots).toEqual([]);
    expect(existsSync(harness.layout.orgDbPath(harness.orgId))).toBe(false);
    expect(existsSync(harness.layout.identityDbPath())).toBe(false);
    expect(existsSync(harness.layout.machineDbPath())).toBe(false);
  }, 30_000);

  test('stores a resumable run snapshot and clears terminal snapshots', async () => {
    const provider = harnesses[0]?.provider;
    if (provider === undefined) {
      throw new Error('harness missing');
    }
    const harness = harnesses[0];
    if (harness === undefined) {
      throw new Error('harness missing');
    }
    const session = await provider.openOrg(harness.orgId);
    const agent = await session.kysely
      .selectFrom('agents')
      .select(['id'])
      .where('org_id', '=', harness.orgId)
      .executeTakeFirstOrThrow();
    const thread = await session.kysely
      .selectFrom('threads')
      .select(['id'])
      .where('org_id', '=', harness.orgId)
      .executeTakeFirstOrThrow();
    const runId = crypto.randomUUID();
    const threadId = thread.id;
    await harness.runtime.lifecycle.create(
      { runId, threadId, agentId: agent.id, agentName: 'Snapshot' },
      [],
    );
    const state = new RuntimeStateStore(
      harness.orgId,
      threadId,
      runId,
      {
        kysely: (await provider.openOrg(harness.orgId)).kysely,
        kyselyReader: (await provider.openOrg(harness.orgId)).kyselyReader,
      },
      immediateCheckpointSinkOf(harness.orgId, directTransactions()),
    );
    await state.commit(
      {
        sessionId: threadId,
        runId,
        definitionHash: 'h',
        planHash: 'p',
        sequence: 1,
        status: 'running',
        runtimeVersion: '0.3.0',
        initialInput: null,
        state: { messages: [] },
        cursor: { nodes: {} },
      },
      [],
      { kind: 'recorded', sequence: 1 },
    );
    const stored = await session.kysely
      .selectFrom('run_snapshots')
      .selectAll()
      .where('org_id', '=', harness.orgId)
      .where('run_id', '=', runId)
      .execute();
    expect(stored).toHaveLength(1);
  }, 30_000);

  test('keeps two orgs isolated for identical ids', async () => {
    const harnessA = harnesses[0];
    if (harnessA === undefined) {
      throw new Error('harness A missing');
    }
    const harnessB = await openChatRuntime({
      databaseUrl: DATABASE_URL,
      home,
      name: 'P42d second org',
    });
    harnesses.push(harnessB);

    const shared = {
      agentId: 'shared-agent',
      threadId: 'shared-thread',
      providerId: 'shared-provider',
      modelId: 'shared-model',
    };
    await seedChat(harnessB.provider, { orgId: harnessB.orgId, ...shared });
    const collected = await sendAndCollect(harnessB, shared.threadId, shared.agentId, 'org b only');
    expect(collected.events.some((event) => event.type === 'run.completed')).toBe(true);

    const sessionA = await harnessA.provider.openOrg(harnessA.orgId);
    const sessionB = await harnessB.provider.openOrg(harnessB.orgId);
    const runsB = await sessionB.kysely
      .selectFrom('runs')
      .selectAll()
      .where('org_id', '=', harnessB.orgId)
      .execute();
    expect(runsB.map((row) => row.run_id)).toEqual([collected.runId]);
    const runsA = await sessionA.kysely
      .selectFrom('runs')
      .selectAll()
      .where('org_id', '=', harnessA.orgId)
      .execute();
    expect(runsA.some((row) => row.run_id === collected.runId)).toBe(false);
    const auditB = await sessionB.kysely
      .selectFrom('org_audit')
      .selectAll()
      .where('org_id', '=', harnessB.orgId)
      .execute();
    expect(auditB).toHaveLength(1);
  }, 30_000);

  test('a newly created agent is visible on the next target refresh', async () => {
    const harness = harnesses[0];
    if (harness === undefined) {
      throw new Error('harness missing');
    }
    const agentId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await seedChat(harness.provider, {
      orgId: harness.orgId,
      agentId,
      threadId,
      providerId: 'unused-provider',
      modelId: 'model-test',
      agentName: 'Late Agent',
      catalog: false,
    });

    const collected = await sendAndCollect(harness, threadId, agentId, 'late agent hello');
    expect(collected.events.some((event) => event.type === 'run.completed')).toBe(true);
  }, 30_000);
});
