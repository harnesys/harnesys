import { describe, expect, test } from 'bun:test';
import type { WorkflowRunSettledEvent } from '../../domain/workflow/run/workflow-run-settlement-hook.port.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import { linearSpec } from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import { WORKFLOW_ID, WORKFLOW_VERSION_ID } from './workflow-issue-s10.fixtures.ts';
import { WorkflowIssueActorsAdapter } from './workflow-issue-actors.adapter.ts';
import { WorkflowRunSettlementHookAdapter } from './workflow-run-settlement-hook.adapter.ts';

describe('IS bridge adapters for SR-RUN', () => {
  test('WorkflowIssueActorsAdapter resolves assignee and author actor ids', async () => {
    const issues = new Map([
      [
        'issue-1',
        {
          id: 'issue-1',
          assigneeActorId: 'actor-assignee',
          createdByActorId: 'actor-author',
        },
      ],
    ]);
    const adapter = new WorkflowIssueActorsAdapter({
      findById: async (_orgId: string, id: string) => issues.get(id),
    } as never);
    expect(await adapter.lookup('org-1', 'issue-1')).toEqual({
      assigneeActorId: 'actor-assignee',
      authorActorId: 'actor-author',
    });
    expect(await adapter.lookup('org-1', 'missing')).toBeNull();
  });

  test('WorkflowRunSettlementHookAdapter fetches the terminal run and delegates to the board service', async () => {
    const h = createRuntimeHarness();
    const version = h.registerWorkflow(
      WORKFLOW_ID,
      linearSpec([{ id: 'noop', type: 'note', text: 'hi', level: 'info' }]),
      { versionId: WORKFLOW_VERSION_ID, versionNumber: 1 },
    );
    const started = await h.launcher.launch({
      orgId: 'org-1',
      workflowId: WORKFLOW_ID,
      versionId: version.versionId,
      inputs: {},
      origin: 'issue',
      originRef: { issueId: 'issue-1', boardId: 'board-1' },
      initiator: null,
    });
    await h.driveUntil(async () => (await h.run(started.id)).status === 'completed');
    const event: WorkflowRunSettledEvent = {
      orgId: 'org-1',
      runId: started.id,
      workflowId: WORKFLOW_ID,
      versionId: version.versionId,
      status: 'completed',
      outcome: 'completed',
      verdict: null,
      stopReason: null,
      errorCode: null,
      origin: 'issue',
      originRef: { issueId: 'issue-1', boardId: 'board-1' },
      parentRunId: null,
      parentStepPath: null,
      settledAt: new Date(h.clock.nowMs()).toISOString(),
    };
    const handled: unknown[] = [];
    const hook = new WorkflowRunSettlementHookAdapter(h.runs, {
      handleRunSettled: async (payload: unknown) => {
        handled.push(payload);
        return undefined;
      },
    } as never);
    await hook.onRunSettled(event);
    expect(handled).toHaveLength(1);
    expect(handled[0]).toMatchObject({
      orgId: 'org-1',
      runId: started.id,
      run: {
        id: started.id,
        status: 'completed',
        origin: 'issue',
      },
    });

    // Missing runs are ignored, never throw from the hook.
    await expect(
      hook.onRunSettled({ ...event, runId: 'missing-run' }),
    ).resolves.toBeUndefined();
    expect(handled).toHaveLength(1);
  });
});
