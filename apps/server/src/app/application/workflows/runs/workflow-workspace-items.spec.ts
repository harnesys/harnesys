import { describe, expect, test } from 'bun:test';
import type { WorkflowWorkspaceRef, WorkflowWorktreeResult } from '@harnesys/contracts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowScriptPlacement } from '../../../domain/workflow/run/workflow-script.port.ts';
import {
  type WorkflowAgentWorkspaceResolution,
  type WorkflowItemWorktreeOutcome,
  WorkflowWorkspaceResolverPort,
} from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { agentState } from './workflow-runtime.fakes.ts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

class RecordingWorkspaceResolver extends WorkflowWorkspaceResolverPort {
  agentResolution: WorkflowAgentWorkspaceResolution = { ok: true };
  worktreeResults = new Map<string, WorkflowWorktreeResult>();
  cleanupCalls: Array<{ worktreeId: string; success: boolean; policy: string }> = [];
  resolveCalls: Array<{ workspace?: WorkflowWorkspaceRef; issueId?: string }> = [];
  ensureCalls: Array<{ itemPathKey: string; itemKey: string }> = [];
  private worktrees = new Map<string, WorkflowWorktreeResult>();

  override async resolveAgentWorkspace(input: {
    orgId: string;
    run: WorkflowRunRecord;
    workspace?: WorkflowWorkspaceRef;
    issueId?: string;
    itemWorktree?: WorkflowWorktreeResult;
  }): Promise<WorkflowAgentWorkspaceResolution> {
    this.resolveCalls.push({
      ...(input.workspace === undefined ? {} : { workspace: input.workspace }),
      ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
    });
    return this.agentResolution;
  }

  override async resolvePlacement(): Promise<WorkflowScriptPlacement> {
    return { kind: 'local', cwd: '/tmp' };
  }

  override async ensureItemWorktree(input: {
    orgId: string;
    run: WorkflowRunRecord;
    itemPathKey: string;
    itemKey: string;
    itemIndex?: number;
    workspace: WorkflowWorkspaceRef;
    issueId?: string;
    item?: unknown;
    policy?: 'keep' | 'cleanup-on-success';
  }): Promise<WorkflowItemWorktreeOutcome> {
    this.ensureCalls.push({ itemPathKey: input.itemPathKey, itemKey: input.itemKey });
    const configured = this.worktreeResults.get(input.itemKey);
    if (configured !== undefined) {
      this.worktrees.set(input.itemPathKey, configured);
      return { ok: true, result: configured };
    }
    const result: WorkflowWorktreeResult = {
      sourceId: 'source-1',
      worktreeId: crypto.randomUUID(),
      branch: `workflow/${input.itemKey}`,
      path: `/tmp/worktrees/${input.itemKey}`,
      policy: input.policy ?? 'keep',
    };
    this.worktrees.set(input.itemPathKey, result);
    return { ok: true, result };
  }

  override async findItemWorktree(input: {
    orgId: string;
    runId: string;
    itemPathKey: string;
  }): Promise<WorkflowWorktreeResult | undefined> {
    return this.worktrees.get(input.itemPathKey);
  }

  override async cleanupItemWorktree(input: {
    orgId: string;
    result: WorkflowWorktreeResult;
    policy: 'keep' | 'cleanup-on-success';
    success: boolean;
  }): Promise<WorkflowWorktreeResult> {
    this.cleanupCalls.push({
      worktreeId: input.result.worktreeId,
      success: input.success,
      policy: input.policy,
    });
    return { ...input.result, policy: input.policy };
  }
}

describe('workflow runtime workspace integration', () => {
  test('agent steps pass resolved workspaces and report typed workspace_unavailable', async () => {
    const workspaces = new RecordingWorkspaceResolver();
    const resolvedRef = {
      kind: 'worktree' as const,
      sourceId: 'source-1',
      worktreeId: 'worktree-1',
    };
    workspaces.agentResolution = { ok: true, workspaceRef: resolvedRef };
    const h = createRuntimeHarness({ workspaces });
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    h.agentSteps.onStart = (request) => ({
      ...agentState('completed', {
        threadId: `thread-${request.workflowRunId}`,
        runId: `run-${request.workflowRunId}`,
        output: { ok: true },
      }),
    });
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'work',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'Work',
          workspace: { kind: 'issue' },
        },
        endNode(),
      ],
      edges: [edge('start', 'work'), edge('work', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect(h.agentSteps.requests[0]?.workspaceRef).toEqual(resolvedRef);
    expect(workspaces.resolveCalls[0]?.workspace).toEqual({ kind: 'issue' });

    const failing = new RecordingWorkspaceResolver();
    failing.agentResolution = {
      ok: false,
      message: 'issue workspace not found',
      details: { code: 'workspace_unavailable', issueId: 'issue-1' },
    };
    const h2 = createRuntimeHarness({ workspaces: failing });
    h2.agents.add(h2.orgId, AGENT_ID, 'Worker');
    h2.registerWorkflow(WORKFLOW_ID, spec);
    const failedRun = await h2.start(WORKFLOW_ID, {});
    await h2.driveUntil(async () => (await h2.run(failedRun.id)).status === 'failed');
    const failed = await h2.run(failedRun.id);
    expect(failed.status).toBe('failed');
    expect(failed.error?.code).toBe('workspace_unavailable');
    expect((await h2.step(failedRun.id, 'root/agent:work')).error).toMatchObject({
      code: 'workspace_unavailable',
      details: { code: 'workspace_unavailable', issueId: 'issue-1' },
    });
  });

  test('script steps receive issue workspace context and item worktrees through foreach', async () => {
    const workspaces = new RecordingWorkspaceResolver();
    const h = createRuntimeHarness({ workspaces });
    const issueId = crypto.randomUUID();
    const scriptSpec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'check',
          type: 'script',
          command: 'echo',
          shell: 'bash',
          timeoutS: 30,
          workspace: { kind: 'issue' },
        },
        endNode(),
      ],
      edges: [edge('start', 'check'), edge('check', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, scriptSpec);
    const started = await h.startIssueRun.execute({
      orgId: h.orgId,
      context: { issueId },
      body: { workflowId: WORKFLOW_ID, inputs: {}, comment: 'always', confirm: true },
    });
    await h.driveUntil(async () => (await h.run(started.run.id)).status === 'completed');
    expect(h.scripts.executes[0]).toMatchObject({
      workspace: { kind: 'issue' },
      issueId,
    });

    const itemResolver = new RecordingWorkspaceResolver();
    const h2 = createRuntimeHarness({ workspaces: itemResolver });
    const body = makeSpec({
      nodes: [
        startNode(),
        { id: 'run', type: 'script', command: 'echo', shell: 'bash', timeoutS: 30 },
        endNode('end', { value: '{{ item.value }}' }),
      ],
      edges: [edge('start', 'run'), edge('run', 'end')],
    });
    const foreachSpec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'each',
          type: 'foreach',
          items: 'inputs.items',
          itemKey: 'item.key',
          concurrency: 2,
          body: body.graph,
          maxItems: 10,
          errorMode: 'fail-fast',
          streaming: false,
          workspace: { kind: 'worktree-per-item' },
          worktreePolicy: 'cleanup-on-success',
        },
        endNode('done', { items: '{{ steps.each.output }}' }),
      ],
      edges: [edge('start', 'each'), edge('each', 'done', 'done')],
    });
    h2.registerWorkflow(WORKFLOW_ID, foreachSpec);
    const run = await h2.start(WORKFLOW_ID, {
      items: [
        { key: 'a', value: 'first' },
        { key: 'b', value: 'second' },
      ],
    });
    await h2.driveUntil(async () => (await h2.run(run.id)).status === 'completed');
    const settled = await h2.run(run.id);
    expect(settled.status).toBe('completed');
    expect(itemResolver.ensureCalls).toHaveLength(2);
    for (const execute of h2.scripts.executes) {
      expect(execute.workspace).toMatchObject({ kind: 'worktree', sourceId: 'source-1' });
    }
    expect(itemResolver.cleanupCalls).toHaveLength(2);
    expect(
      itemResolver.cleanupCalls.every(
        (call) => call.success && call.policy === 'cleanup-on-success',
      ),
    ).toBe(true);
    const outputs = settled.outputs as {
      items: Array<{ value: string; worktree: WorkflowWorktreeResult }>;
    };
    expect(outputs.items.map((item) => item.value).sort()).toEqual(['first', 'second']);
    for (const item of outputs.items) {
      expect(item.worktree).toMatchObject({
        sourceId: 'source-1',
        policy: 'cleanup-on-success',
      });
    }
  });
});
