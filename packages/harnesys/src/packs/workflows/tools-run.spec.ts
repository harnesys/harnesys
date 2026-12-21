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
  validSpec,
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

  test('workflow_status returns the full run payload', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_status').execute({ runId: RUN_ID }, ctx)) as {
      run: { id: string };
      steps: unknown[];
      humanTasks: unknown[];
    };
    expect(out.run.id).toBe(RUN_ID);
    expect(out.steps).toEqual([]);
    expect(lastCall(port, 'getRun')).toEqual([SCOPE, RUN_ID]);
  });

  test('workflow_events forwards cursor and limit', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_events').execute(
      { runId: RUN_ID, fromSeq: 10, limit: 25 },
      ctx,
    );
    expect(out).toEqual({ runId: RUN_ID, events: [], latestSeq: 0, nextFromSeq: null });
    expect(lastCall(port, 'listRunEvents')).toEqual([SCOPE, RUN_ID, { fromSeq: 10, limit: 25 }]);
  });

  test('workflow_control routes control actions and retry payloads', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_control');
    await tool.execute({ runId: RUN_ID, action: 'pause', reason: 'hold' }, ctx);
    expect(lastCall(port, 'controlRun')).toEqual([
      SCOPE,
      RUN_ID,
      { action: 'pause', reason: 'hold' },
    ]);

    await tool.execute(
      {
        runId: RUN_ID,
        action: 'retry',
        stepPathKey: 'root/agent:verify',
        input: { retry: true },
        idempotencyKey: 'retry-1',
        reason: 'recover',
      },
      ctx,
    );
    expect(lastCall(port, 'retryRun')).toEqual([
      SCOPE,
      RUN_ID,
      {
        stepPathKey: 'root/agent:verify',
        input: { retry: true },
        idempotencyKey: 'retry-1',
        reason: 'recover',
      },
    ]);
    expect(port.calls.filter((call) => call.method === 'controlRun')).toHaveLength(1);

    const bad = (await tool.execute(
      { runId: RUN_ID, action: 'pause', stepPathKey: 'root/agent:verify' },
      ctx,
    )) as { code: string; error: string };
    expect(bad.code).toBe('workflow_input_invalid');
    expect(bad.error).toContain('retry');
  });

  test('workflow_step_retry forwards pathKey and retry body', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_step_retry').execute(
      {
        runId: RUN_ID,
        stepPathKey: 'root/foreach:audit[2]/agent:verify',
        input: { file: 'a.ts' },
        idempotencyKey: 'step-retry-1',
        restart: true,
        reason: 'bad input',
      },
      ctx,
    )) as { step: { pathKey: string } };
    expect(out.step.pathKey).toBe('root/foreach:audit[2]/agent:verify');
    expect(lastCall(port, 'retryStep')).toEqual([
      SCOPE,
      RUN_ID,
      'root/foreach:audit[2]/agent:verify',
      {
        input: { file: 'a.ts' },
        idempotencyKey: 'step-retry-1',
        restart: true,
        reason: 'bad input',
      },
    ]);
  });
});

describe('workflow error guard', () => {
  test('surfaces code and action from WorkflowPackError and keeps plain errors as strings', async () => {
    const port = new FakePort();
    port.createWorkflow = async () => {
      throw new WorkflowPackError({
        code: 'workflow_slug_taken',
        message: 'slug "audit" is already used',
        action: 'Call workflow_list and choose another slug.',
      });
    };
    const tool = toolOf(port, 'workflow_create');
    const out = (await tool.execute({ name: 'Audit', spec: validSpec() }, ctx)) as {
      error: string;
      code: string;
      action: string;
    };
    expect(out.code).toBe('workflow_slug_taken');
    expect(out.error).toBe('workflow_slug_taken: slug "audit" is already used');
    expect(out.action).toBe('Call workflow_list and choose another slug.');

    port.createWorkflow = async () => {
      throw new Error('boom');
    };
    const plain = (await toolOf(port, 'workflow_create').execute(
      { name: 'Audit', spec: validSpec() },
      ctx,
    )) as { error: string };
    expect(plain).toEqual({ error: 'boom' });
  });
});
