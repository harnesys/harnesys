import { describe, expect, test } from 'bun:test';
import { WORKFLOW_ID, WORKFLOW_VERSION_ID } from './workflow-issue-s10.fixtures.ts';
import { createRuntimeHarness } from '../../application/workflows/runs/workflow-runtime.fixture.ts';
import { linearSpec } from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import {
  WorkflowBoardStartAdapter,
} from './workflow-board-start.adapter.ts';

describe('WorkflowBoardStartAdapter', () => {
  test('starts, reads, deduplicates and cancels real SR-RUN runs', async () => {
    const h = createRuntimeHarness();
    const version = h.registerWorkflow(
      WORKFLOW_ID,
      linearSpec([{ id: 'noop', type: 'note', text: 'hi', level: 'info' }]),
      { versionId: WORKFLOW_VERSION_ID, versionNumber: 1 },
    );
    const adapter = new WorkflowBoardStartAdapter(h.launcher, h.runs, h.controlRun);
    const issueSnapshot = { id: 'issue-1', title: 'Fix' };
    const started = await adapter.start({
      orgId: 'org-1',
      workflowId: WORKFLOW_ID,
      workflowVersionId: version.versionId,
      workflowVersion: 1,
      inputs: { issue: issueSnapshot, args: { mode: 'board' } },
      origin: 'board_rule',
      originRef: { issueId: 'issue-1', boardId: 'board-1', ruleId: 'rule-1', step: 'audit' },
      idempotencyKey: 'board-key-1',
      initiator: null,
    });
    expect(started.run).toMatchObject({
      definitionId: WORKFLOW_ID,
      versionId: version.versionId,
      origin: 'board_rule',
      originRef: { issueId: 'issue-1', boardId: 'board-1', ruleId: 'rule-1', step: 'audit' },
      status: 'queued',
      inputs: { issue: issueSnapshot, args: { mode: 'board' } },
    });
    expect(await adapter.getRun({ orgId: 'org-1', runId: started.run.id })).toMatchObject({
      id: started.run.id,
      status: 'queued',
    });
    expect(await adapter.getRun({ orgId: 'other-org', runId: started.run.id })).toBeNull();
    expect(
      await adapter.findByIdempotencyKey({
        orgId: 'org-1',
        idempotencyKey: 'board-key-1',
      }),
    ).toMatchObject({ id: started.run.id });
    expect(
      await adapter.findByIdempotencyKey({ orgId: 'org-1', idempotencyKey: 'missing' }),
    ).toBeNull();

    const deduped = await adapter.start({
      orgId: 'org-1',
      workflowId: WORKFLOW_ID,
      workflowVersionId: version.versionId,
      inputs: { issue: issueSnapshot, args: { mode: 'other' } },
      origin: 'issue',
      originRef: { issueId: 'issue-1', boardId: 'board-1' },
      idempotencyKey: 'board-key-1',
      initiator: null,
    });
    expect(deduped.run.id).toBe(started.run.id);

    await adapter.cancel({
      orgId: 'org-1',
      runId: started.run.id,
      reason: 'card moved from review to done',
    });
    expect((await h.run(started.run.id)).status).toBe('cancelled');
    expect((await h.run(started.run.id)).stopReason).toBe('user-cancel');
  });
});
