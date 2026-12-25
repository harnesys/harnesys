import { describe, expect, test } from 'bun:test';
import type { StartWorkflowRunBody } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { WorkflowPackError } from './errors.ts';
import {
  ctx,
  FakePort,
  lastCall,
  RUN_ID,
  SCOPE,
  toolOf,
  WORKFLOW_ID,
} from './tools-test-fixtures.ts';

describe('run tools', () => {
  test('workflow_run injects thread origin and forwards inputs/budget', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_run');
    const out = (await tool.execute(
      {
        workflowId: WORKFLOW_ID,
        inputs: { target: 'src' },
        idempotencyKey: 'run-1',
        budget: { maxAgentCalls: 5, onExhaustion: 'error' },
        confirm: true,
      },
      ctx,
    )) as { run: { id: string } };
    expect(out.run.id).toBe(RUN_ID);
    const [scope, body] = lastCall(port, 'startRun') as [CapabilityScope, StartWorkflowRunBody];
    expect(scope).toBe(SCOPE);
    expect(body).toMatchObject({
      workflowId: WORKFLOW_ID,
      inputs: { target: 'src' },
      idempotencyKey: 'run-1',
      confirm: true,
      origin: 'thread',
      originRef: { threadId: 'thread-1' },
    });

    const bad = (await tool.execute({ workflowId: WORKFLOW_ID, origin: 'ui' }, ctx)) as {
      code: string;
    };
    expect(bad.code).toBe('workflow_input_invalid');
  });
});

describe('workflow error guard', () => {
  test('surfaces code and action from WorkflowPackError and keeps plain errors as strings', async () => {
    const port = new FakePort();
    port.startRun = async () => {
      throw new WorkflowPackError({
        code: 'version_not_published',
        message: 'slug "audit" has no published version',
        action: 'Call workflow_def action "publish" first.',
      });
    };
    const tool = toolOf(port, 'workflow_run');
    const out = (await tool.execute({ workflowId: WORKFLOW_ID }, ctx)) as {
      error: string;
      code: string;
      action: string;
    };
    expect(out.code).toBe('version_not_published');
    expect(out.error).toBe('version_not_published: slug "audit" has no published version');
    expect(out.action).toBe('Call workflow_def action "publish" first.');

    port.startRun = async () => {
      throw new Error('boom');
    };
    const plain = (await toolOf(port, 'workflow_run').execute(
      { workflowId: WORKFLOW_ID },
      ctx,
    )) as { error: string };
    expect(plain).toEqual({ error: 'boom' });
  });
});
