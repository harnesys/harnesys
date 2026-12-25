import { describe, expect, test } from 'bun:test';
import {
  AGENT_ID,
  agentNode,
  PATH_KEY,
  specWithAgent,
} from './get-workflow-agent-step-execution.fixtures.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('GetWorkflowAgentStepExecutionUseCase (fallbacks and errors)', () => {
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
    await h.steps.insert({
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
    });
    await h.steps.insertAttempt({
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
    });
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
      specWithAgent(agentNode({ agentId: missingAgentId, permissions: { allow: ['tool:fetch'] } })),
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
      permissions: { 'tool:fetch': 'allow' },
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
        nodes: [startNode(), { id: 'prepare', type: 'transform', code: 'return {};' }, endNode()],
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
