import { describe, expect, test } from 'bun:test';
import {
  MemoryActorStore,
  MemoryAgentRegistry,
} from '../../application/actors/actor-directory.fixture.ts';
import { EvalThreadLifecycleService } from '../../application/eval/eval-thread-lifecycle.service.ts';
import { EvalVariantAgentMaterializer } from '../../application/eval/eval-variant-agent.materializer.ts';
import { type AgentRecord, isEphemeralLabAgent } from '../../domain/agent/agent.ts';
import type {
  EvalRunnerHandle,
  EvalRunnerStartRequest,
} from '../../domain/eval/eval-runner.port.ts';
import { EvalLabAgentOverlay } from './eval-lab-agent-overlay.ts';
import { EvalRunnerRouter } from './eval-runner-router.adapter.ts';
import { HarnessAgentRunner } from './harness-agent-runner.ts';

const ORG_ID = 'org-1';
const SOURCE_AGENT_ID = 'source-agent-1';
const STAMP = '2026-12-19T00:00:00.000Z';

function sourceAgent(): AgentRecord {
  return {
    id: SOURCE_AGENT_ID,
    orgId: ORG_ID,
    name: 'Analyst',
    role: 'Operator',
    instructions: 'Keep the source instructions',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: 'profile-1',
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: ['skill-a'],
    mcpServers: ['mcp-a'],
    enabledPlugins: { 'plugin-a': true },
    defaultModeId: null,
    defaultWorkspaceRef: null,
    config: { model: 'model-a', tools: ['read_file'] },
    hooks: [],
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

function baseRequest(overrides: Partial<EvalRunnerStartRequest> = {}): EvalRunnerStartRequest {
  return {
    orgId: ORG_ID,
    benchId: 'bench-1',
    participantId: 'participant-1',
    runId: 'run-1',
    attempt: 1,
    prompt: 'do the task',
    principal: {
      kind: 'user',
      userId: 'user-1',
      capabilities: ['desk.write'],
      orgId: ORG_ID,
      isHostAdmin: false,
    },
    target: { kind: 'agent', agentId: SOURCE_AGENT_ID },
    label: 'Agent',
    benchTitle: 'Bench',
    ...overrides,
  };
}

function handleOf(): EvalRunnerHandle {
  return {
    events: (async function* () {})(),
    linkage: (async function* () {})(),
    cancel: async () => {},
  };
}

async function drain(handle: EvalRunnerHandle): Promise<void> {
  for await (const _event of handle.events) {
    // consume to completion so cleanup runs
  }
}

function setup(
  runnerStart: (request: EvalRunnerStartRequest) => Promise<EvalRunnerHandle> = async () =>
    handleOf(),
) {
  const agents = new MemoryAgentRegistry();
  const source = sourceAgent();
  agents.items.push(source);
  const overlay = new EvalLabAgentOverlay();
  const lifecycle = Object.assign(Object.create(EvalThreadLifecycleService.prototype), {
    archiveActorThreads: async () => undefined,
  }) as EvalThreadLifecycleService;
  const materializer = new EvalVariantAgentMaterializer(
    overlay,
    new MemoryActorStore(),
    agents,
    lifecycle,
  );
  const handled: EvalRunnerStartRequest[] = [];
  const agentRunner = Object.assign(Object.create(HarnessAgentRunner.prototype), {
    start: async (request: EvalRunnerStartRequest) => {
      handled.push(request);
      return await runnerStart(request);
    },
  }) as HarnessAgentRunner;
  const logger = {
    child: () => logger,
    warn: () => undefined,
  };
  const router = new EvalRunnerRouter(
    {} as never,
    agentRunner,
    {} as never,
    materializer,
    {} as never,
    {} as never,
    logger as never,
  );
  return { agents, source, overlay, router, handled };
}

describe('EvalRunnerRouter ephemeral memory isolation', () => {
  test('runs an ephemeral copy of the source agent and cleans it up after events', async () => {
    const { agents, source, overlay, router, handled } = setup();
    const handle = await router.start(baseRequest({ memory: 'ephemeral' }));
    expect(handled).toHaveLength(1);
    const started = handled[0] as EvalRunnerStartRequest;
    expect(started.target.kind).toBe('agent');
    const copyId = started.target.kind === 'agent' ? started.target.agentId : '';
    expect(copyId).not.toBe(SOURCE_AGENT_ID);

    const copy = await agents.findById(ORG_ID, copyId);
    expect(copy).toBeDefined();
    expect(copy?.name).not.toBe(source.name);
    expect(isEphemeralLabAgent(copy as AgentRecord)).toBe(true);
    expect(copy?.config).toMatchObject({
      model: 'model-a',
      tools: ['read_file'],
      __evalLab: {
        ephemeral: true,
        sourceAgentId: SOURCE_AGENT_ID,
        trialId: 'run-1',
      },
    });
    expect(copy?.instructions).toBe(source.instructions);
    expect(copy?.executionProfileId).toBe(source.executionProfileId);
    expect(copy?.skills).toEqual(source.skills);
    expect(copy?.mcpServers).toEqual(source.mcpServers);
    expect(copy?.enabledPlugins).toEqual(source.enabledPlugins);
    expect(overlay.findById(ORG_ID, copyId)).toBeDefined();

    await drain(handle);
    expect(await agents.findById(ORG_ID, copyId)).toBeUndefined();
    expect(overlay.findById(ORG_ID, copyId)).toBeUndefined();
    expect(await agents.findById(ORG_ID, SOURCE_AGENT_ID)).toBeDefined();
    expect((await agents.findById(ORG_ID, SOURCE_AGENT_ID))?.config).toEqual({
      model: 'model-a',
      tools: ['read_file'],
    });
  });

  test('cleans up the ephemeral copy when runner start rejects', async () => {
    const { agents, router, overlay } = setup(async () => {
      throw new Error('boom');
    });
    await expect(router.start(baseRequest({ memory: 'ephemeral' }))).rejects.toThrow('boom');
    expect(agents.items).toHaveLength(1);
    expect(agents.items[0]?.id).toBe(SOURCE_AGENT_ID);
    expect(overlay.list(ORG_ID)).toEqual([]);
  });

  test('shared memory keeps using the living source agent directly', async () => {
    const { agents, router, handled } = setup();
    const handle = await router.start(baseRequest({ memory: 'shared' }));
    expect(handled).toHaveLength(1);
    expect((handled[0] as EvalRunnerStartRequest).target).toEqual({
      kind: 'agent',
      agentId: SOURCE_AGENT_ID,
    });
    expect(agents.items).toHaveLength(1);
    await drain(handle);
    expect(agents.items).toHaveLength(1);
  });
});
