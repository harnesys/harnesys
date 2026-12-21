import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  WORKFLOW_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
} from './workflow-spec.fixtures.ts';

const PATH_KEY = 'root/agent:research';

function specWithAgent(node: WorkflowNode): WorkflowSpec {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [startNode(), node, endNode()],
    edges: [edge('start', node.id), edge(node.id, 'end')],
  });
}

function agentNode(overrides: Partial<Extract<WorkflowNode, { type: 'agent' }>> = {}) {
  return {
    id: 'research',
    type: 'agent' as const,
    agentId: AGENT_ID,
    prompt: 'Research the topic',
    ...overrides,
  };
}

function threadOf(
  id: string,
  orgId: string,
  metadata: Record<string, unknown> = {},
): ThreadRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId,
    title: 'hidden',
    kind: 'workflow',
    visibility: 'members',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 2, historyMode: 'none', responderMode: 'mention' },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: { hidden: true, ...metadata },
    runProfileId: null,
    workspaceRef: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  } as unknown as ThreadRecord;
}

describe('GetWorkflowAgentStepExecutionUseCase', () => {
  test('returns agent config, effective overrides, llm calls and aggregated tool calls', async () => {
    const h = createRuntimeHarness();
    const agent = h.agents.add(h.orgId, AGENT_ID, 'Scout');
    agent.role = 'researcher';
    agent.config = {
      color: 'amber',
      graphJson: {
        primary: 'think',
        nodes: {
          think: {
            type: 'llm:generate',
            model: { provider: 'DeepSeek', model: 'deepseek-flash', effort: 'medium' },
          },
        },
        edges: [],
      },
      toolsJson: ['read_file', 'shell', 'search', 'write_file'],
      permissionsJson: { 'fs.read': 'allow', 'shell.exec': 'ask' },
      capabilitiesJson: { core: true, files: true, shell: true },
    };
    h.registerWorkflow(
      WORKFLOW_ID,
      specWithAgent(
        agentNode({
          model: 'OpenAI/gpt-5',
          effort: 'high',
          tools: ['read_file', 'shell', 'search'],
          permissions: { allow: ['network'], deny: ['shell.exec'] },
        }),
      ),
    );
    const run = await h.start(WORKFLOW_ID, {});
    const stepId = crypto.randomUUID();
    await h.steps.insert(
      {
        id: stepId,
        runId: run.id,
        pathKey: PATH_KEY,
        nodeId: 'research',
        nodeType: 'agent',
        status: 'ok',
        currentAttempt: 1,
        inputHash: 'hash',
        artifactRefs: [],
        error: null,
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: '2026-01-01T00:00:02.000Z',
      },
    );
    const threadId = '11111111-1111-4111-8111-111111111112';
    const childRunId = '11111111-1111-4111-8111-111111111113';
    h.threadRecords.set(
      threadId,
      threadOf(threadId, h.orgId, { workflowStep: { disabledTools: ['shell'] } }),
    );
    await h.steps.insertAttempt(
      {
        id: crypto.randomUUID(),
        stepId,
        attempt: 1,
        status: 'ok',
        childRunId,
        childThreadId: threadId,
        costUsd: 0.5,
        tokens: 160,
        cacheReadTokens: 10,
        cacheWriteTokens: 5,
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: '2026-01-01T00:00:02.000Z',
        durationMs: 2000,
      },
    );
    const events: SessionEvent[] = [
      { type: 'user', text: 'Research the topic', at: 1000 },
      {
        type: 'model.usage',
        usage: {
          model: 'deepseek-flash',
          promptTokens: 100,
          generatedTokens: 20,
          cacheReadTokens: 10,
          cacheWriteTokens: 5,
          reasoningTokens: 3,
          durationMs: 250,
          startedAt: '2026-01-01T00:00:00.000Z',
        },
        costUsd: 0.01,
        finishReason: 'tool-calls',
        text: 'thinking',
        at: 1100,
      },
      {
        type: 'model.usage',
        usage: { model: 'memory-model', promptTokens: 50, generatedTokens: 5 },
        purpose: 'memory.consolidate',
        at: 1150,
      },
      { type: 'tool', phase: 'streaming', toolCallId: 'tc1', name: '', at: 1200 },
      {
        type: 'tool',
        phase: 'requested',
        toolCallId: 'tc1',
        name: 'read_file',
        input: { path: 'a' },
        at: 1300,
      },
      {
        type: 'tool',
        phase: 'completed',
        toolCallId: 'tc1',
        name: 'read_file',
        output: { ok: true },
        sideEffect: 'read',
        at: 1500,
      },
      { type: 'tool', phase: 'streaming', toolCallId: 'tc2', name: 'shell', at: 1600 },
      {
        type: 'tool',
        phase: 'failed',
        toolCallId: 'tc2',
        name: 'shell',
        input: { cmd: 'x' },
        message: 'boom',
        sideEffect: 'write',
        at: 1700,
      },
      { type: 'tool', phase: 'skipped', toolCallId: 'tc3', name: 'write_file', at: 1800 },
      { type: 'tool', phase: 'completed', toolCallId: '', name: '', at: 1900 },
      {
        type: 'model.usage',
        usage: { model: 'deepseek-flash', promptTokens: 10, generatedTokens: 30, reasoningTokens: 2 },
        costUsd: 0.02,
        finishReason: 'stop',
        text: 'final answer',
        at: 2000,
      },
      { type: 'run.completed', text: 'final answer', at: 2100 },
    ];
    h.agentEvents.set(childRunId, events);

    const result = await h.getAgentStepExecution.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: PATH_KEY,
      attempt: 1,
    });

    expect(result.runId).toBe(run.id);
    expect(result.pathKey).toBe(PATH_KEY);
    expect(result.attempt).toBe(1);
    expect(result.agent).toEqual({
      id: AGENT_ID,
      found: true,
      name: 'Scout',
      role: 'researcher',
      color: 'amber',
      model: { provider: 'DeepSeek', model: 'deepseek-flash', effort: 'medium' },
      effectiveModel: { provider: 'OpenAI', model: 'gpt-5', effort: 'high' },
      declaredTools: ['read_file', 'shell', 'search', 'write_file'],
      nodeTools: ['read_file', 'shell', 'search'],
      effectiveTools: ['read_file', 'search'],
      packs: ['core', 'files', 'shell'],
      permissions: { 'fs.read': 'allow', 'shell.exec': 'deny', network: 'allow' },
    });
    expect(result.transcript).toEqual({
      threadId,
      childRunId,
      status: 'ok',
      userPrompt: 'Research the topic',
      finalText: 'final answer',
    });
    expect(result.llmCalls).toEqual([
      {
        index: 0,
        model: 'deepseek-flash',
        promptTokens: 100,
        outputTokens: 20,
        cacheReadTokens: 10,
        cacheWriteTokens: 5,
        reasoningTokens: 3,
        durationMs: 250,
        costUsd: 0.01,
        finishReason: 'tool-calls',
        text: 'thinking',
        startedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        index: 1,
        model: 'deepseek-flash',
        promptTokens: 10,
        outputTokens: 30,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 2,
        durationMs: null,
        costUsd: 0.02,
        finishReason: 'stop',
        text: 'final answer',
        startedAt: null,
      },
    ]);
    expect(result.toolCalls).toEqual([
      {
        toolCallId: 'tc1',
        name: 'read_file',
        status: 'completed',
        input: { path: 'a' },
        output: { ok: true },
        error: null,
        sideEffect: 'read',
        durationMs: 300,
        at: new Date(1200).toISOString(),
      },
      {
        toolCallId: 'tc2',
        name: 'shell',
        status: 'failed',
        input: { cmd: 'x' },
        error: 'boom',
        sideEffect: 'write',
        durationMs: 100,
        at: new Date(1600).toISOString(),
      },
      {
        toolCallId: 'tc3',
        name: 'write_file',
        status: 'skipped',
        error: null,
        sideEffect: null,
        durationMs: null,
        at: new Date(1800).toISOString(),
      },
    ]);
    expect(result.usage).toEqual({
      modelCalls: 2,
      inputTokens: 110,
      outputTokens: 50,
      cacheReadTokens: 10,
      cacheWriteTokens: 5,
      costUsd: 0.5,
    });
  });

  test('returns agent info without a step/attempt and falls back to attempt tokens when events are absent', async () => {
    const h = createRuntimeHarness();
    const agent = h.agents.add(h.orgId, AGENT_ID, 'Scout');
    agent.config = {
      graphJson: {
        nodes: {
          think: { type: 'llm:generate', model: { provider: 'DeepSeek', model: 'deepseek-flash' } },
        },
        edges: [],
      },
      toolsJson: ['read_file'],
      capabilitiesJson: { core: true },
    };
    h.registerWorkflow(WORKFLOW_ID, specWithAgent(agentNode({ tools: ['read_file'] })));
    const run = await h.start(WORKFLOW_ID, {});

    const beforeStep = await h.getAgentStepExecution.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: PATH_KEY,
      attempt: 1,
    });
    expect(beforeStep.agent).toMatchObject({
      found: true,
      model: { provider: 'DeepSeek', model: 'deepseek-flash', effort: null },
      effectiveModel: { provider: 'DeepSeek', model: 'deepseek-flash', effort: null },
      declaredTools: ['read_file'],
      effectiveTools: ['read_file'],
      packs: ['core'],
    });
    expect(beforeStep.transcript).toEqual({
      threadId: null,
      childRunId: null,
      status: null,
      userPrompt: null,
      finalText: null,
    });
    expect(beforeStep.llmCalls).toEqual([]);
    expect(beforeStep.toolCalls).toEqual([]);
    expect(beforeStep.usage).toEqual({
      modelCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
    });

    const stepId = crypto.randomUUID();
    await h.steps.insert(
      {
        id: stepId,
        runId: run.id,
        pathKey: PATH_KEY,
        nodeId: 'research',
        nodeType: 'agent',
        status: 'running',
        currentAttempt: 1,
        inputHash: 'hash',
        artifactRefs: [],
        error: null,
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: null,
      },
    );
    await h.steps.insertAttempt(
      {
        id: crypto.randomUUID(),
        stepId,
        attempt: 1,
        status: 'running',
        childRunId: '11111111-1111-4111-8111-111111111199',
        childThreadId: null,
        costUsd: 0.7,
        tokens: 42,
        cacheReadTokens: 3,
        cacheWriteTokens: 4,
        startedAt: '2026-01-01T00:00:00.000Z',
        settledAt: null,
      },
    );
    const withAttempt = await h.getAgentStepExecution.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: PATH_KEY,
      attempt: 1,
    });
    expect(withAttempt.usage).toEqual({
      modelCalls: 0,
      inputTokens: 42,
      outputTokens: 0,
      cacheReadTokens: 3,
      cacheWriteTokens: 4,
      costUsd: 0.7,
    });
    expect(withAttempt.transcript).toMatchObject({
      status: 'running',
      childRunId: '11111111-1111-4111-8111-111111111199',
      threadId: null,
    });
  });

  test('missing agent yields found=false without failing; missing/invalid step and run errors are domain errors', async () => {
    const h = createRuntimeHarness();
    const missingAgentId = '99999999-9999-4999-8999-999999999999';
    h.registerWorkflow(
      WORKFLOW_ID,
      specWithAgent(agentNode({ agentId: missingAgentId, permissions: { allow: ['network'] } })),
    );
    const run = await h.start(WORKFLOW_ID, {});
    const missingAgent = await h.getAgentStepExecution.execute({
      orgId: h.orgId,
      runId: run.id,
      pathKey: PATH_KEY,
      attempt: 1,
    });
    expect(missingAgent.agent).toEqual({
      id: missingAgentId,
      found: false,
      name: null,
      role: null,
      color: null,
      model: null,
      effectiveModel: null,
      declaredTools: [],
      nodeTools: null,
      effectiveTools: [],
      packs: [],
      permissions: { network: 'allow' },
    });

    await expect(
      h.getAgentStepExecution.execute({
        orgId: h.orgId,
        runId: crypto.randomUUID(),
        pathKey: PATH_KEY,
        attempt: 1,
      }),
    ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
    await expect(
      h.getAgentStepExecution.execute({
        orgId: h.orgId,
        runId: run.id,
        pathKey: 'root/agent:missing',
        attempt: 1,
      }),
    ).rejects.toMatchObject({ errorCode: 'ENTITY_NOT_FOUND' });
    await expect(
      h.getAgentStepExecution.execute({
        orgId: h.orgId,
        runId: run.id,
        pathKey: PATH_KEY,
        attempt: 0,
      }),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });

    const scriptId = crypto.randomUUID();
    h.registerWorkflow(
      scriptId,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          { id: 'prepare', type: 'transform', code: 'return {};' },
          endNode(),
        ],
        edges: [edge('start', 'prepare'), edge('prepare', 'end')],
      }),
    );
    const scriptRun = await h.start(scriptId, {});
    await h.steps.insert({
      id: crypto.randomUUID(),
      runId: scriptRun.id,
      pathKey: 'root/transform:prepare',
      nodeId: 'prepare',
      nodeType: 'transform',
      status: 'ok',
      currentAttempt: 1,
      inputHash: 'hash',
      artifactRefs: [],
      error: null,
      startedAt: '2026-01-01T00:00:00.000Z',
      settledAt: '2026-01-01T00:00:01.000Z',
    });
    await expect(
      h.getAgentStepExecution.execute({
        orgId: h.orgId,
        runId: scriptRun.id,
        pathKey: 'root/transform:prepare',
        attempt: 1,
      }),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  });
});
