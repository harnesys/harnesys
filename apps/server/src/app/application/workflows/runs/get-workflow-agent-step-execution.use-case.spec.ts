import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import {
  AGENT_ID,
  agentNode,
  PATH_KEY,
  specWithAgent,
  threadOf,
} from './get-workflow-agent-step-execution.fixtures.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { WORKFLOW_ID } from './workflow-spec.fixtures.ts';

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
      permissionsJson: { 'tool:read_file': 'allow', 'tool:shell': 'ask' },
      capabilitiesJson: { core: true, files: true, shell: true },
    };
    h.registerWorkflow(
      WORKFLOW_ID,
      specWithAgent(
        agentNode({
          model: 'OpenAI/gpt-5',
          effort: 'high',
          tools: ['read_file', 'shell', 'search'],
          permissions: { allow: ['tool:fetch'], deny: ['tool:shell'] },
        }),
      ),
    );
    const run = await h.start(WORKFLOW_ID, {});
    const stepId = crypto.randomUUID();
    await h.steps.insert({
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
    });
    const threadId = '11111111-1111-4111-8111-111111111112';
    const childRunId = '11111111-1111-4111-8111-111111111113';
    h.threadRecords.set(
      threadId,
      threadOf(threadId, h.orgId, { workflowStep: { disabledTools: ['shell'] } }),
    );
    await h.steps.insertAttempt({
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
    });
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
        usage: {
          model: 'deepseek-flash',
          promptTokens: 10,
          generatedTokens: 30,
          reasoningTokens: 2,
        },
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
      permissions: { 'tool:read_file': 'allow', 'tool:shell': 'deny', 'tool:fetch': 'allow' },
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
});
