import { describe, expect, test } from 'bun:test';
import type { StartWorkflowRunBody } from '@harnesys/contracts';
import { validateToolInput } from '../../application/tool-registry.ts';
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

  test('workflow_status returns the full run payload unchanged by default', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_status').execute({ runId: RUN_ID }, ctx)) as {
      run: { id: string };
      steps: unknown[];
      humanTasks: unknown[];
    };
    expect(out.run.id).toBe(RUN_ID);
    expect(out.steps).toEqual([]);
    expect(Object.keys(out).sort()).toEqual([
      'amendments',
      'artifacts',
      'humanTasks',
      'run',
      'steps',
    ]);
    expect(out).not.toHaveProperty('stepsTotal');
    expect(lastCall(port, 'getRun')).toEqual([SCOPE, RUN_ID]);
  });

  test('workflow_status projects selected include keys and deduplicates them', async () => {
    const port = new FakePort();
    const raw = {
      run: { id: RUN_ID },
      steps: [{ pathKey: 'root/step:0' }],
      humanTasks: [],
      amendments: [],
      artifacts: [{ id: 'artifact-1' }],
    };
    port.getRun = async () => raw as never;
    const out = (await toolOf(port, 'workflow_status').execute(
      { runId: RUN_ID, include: ['run', 'artifacts', 'run'] },
      ctx,
    )) as Record<string, unknown>;
    expect(out).toEqual({ run: raw.run, artifacts: raw.artifacts });
    expect(out).not.toHaveProperty('steps');
    expect(out).not.toHaveProperty('stepsTotal');

    const stepsOnly = (await toolOf(port, 'workflow_status').execute(
      { runId: RUN_ID, include: ['steps'] },
      ctx,
    )) as Record<string, unknown>;
    expect(stepsOnly).toEqual({ steps: raw.steps });
  });

  test('workflow_status paginates steps with offset/limit and metadata', async () => {
    const port = new FakePort();
    const steps = Array.from({ length: 5 }, (_, index) => ({ pathKey: `root/step:${index}` }));
    const raw = {
      run: { id: RUN_ID },
      steps,
      humanTasks: [],
      amendments: [],
      artifacts: [],
    };
    port.getRun = async () => raw as never;
    const tool = toolOf(port, 'workflow_status');

    const page = (await tool.execute({ runId: RUN_ID, stepOffset: 1, stepLimit: 2 }, ctx)) as {
      steps: Array<{ pathKey: string }>;
      stepsTotal: number;
      stepsCount: number;
      stepsOffset: number;
      nextStepOffset?: number;
    };
    expect(page.steps.map((step) => step.pathKey)).toEqual(['root/step:1', 'root/step:2']);
    expect(page.stepsTotal).toBe(5);
    expect(page.stepsCount).toBe(2);
    expect(page.stepsOffset).toBe(1);
    expect(page.nextStepOffset).toBe(3);

    const last = (await tool.execute(
      { runId: RUN_ID, include: ['run', 'steps'], stepOffset: 3, stepLimit: 2 },
      ctx,
    )) as Record<string, unknown> & { steps: Array<{ pathKey: string }> };
    expect(Object.keys(last).sort()).toEqual([
      'run',
      'steps',
      'stepsCount',
      'stepsOffset',
      'stepsTotal',
    ]);
    expect(last.steps.map((step) => step.pathKey)).toEqual(['root/step:3', 'root/step:4']);
    expect(last.stepsCount).toBe(2);
    expect(last.stepsTotal).toBe(5);
    expect(last).not.toHaveProperty('nextStepOffset');

    const offsetOnly = (await tool.execute({ runId: RUN_ID, stepOffset: 4 }, ctx)) as {
      steps: Array<{ pathKey: string }>;
      nextStepOffset?: number;
    };
    expect(offsetOnly.steps.map((step) => step.pathKey)).toEqual(['root/step:4']);
    expect(offsetOnly).not.toHaveProperty('nextStepOffset');

    const stepsOnly = (await tool.execute(
      { runId: RUN_ID, include: ['steps'], stepOffset: 2, stepLimit: 2 },
      ctx,
    )) as Record<string, unknown>;
    expect(Object.keys(stepsOnly).sort()).toEqual([
      'nextStepOffset',
      'steps',
      'stepsCount',
      'stepsOffset',
      'stepsTotal',
    ]);
    expect(stepsOnly.nextStepOffset).toBe(4);
  });

  test('workflow_status rejects step pagination when include excludes steps', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_status').execute(
      { runId: RUN_ID, include: ['run'], stepLimit: 10 },
      ctx,
    )) as { code: string; error: string };
    expect(out.code).toBe('workflow_input_invalid');
    expect(out.error).toContain('steps');
    expect(port.calls.filter((call) => call.method === 'getRun')).toHaveLength(0);

    const unknown = (await toolOf(port, 'workflow_status').execute(
      { runId: RUN_ID, bogus: true },
      ctx,
    )) as { code: string };
    expect(unknown.code).toBe('workflow_input_invalid');
  });

  test('workflow_status schema accepts projection and rejects unknowns', () => {
    const input = toolOf(new FakePort(), 'workflow_status').input;
    expect(
      validateToolInput(input, {
        runId: RUN_ID,
        include: ['run', 'steps'],
        stepOffset: 10,
        stepLimit: 50,
      }).ok,
    ).toBe(true);
    expect(validateToolInput(input, { runId: RUN_ID, include: ['run', 'bogus'] }).ok).toBe(false);
    expect(validateToolInput(input, { runId: RUN_ID, stepLimit: 501 }).ok).toBe(false);
    expect(validateToolInput(input, { runId: RUN_ID, stepOffset: -1 }).ok).toBe(false);
    expect(validateToolInput(input, { runId: RUN_ID, unknownParam: true }).ok).toBe(false);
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
