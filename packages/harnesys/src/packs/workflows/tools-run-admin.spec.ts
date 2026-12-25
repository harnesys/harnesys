import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import { ctx, FakePort, lastCall, RUN_ID, SCOPE, toolOf } from './tools-test-fixtures.ts';

const ACTIONS = [
  'status',
  'events',
  'pause',
  'resume',
  'stop',
  'cancel',
  'soft-stop',
  'retry',
  'step_retry',
] as const;

describe('workflow_run_admin', () => {
  test('workflow_run_admin exposes one flat action schema with per-action side effects', () => {
    const tool = toolOf(new FakePort(), 'workflow_run_admin');
    const schema = tool.input as {
      properties?: { action?: { enum?: string[] } };
      oneOf?: unknown;
      anyOf?: unknown;
    };
    expect(schema.properties?.action?.enum).toEqual([...ACTIONS]);
    expect(schema.oneOf).toBeUndefined();
    expect(schema.anyOf).toBeUndefined();
    expect(tool.operations).toBeUndefined();
    expect(tool.operationsFor).toBeUndefined();
    expect(tool.sideEffect).toBe('write');
    for (const action of ACTIONS) {
      const expected = action === 'status' || action === 'events' ? 'read' : 'write';
      expect(tool.sideEffectFor?.({ action, runId: RUN_ID })).toBe(expected);
    }
    expect(tool.sideEffectFor?.({ action: 'bogus', runId: RUN_ID })).toBe('write');
  });

  test('workflow_run_admin rejects unknown actions with the valid action list', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_run_admin');
    const unknown = (await tool.execute({ action: 'bogus', runId: RUN_ID }, ctx)) as {
      code: string;
      error: string;
    };
    expect(unknown.code).toBe('workflow_input_invalid');
    expect(unknown.error).toContain('unknown action: "bogus"');
    expect(unknown.error).toContain(
      'valid actions: status, events, pause, resume, stop, cancel, soft-stop, retry, step_retry',
    );

    const missing = (await tool.execute({ runId: RUN_ID }, ctx)) as {
      code: string;
      error: string;
    };
    expect(missing.code).toBe('workflow_input_invalid');
    expect(missing.error).toContain('unknown action: undefined');
    expect(missing.error).toContain(
      'valid actions: status, events, pause, resume, stop, cancel, soft-stop, retry, step_retry',
    );

    const legacyControl = (await tool.execute({ action: 'control', runId: RUN_ID }, ctx)) as {
      code: string;
      error: string;
    };
    expect(legacyControl.code).toBe('workflow_input_invalid');
    expect(legacyControl.error).toContain('unknown action: "control"');
    expect(legacyControl.error).toContain('pause, resume, stop, cancel, soft-stop, retry');

    const legacyField = (await tool.execute(
      { action: 'pause', runId: RUN_ID, controlAction: 'pause' },
      ctx,
    )) as { code: string; error: string };
    expect(legacyField.code).toBe('workflow_input_invalid');
    expect(legacyField.error).toContain('controlAction');
    expect(port.calls).toHaveLength(0);
  });

  test('workflow_run_admin status returns the full run payload unchanged by default', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'status', runId: RUN_ID },
      ctx,
    )) as {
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

  test('workflow_run_admin status projects selected include keys and deduplicates them', async () => {
    const port = new FakePort();
    const raw = {
      run: { id: RUN_ID },
      steps: [{ pathKey: 'root/step:0' }],
      humanTasks: [],
      amendments: [],
      artifacts: [{ id: 'artifact-1' }],
    };
    port.getRun = async () => raw as never;
    const out = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'status', runId: RUN_ID, include: ['run', 'artifacts', 'run'] },
      ctx,
    )) as Record<string, unknown>;
    expect(out).toEqual({ run: raw.run, artifacts: raw.artifacts });
    expect(out).not.toHaveProperty('steps');
    expect(out).not.toHaveProperty('stepsTotal');

    const stepsOnly = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'status', runId: RUN_ID, include: ['steps'] },
      ctx,
    )) as Record<string, unknown>;
    expect(stepsOnly).toEqual({ steps: raw.steps });
  });

  test('workflow_run_admin status paginates steps with offset/limit and metadata', async () => {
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
    const tool = toolOf(port, 'workflow_run_admin');

    const page = (await tool.execute(
      { action: 'status', runId: RUN_ID, stepOffset: 1, stepLimit: 2 },
      ctx,
    )) as {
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
      { action: 'status', runId: RUN_ID, include: ['run', 'steps'], stepOffset: 3, stepLimit: 2 },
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

    const offsetOnly = (await tool.execute(
      { action: 'status', runId: RUN_ID, stepOffset: 4 },
      ctx,
    )) as {
      steps: Array<{ pathKey: string }>;
      nextStepOffset?: number;
    };
    expect(offsetOnly.steps.map((step) => step.pathKey)).toEqual(['root/step:4']);
    expect(offsetOnly).not.toHaveProperty('nextStepOffset');

    const stepsOnly = (await tool.execute(
      { action: 'status', runId: RUN_ID, include: ['steps'], stepOffset: 2, stepLimit: 2 },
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

  test('workflow_run_admin status rejects step pagination when include excludes steps', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'status', runId: RUN_ID, include: ['run'], stepLimit: 10 },
      ctx,
    )) as { code: string; error: string };
    expect(out.code).toBe('workflow_input_invalid');
    expect(out.error).toContain('steps');
    expect(port.calls.filter((call) => call.method === 'getRun')).toHaveLength(0);

    const unknown = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'status', runId: RUN_ID, bogus: true },
      ctx,
    )) as { code: string };
    expect(unknown.code).toBe('workflow_input_invalid');

    const wrongActionField = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'status', runId: RUN_ID, fromSeq: 1 },
      ctx,
    )) as { code: string; error: string };
    expect(wrongActionField.code).toBe('workflow_input_invalid');
    expect(wrongActionField.error).toContain('fromSeq');
  });

  test('workflow_run_admin status schema accepts projection and rejects unknowns', () => {
    const input = toolOf(new FakePort(), 'workflow_run_admin').input;
    expect(
      validateToolInput(input, {
        action: 'status',
        runId: RUN_ID,
        include: ['run', 'steps'],
        stepOffset: 10,
        stepLimit: 50,
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(input, { action: 'status', runId: RUN_ID, include: ['run', 'bogus'] }).ok,
    ).toBe(false);
    expect(validateToolInput(input, { action: 'status', runId: RUN_ID, stepLimit: 501 }).ok).toBe(
      false,
    );
    expect(validateToolInput(input, { action: 'status', runId: RUN_ID, stepOffset: -1 }).ok).toBe(
      false,
    );
    expect(
      validateToolInput(input, { action: 'status', runId: RUN_ID, unknownParam: true }).ok,
    ).toBe(false);
  });

  test('workflow_run_admin events forwards cursor and limit', async () => {
    const port = new FakePort();
    const out = await toolOf(port, 'workflow_run_admin').execute(
      { action: 'events', runId: RUN_ID, fromSeq: 10, limit: 25 },
      ctx,
    );
    expect(out).toEqual({ runId: RUN_ID, events: [], latestSeq: 0, nextFromSeq: null });
    expect(lastCall(port, 'listRunEvents')).toEqual([SCOPE, RUN_ID, { fromSeq: 10, limit: 25 }]);
  });

  test('workflow_run_admin steering actions route control and retry payloads', async () => {
    const port = new FakePort();
    const tool = toolOf(port, 'workflow_run_admin');
    for (const action of ['pause', 'resume', 'stop', 'cancel', 'soft-stop'] as const) {
      await tool.execute({ action, runId: RUN_ID, reason: `hold ${action}` }, ctx);
      expect(lastCall(port, 'controlRun')).toEqual([
        SCOPE,
        RUN_ID,
        { action, reason: `hold ${action}` },
      ]);
    }
    expect(port.calls.filter((call) => call.method === 'controlRun')).toHaveLength(5);

    await tool.execute(
      {
        action: 'retry',
        runId: RUN_ID,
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
    expect(port.calls.filter((call) => call.method === 'controlRun')).toHaveLength(5);

    await tool.execute({ action: 'retry', runId: RUN_ID }, ctx);
    expect(lastCall(port, 'retryRun')).toEqual([SCOPE, RUN_ID, {}]);

    const bad = (await tool.execute(
      {
        action: 'pause',
        runId: RUN_ID,
        stepPathKey: 'root/agent:verify',
      },
      ctx,
    )) as { code: string; error: string };
    expect(bad.code).toBe('workflow_input_invalid');
    expect(bad.error).toContain('retry');

    const badReason = (await tool.execute(
      { action: 'status', runId: RUN_ID, reason: 'nope' },
      ctx,
    )) as { code: string; error: string };
    expect(badReason.code).toBe('workflow_input_invalid');
    expect(badReason.error).toContain('reason');
  });

  test('workflow_run_admin step_retry forwards pathKey and retry body', async () => {
    const port = new FakePort();
    const out = (await toolOf(port, 'workflow_run_admin').execute(
      {
        action: 'step_retry',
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

    const missingPath = (await toolOf(port, 'workflow_run_admin').execute(
      { action: 'step_retry', runId: RUN_ID },
      ctx,
    )) as { code: string; error: string };
    expect(missingPath.code).toBe('workflow_input_invalid');
    expect(missingPath.error).toContain('stepPathKey');
  });
});
