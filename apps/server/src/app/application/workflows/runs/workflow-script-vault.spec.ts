import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

const SECRET = 'super-secret-token-42';
const SECRET_KEY = 'secret:API_KEY';
const VAR_KEY = 'var:HOST';
const VAR_VALUE = 'api.example.test';

type ScriptNodeLike = Extract<WorkflowNode, { type: 'script' }>;

function scriptNode(overrides: Partial<ScriptNodeLike> = {}): ScriptNodeLike {
  return {
    id: 'check',
    type: 'script',
    command: 'echo',
    shell: 'bash',
    timeoutS: 30,
    ...overrides,
  };
}

function scriptSpec(
  env: Record<string, string>,
  overrides: Partial<ScriptNodeLike> = {},
): WorkflowSpec {
  return makeSpec({
    inputs: {
      type: 'object',
      properties: { word: { type: 'string' } },
    },
    nodes: [
      startNode(),
      scriptNode({ env, ...overrides }),
      endNode('end', { out: '{{ steps.check.output }}' }),
    ],
    edges: [edge('start', 'check'), edge('check', 'end')],
  });
}

function seedVault(h: ReturnType<typeof createRuntimeHarness>): void {
  h.secrets.set(h.orgId, SECRET_KEY, SECRET);
  h.secrets.set(h.orgId, VAR_KEY, VAR_VALUE);
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('workflow script templates and vault refs', () => {
  test('renders templates then resolves whole-value and placeholder vault refs', async () => {
    const h = createRuntimeHarness();
    seedVault(h);
    const spec = scriptSpec(
      {
        API_KEY: 'secret:API_KEY',
        URL: `https://\${var:HOST}/v1`,
        AUTH: `Bearer \${secret:API_KEY}`,
        LABEL: `{{ inputs.word }}@\${var:HOST}`,
      },
      {
        command: 'echo {{ inputs.word }}',
        args: ['{{ inputs.word }}'],
        cwd: '/tmp/{{ inputs.word }}',
      },
    );
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { word: 'hello' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect((await h.run(run.id)).status).toBe('completed');
    expect(h.scripts.executes).toHaveLength(1);
    const executed = h.scripts.executes[0];
    expect(executed?.command).toBe('echo hello');
    expect(executed?.args).toEqual(['hello']);
    expect(executed?.cwd).toBe('/tmp/hello');
    expect(executed?.env).toMatchObject({
      API_KEY: SECRET,
      URL: `https://${VAR_VALUE}/v1`,
      AUTH: `Bearer ${SECRET}`,
      LABEL: `hello@${VAR_VALUE}`,
    });
    const envJson = JSON.stringify(executed?.env ?? {});
    expect(envJson).not.toContain('secret:');
    expect(envJson).not.toContain('${');
    expect(envJson).not.toContain('{{');
  });

  test('launcher rejects workflows with missing vault refs', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      scriptSpec({
        API_KEY: 'secret:MISSING',
        URL: `https://\${var:HOST}/v1`,
      }),
    );
    const error = await captureError(h.start(WORKFLOW_ID, {}));
    const details = (
      error as {
        details?: {
          code?: string;
          warnings?: Array<{ code: string; message: string; nodeId?: string }>;
        };
      }
    ).details;
    expect(details?.code).toBe('validation_error');
    const vaultWarnings = (details?.warnings ?? []).filter(
      (warning) => warning.code === 'vault_secret_missing',
    );
    expect(vaultWarnings).toHaveLength(2);
    expect(vaultWarnings.map((warning) => warning.message)).toContain(
      'vault key "secret:MISSING" not found for script "check" env "API_KEY" — set it in the vault or fix the reference',
    );
    expect(vaultWarnings.map((warning) => warning.message)).toContain(
      'vault key "var:HOST" not found for script "check" env "URL" — set it in the vault or fix the reference',
    );
    expect((await h.listRuns.execute({ orgId: h.orgId, query: { limit: 50 } })).items).toHaveLength(
      0,
    );
  });

  test('missing vault key at runtime fails the step with vault_secret_missing', async () => {
    const h = createRuntimeHarness();
    seedVault(h);
    h.registerWorkflow(WORKFLOW_ID, scriptSpec({ API_KEY: 'secret:API_KEY' }));
    const run = await h.start(WORKFLOW_ID, {});
    await h.secrets.delete(h.orgId, SECRET_KEY);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('vault_secret_missing');
    expect(settled.stopReason).toBe('step-error');
    const step = await h.step(run.id, 'root/script:check');
    expect(step.status).toBe('failed');
    expect(step.error).toMatchObject({
      code: 'vault_secret_missing',
      nodeId: 'check',
      pathKey: 'root/script:check',
      details: { vaultKey: 'secret:API_KEY', envKey: 'API_KEY' },
    });
    expect(step.error?.message).toContain(
      'vault key "secret:API_KEY" not found for script "check"',
    );
    expect(h.scripts.executes).toHaveLength(0);
  });

  test('redacts secret values from successful output and leaves var values visible', async () => {
    const h = createRuntimeHarness();
    seedVault(h);
    h.scripts.onExecute = () => ({
      status: 'ok',
      exitCode: 0,
      stdout: JSON.stringify({
        token: SECRET,
        auth: `Bearer ${SECRET}`,
        host: VAR_VALUE,
        both: `${SECRET}@${VAR_VALUE}`,
        nested: [SECRET],
      }),
      stderr: `debug ${SECRET}`,
      durationMs: 1,
    });
    h.registerWorkflow(
      WORKFLOW_ID,
      scriptSpec({
        API_KEY: 'secret:API_KEY',
        AUTH: `Bearer \${secret:API_KEY}`,
        URL: `https://\${var:HOST}/v1`,
      }),
    );
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('completed');
    const step = await h.step(run.id, 'root/script:check');
    const expected = {
      token: '[redacted:API_KEY]',
      auth: 'Bearer [redacted:API_KEY]',
      host: VAR_VALUE,
      both: `[redacted:API_KEY]@${VAR_VALUE}`,
      nested: ['[redacted:API_KEY]'],
    };
    expect(step.output).toEqual(expected);
    expect(settled.outputs).toEqual({ out: expected });
    const attempts = await h.steps.listAttempts(step.id);
    const events = await h.runEvents(run.id);
    const serialized = JSON.stringify({ settled, step, attempts, events });
    expect(serialized).not.toContain(SECRET);
    expect(serialized).toContain('[redacted:API_KEY]');
    expect(serialized).toContain(VAR_VALUE);
  });

  test('redacts secret values from failed script message, tails, details and events', async () => {
    const h = createRuntimeHarness();
    seedVault(h);
    h.scripts.onExecute = () => ({
      status: 'failed',
      exitCode: 2,
      stdout: `stdout leaked ${SECRET}`,
      stderr: `stderr leaked ${SECRET}`,
      durationMs: 5,
      message: `boom ${SECRET}`,
      details: {
        echo: SECRET,
        nested: { list: [`x ${SECRET}`] },
      },
    });
    h.registerWorkflow(WORKFLOW_ID, scriptSpec({ API_KEY: 'secret:API_KEY' }));
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const settled = await h.run(run.id);
    expect(settled.status).toBe('failed');
    expect(settled.error?.code).toBe('script_failed');
    expect(settled.error?.message).toBe('boom [redacted:API_KEY]');
    expect(settled.error?.details).toMatchObject({
      stdoutTail: 'stdout leaked [redacted:API_KEY]',
      stderrTail: 'stderr leaked [redacted:API_KEY]',
      echo: '[redacted:API_KEY]',
      nested: { list: ['x [redacted:API_KEY]'] },
    });
    const step = await h.step(run.id, 'root/script:check');
    const attempts = await h.steps.listAttempts(step.id);
    const events = await h.runEvents(run.id);
    const serialized = JSON.stringify({ settled, step, attempts, events });
    expect(serialized).not.toContain(SECRET);
    expect(serialized).toContain('[redacted:API_KEY]');
  });
});
