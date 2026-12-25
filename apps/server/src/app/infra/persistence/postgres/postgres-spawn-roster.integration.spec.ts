import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent } from 'harnesys';
import { buildReactGraph, resolveReactBudget } from '../../../application/agents/react-preset.ts';
import {
  installModelScript,
  type ModelScript,
  restoreFetch,
} from '../../runtime/permission-resume-cycle.fakes.ts';
import { type ChatRuntimeHarness, openChatRuntime } from './postgres-chat-runtime.fixture.ts';
import { cleanupChatOrg, seedChat } from './postgres-chat-seed.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const TERMINAL = new Set(['run.completed', 'run.failed', 'run.cancelled']);

type SpawnEvent = SessionEvent & {
  agentId?: string;
  code?: string;
  message?: string;
};

function spawnEvents(events: SessionEvent[]): SpawnEvent[] {
  return events.filter((event) => {
    const type = (event as SessionEvent).type;
    return type === 'agent.spawned' || type === 'agent.failed';
  }) as SpawnEvent[];
}

async function collectRun(harness: ChatRuntimeHarness, runId: string): Promise<SessionEvent[]> {
  const iterator = harness.runtime.stream(runId, 0)[Symbol.asyncIterator]();
  const events: SessionEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`run ${runId} did not finish`)), 20_000);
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
  return events;
}

async function waitIdle(harness: ChatRuntimeHarness, threadId: string): Promise<void> {
  const session = await harness.provider.openOrg(harness.orgId);
  let idleSince = 0;
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const active = await session.kysely
      .selectFrom('runs')
      .select('run_id')
      .where('org_id', '=', harness.orgId)
      .where('thread_id', '=', threadId)
      .where('status', 'in', ['queued', 'running', 'needs_input', 'waiting'])
      .executeTakeFirst();
    if (active !== undefined) {
      idleSince = 0;
    } else if (idleSince === 0) {
      idleSince = Date.now();
    } else if (Date.now() - idleSince >= 100) {
      return;
    }
    await Bun.sleep(10);
  }
  throw new Error('thread never became idle');
}

const spawnCall = (agentId: string) => ({
  name: 'agents_spawn',
  args: {
    calls: [{ agentId, input: 'do it', budget: { maxSteps: 5 } }],
  },
});

const createDelegate = (name: string) => ({
  name: 'agents_create',
  args: { action: 'subagent', name, role: 'worker', instructions: 'x', packs: { core: true } },
});

const createAgent = (name: string) => ({
  name: 'agents_create',
  args: { action: 'agent', name, role: 'assistant', instructions: 'x', packs: { core: true } },
});

const handoffCall = (agentId: string) => ({
  name: 'agents_handoff',
  args: { agentId },
});

describePostgres('spawn roster new-run snapshots on Postgres', () => {
  test('a delegate created earlier in the same run is spawnable, and later runs see it too', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-spawn-roster-'));
    const harness = await openChatRuntime({
      databaseUrl: DATABASE_URL,
      home,
      name: 'spawn roster org',
    });
    const parentId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const now = new Date().toISOString();

    const run = async (name: string, script: ModelScript): Promise<SessionEvent[]> => {
      await waitIdle(harness, threadId);
      installModelScript(script);
      const accepted = await harness.runtime.send({
        threadId,
        agentId: parentId,
        text: `run ${name}`,
      });
      return await collectRun(harness, accepted.runId);
    };

    try {
      await seedChat(harness.provider, {
        orgId: harness.orgId,
        agentId: parentId,
        threadId,
        providerId: 'provider-roster',
        modelId: 'model-roster',
        agentName: 'Genie',
        providerName: 'mock-roster',
      });
      const session = await harness.provider.openOrg(harness.orgId);
      await session.kysely
        .updateTable('llm_providers')
        .set({ driver: 'openai-compatible' })
        .where('org_id', '=', harness.orgId)
        .where('id', '=', 'provider-roster')
        .execute();
      await session.kysely
        .updateTable('agents')
        .set({
          config: JSON.stringify({
            graphJson: buildReactGraph(),
            budgetJson: resolveReactBudget(false, { maxSteps: 50, policy: 'error' }),
            packs: { core: true, agents: true },
            permissions: {
              'tool:read_file': 'allow',
              'tool:write_file': 'allow',
              'tool:shell': 'allow',
              'tool:fetch': 'allow',
              'tool:mcp': 'allow',
              'tool:agents_spawn': 'allow',
            },
          }),
        })
        .where('org_id', '=', harness.orgId)
        .where('id', '=', parentId)
        .execute();
      await harness.agents.insert({
        id: 'smoke-tester-id',
        orgId: harness.orgId,
        name: 'smoke-tester',
        role: 'worker',
        instructions: 'x',
        budgetUsdDaily: null,
        level: 'delegate',
        parentId,
        departmentId: null,
        ownerActorId: null,
        executionProfileId: null,
        status: 'active',
        sharedSourceIds: [],
        sourceLevels: {},
        secretNames: [],
        skills: [],
        mcpServers: [],
        enabledPlugins: {},
        defaultModeId: null,
        config: {
          graphJson: buildReactGraph(),
          budgetJson: resolveReactBudget(true, { maxSteps: 10, policy: 'error' }),
          packs: { core: true },
        },
        hooks: [],
        createdAt: now,
        updatedAt: now,
      });

      const smoke = await run('smoke', [spawnCall('smoke-tester')]);
      expect(spawnEvents(smoke).some((event) => event.type === 'agent.spawned')).toBe(true);

      const sameRun = await run('create-spawn', [createDelegate('mid-run'), spawnCall('mid-run')]);
      expect(
        spawnEvents(sameRun).some(
          (event) => event.type === 'agent.spawned' && event.agentId === 'mid-run',
        ),
      ).toBe(true);
      expect(spawnEvents(sameRun).filter((event) => event.type === 'agent.failed')).toEqual([]);

      const midRun = await run('spawn-mid-run', [spawnCall('mid-run')]);
      expect(
        spawnEvents(midRun).some(
          (event) => event.type === 'agent.spawned' && event.agentId === 'mid-run',
        ),
      ).toBe(true);

      const batch = await run('create-spawn-batch', [
        [createDelegate('batch-agent'), spawnCall('batch-agent')],
      ]);
      expect(
        spawnEvents(batch).some(
          (event) => event.type === 'agent.spawned' && event.agentId === 'batch-agent',
        ),
      ).toBe(true);
      expect(spawnEvents(batch).filter((event) => event.type === 'agent.failed')).toEqual([]);

      const handedOff = await run('create-handoff', [
        createAgent('handoff-target'),
        handoffCall('handoff-target'),
      ]);
      expect(handedOff.some((event) => event.type === 'agent.handoff')).toBe(true);
      expect(handedOff.filter((event) => event.type === 'run.failed')).toEqual([]);

      await run('create', [createDelegate('web-scout'), createDelegate('file-auditor')]);

      const web = await run('spawn-web', [spawnCall('web-scout')]);
      expect(
        spawnEvents(web).some(
          (event) => event.type === 'agent.spawned' && event.agentId === 'web-scout',
        ),
      ).toBe(true);
      expect(spawnEvents(web).filter((event) => event.type === 'agent.failed')).toEqual([]);

      const auditor = await run('spawn-auditor', [spawnCall('file-auditor')]);
      expect(
        spawnEvents(auditor).some(
          (event) => event.type === 'agent.spawned' && event.agentId === 'file-auditor',
        ),
      ).toBe(true);
      expect(spawnEvents(auditor).filter((event) => event.type === 'agent.failed')).toEqual([]);

      const rows = await harness.agents.list(harness.orgId);
      expect(rows.map((row) => row.name).sort()).toEqual(
        [
          'Genie',
          'batch-agent',
          'file-auditor',
          'handoff-target',
          'mid-run',
          'smoke-tester',
          'web-scout',
        ].sort(),
      );
    } finally {
      restoreFetch();
      await cleanupChatOrg(harness.provider, harness.orgId);
      await harness.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 60_000);
});
