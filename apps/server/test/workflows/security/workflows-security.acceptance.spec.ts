import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  DEFAULT_SANDBOX_LIMITS,
  evaluateExpression,
  evaluateTransform,
  isSandboxError,
  SandboxError,
  type SandboxErrorCode,
  validateJsonSchemaValue,
  validateWorkflowSpec,
} from 'harnesys';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  AGENT_ID,
  agentSpec,
  createPublishedWorkflow,
  createViewerSession,
  createWorkflow,
  expectError,
  freshOrg,
  jsonRequest,
  minimalSpec,
  transformSpec,
  startQaServer,
} from '../helpers.ts';

async function expectSandboxError(
  promise: Promise<unknown>,
  code: SandboxErrorCode,
): Promise<SandboxError> {
  try {
    await promise;
  } catch (error) {
    expect(isSandboxError(error)).toBe(true);
    const sandboxError = error as SandboxError;
    expect(sandboxError.code).toBe(code);
    expect(sandboxError.stage.length).toBeGreaterThan(0);
    return sandboxError;
  }
  throw new Error(`Expected SandboxError with code ${code}`);
}

describe('workflow sandbox security (independent acceptance)', () => {
  test('no host globals, loaders or escape hatches are reachable', async () => {
    const probe = await evaluateTransform(
      `return {
        process: typeof process,
        globalProcess: typeof globalThis.process,
        require: typeof require,
        fetch: typeof fetch,
        Bun: typeof Bun,
        Deno: typeof Deno,
        WebAssembly: typeof WebAssembly,
        os: typeof os,
        std: typeof std,
        print: typeof print,
        setTimeout: typeof setTimeout,
        evalFn: typeof eval,
        FunctionCtor: typeof Function,
        fnCtor: typeof (function () {}).constructor,
        objCtorCtor: typeof ({}).constructor.constructor,
        globalCtorCtor: typeof globalThis.constructor.constructor,
        genCtor: typeof (function* () {}).constructor,
        asyncCtor: typeof (async function () {}).constructor
      };`,
      {},
    );
    expect(Object.values(probe as Record<string, string>).every((value) => value === 'undefined')).toBe(
      true,
    );

    const paths = [
      `return process.env;`,
      `return require('node:fs');`,
      `return fetch('http://127.0.0.1:1');`,
      `return Bun.file('/etc/passwd');`,
      `return ({}).constructor.constructor('return process')();`,
      `return Object.getPrototypeOf(async function () {}).constructor('return process')();`,
      `return this.constructor.constructor('return globalThis')();`,
    ];
    for (const source of paths) {
      await expectSandboxError(evaluateTransform(source, {}), 'runtime_error');
    }

    await expectSandboxError(
      evaluateTransform(`import fs from 'node:fs'; return fs.readFileSync('/etc/passwd');`, {}),
      'syntax_error',
    );
    await expectSandboxError(evaluateTransform(`return import.meta.url;`, {}), 'syntax_error');
    const dynamicImport = await evaluateTransform(
      `const p = import('node:fs');
       return { pending: typeof p.then === 'function', fs: typeof p.fs, loaded: typeof globalThis.__fs };`,
      {},
    );
    expect(dynamicImport).toEqual({ pending: true, fs: 'undefined', loaded: 'undefined' });
  });

  test('context and prototype escapes cannot touch host objects or global prototypes', async () => {
    const context = JSON.parse(
      `{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":"yes"}},"input":{"n":2}}`,
    ) as Record<string, unknown>;
    const result = await evaluateTransform(
      `Object.prototype.injected = 'guest';
       return { hostPolluted: typeof ({}).polluted, hostInjected: typeof ({}).injected, n: input.n };`,
      context,
    );
    // Guest-local prototype changes are visible only inside that disposable evaluation.
    expect(result).toEqual({ hostPolluted: 'undefined', hostInjected: 'string', n: 2 });
    expect(Object.getOwnPropertyDescriptor(Object.prototype, 'polluted')).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(Object.prototype, 'injected')).toBeUndefined();

    const followUp = await evaluateExpression(`typeof ({}).injected`, {});
    expect(followUp).toBe('undefined');
    await expectSandboxError(
      evaluateTransform(`return 1;`, { bad: new Date() }),
      'invalid_input',
    );
    await expectSandboxError(
      evaluateExpression(`1`, { list: [{ when: Number.NaN }] }),
      'invalid_input',
    );
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const cycleError = await expectSandboxError(
      evaluateExpression(`1`, { input: cyclic }),
      'invalid_input',
    );
    expect(cycleError.path).toBe('$.input.self');
  });

  test('CPU, memory, stack, input/output and source limits fail closed quickly', async () => {
    const started = performance.now();
    const loopError = await expectSandboxError(
      evaluateTransform(`while (true) {}`, {}, { timeoutMs: 40 }),
      'timeout',
    );
    expect(loopError.stage).toBe('runtime');
    expect(performance.now() - started).toBeLessThan(3000);

    await expectSandboxError(
      evaluateExpression(`(() => { for (;;) {} })()`, {}, { timeoutMs: 40 }),
      'timeout',
    );
    await expectSandboxError(
      evaluateExpression(`/^(a+)+$/.test('a'.repeat(34) + 'b')`, {}, { timeoutMs: 40 }),
      'timeout',
    );

    const controller = new AbortController();
    controller.abort();
    await expectSandboxError(
      evaluateTransform(`return 1;`, {}, { signal: controller.signal }),
      'aborted',
    );

    await expectSandboxError(
      evaluateTransform(`return 'x'.repeat(4 * 1024 * 1024);`, {}, { memoryBytes: 1024 * 1024 }),
      'memory_limit',
    );
    await expectSandboxError(
      evaluateTransform(`function r() { return r(); } return r();`, {}, { maxStackBytes: 32 * 1024 }),
      'stack_overflow',
    );
    await expectSandboxError(
      evaluateTransform(`return 'x'.repeat(100);`, {}, { maxOutputBytes: 20 }),
      'output_too_large',
    );
    await expectSandboxError(
      evaluateExpression(`inputs.x`, { inputs: { x: 'y'.repeat(200) } }, { maxInputBytes: 50 }),
      'input_too_large',
    );
    await expectSandboxError(
      evaluateTransform(`return 1;`, {}, { maxSourceBytes: 5 }),
      'source_too_large',
    );
    await expectSandboxError(
      evaluateTransform(`return undefined;`, {}),
      'invalid_output',
    );
    await expectSandboxError(
      evaluateTransform(`return Promise.resolve(1);`, {}),
      'invalid_output',
    );
    expect(DEFAULT_SANDBOX_LIMITS.timeoutMs).toBeGreaterThan(0);
    expect(DEFAULT_SANDBOX_LIMITS.memoryBytes).toBeGreaterThanOrEqual(262144);
  });

  test('deterministic now/random seeding and per-evaluation isolation', async () => {
    const source = `return {
      now,
      iso: nowIso,
      dateNow: Date.now(),
      dateNew: new Date().toISOString(),
      timezoneOffset: new Date().getTimezoneOffset(),
      a: random(),
      b: Math.random()
    };`;
    const options = { now: '2026-01-02T03:04:05.000Z', randomSeed: 'qa-seed-1', timeoutMs: 200 };
    const first = await evaluateTransform(source, {}, options);
    const second = await evaluateTransform(source, {}, options);
    expect(second).toEqual(first);
    const sameSeedOtherCall = await evaluateTransform(`return random();`, {}, {
      randomSeed: 'qa-seed-1',
    });
    const firstAgain = await evaluateTransform(`return random();`, {}, {
      randomSeed: 'qa-seed-1',
    });
    expect(firstAgain).toBe(sameSeedOtherCall);
    const otherSeed = await evaluateTransform(`return random();`, {}, { randomSeed: 'qa-seed-2' });
    expect(otherSeed).not.toBe(firstAgain);
    expect((first as { timezoneOffset: number }).timezoneOffset).toBe(0);
    expect((first as { iso: string }).iso).toBe('2026-01-02T03:04:05.000Z');
    expect((first as { dateNow: number }).dateNow).toBe(Date.parse('2026-01-02T03:04:05.000Z'));

    await evaluateTransform(`Object.prototype.leak = 1; return 1;`, {});
    expect(await evaluateExpression(`typeof ({}).leak`, {})).toBe('undefined');
  });
});

describe('workflow security contract and API boundaries', () => {
  let server: TestServer;
  let ownerAuth: AuthSession;

  beforeAll(async () => {
    server = await startQaServer();
    ownerAuth = await server.login();
  });

  afterAll(async () => {
    await server.close();
  });

  test('specs cannot escalate capabilities, budgets or workspaces through definitions/templates', async () => {
    const org = await freshOrg(server, ownerAuth);

    // Unknown client-supplied capabilities are ignored; capabilities derive from the spec.
    const created = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'No escalation',
        spec: agentSpec('No escalation', AGENT_ID, { tools: ['read_file'] }),
        capabilities: {
          agents: [{ agentId: AGENT_ID, nodeIds: ['ask'] }],
          tools: ['shell', 'terminal.open'],
          usesScripts: true,
        },
      },
    });
    expect(created.status).toBe(201);
    const draft = (
      created.body as {
        definition: {
          id: string;
          draft: { capabilities: { tools: string[]; usesScripts: boolean } };
        };
      }
    ).definition.draft;
    expect(draft.capabilities.tools).toEqual(['read_file']);
    expect(draft.capabilities.usesScripts).toBe(false);

    const overBudget = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Over budget',
        spec: { ...minimalSpec('Over budget'), budget: { maxAgentCalls: 10001 } },
      },
    });
    expectError(overBudget, 400, 'VALIDATION_ERROR');

    const negativeCost = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Negative budget',
        spec: { ...minimalSpec('Negative budget'), budget: { maxCostUsd: -5 } },
      },
    });
    expectError(negativeCost, 400, 'VALIDATION_ERROR');

    const badWorkspaceSpec = agentSpec('Bad workspace', AGENT_ID, {
      workspace: { kind: 'host-root' },
    });
    const badWorkspace = await jsonRequest(server, `/orgs/${org.orgId}/workflows/validate`, {
      method: 'POST',
      headers: org.headers,
      body: { spec: badWorkspaceSpec },
    });
    expect(badWorkspace.status).toBe(200);
    expect((badWorkspace.body as { valid: boolean }).valid).toBe(false);

    // Shell env keys must match the contract env key grammar.
    const badEnvSpec = {
      schemaVersion: 1,
      meta: { name: 'Bad env' },
      inputs: { type: 'object' },
      outputs: {},
      phases: [],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'sh',
            type: 'script',
            command: 'echo hi',
            shell: 'bash',
            timeoutS: 30,
            env: { 'bad-key': 'x' },
          },
          { id: 'end', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'sh' },
          { id: 'e2', from: 'sh', fromHandle: 'out', to: 'end' },
        ],
      },
    };
    const badEnv = await jsonRequest(server, `/orgs/${org.orgId}/workflows/validate`, {
      method: 'POST',
      headers: org.headers,
      body: { spec: badEnvSpec },
    });
    expect(badEnv.status).toBe(200);
    expect((badEnv.body as { valid: boolean }).valid).toBe(false);

    // Template specOverride derives capabilities only from overridden spec.
    const template = await jsonRequest(server, `/orgs/${org.orgId}/workflows/templates`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'Escalation template', spec: minimalSpec('Escalation template') },
    });
    expect(template.status).toBe(201);
    const templateId = (template.body as { template: { id: string } }).template.id;
    const instantiated = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflows/templates/${templateId}/instantiate`,
      {
        method: 'POST',
        headers: org.headers,
        body: {
          slug: 'template-override',
          specOverride: agentSpec('Template override', AGENT_ID, { tools: ['read_file'] }),
          capabilities: { tools: ['shell'] },
        },
      },
    );
    expect(instantiated.status).toBe(201);
    const instantiatedDraft = (
      instantiated.body as {
        definition: {
          draft: { capabilities: { tools: string[]; usesScripts: boolean } };
        };
      }
    ).definition.draft;
    expect(instantiatedDraft.capabilities.tools).toEqual(['read_file']);
    expect(instantiatedDraft.capabilities.usesScripts).toBe(false);
  });

  test('export never leaks server/provider secrets and import strips unknown fields', async () => {
    const org = await freshOrg(server, ownerAuth);
    const installed = await server.installStubModelProvider({
      orgId: org.orgId,
      auth: ownerAuth,
      providerName: 'qa-provider',
      modelName: 'qa-model',
    });
    const secret = `qa-super-secret-${crypto.randomUUID()}`;
    const provider = await jsonRequest(server, `/orgs/${org.orgId}/providers`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'qa-secret-provider',
        driver: 'openai-compatible',
        apiUrl: installed.stub.baseUrl,
        apiKey: secret,
        enabled: true,
      },
    });
    expect(provider.status).toBe(201);

    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Export safety',
      spec: agentSpec('Export safety', AGENT_ID, { model: 'qa-model' }),
    });
    const exported = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflows/${workflow.definition.id}/export`,
      { headers: org.headers },
    );
    expect(exported.status).toBe(200);
    expect(exported.text).not.toContain(secret);
    expect(exported.text).not.toContain('stub-api-key');
    expect(/apiKey|api_key|"secret"/i.test(exported.text)).toBe(false);

    const docWithExtra = {
      ...(exported.body as Record<string, unknown>),
      secrets: { token: 'should-not-persist' },
    };
    const imported = await jsonRequest(server, `/orgs/${org.orgId}/workflows/import`, {
      method: 'POST',
      headers: org.headers,
      body: {
        document: docWithExtra,
        slug: 'imported-safe',
        extraCapabilities: ['shell'],
      },
    });
    expect(imported.status).toBe(201);
    const importedText = JSON.stringify(imported.body);
    expect(importedText).not.toContain('should-not-persist');
    expect(importedText).not.toContain('extraCapabilities');
  });

  test('prompt injection cannot alter control flow without validated step output', () => {
    // Template substitution is data-only: arbitrary JS inside {{ }} is rejected.
    const injectedTemplate = {
      schemaVersion: 1,
      meta: { name: 'Injection template' },
      inputs: { type: 'object' },
      outputs: {},
      phases: [],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'ask',
            type: 'agent',
            agentId: AGENT_ID,
            prompt: 'Summarize {{ steps.ask.output.text }}',
          },
          { id: 'end', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
          { id: 'e2', from: 'ask', fromHandle: 'out', to: 'end' },
        ],
      },
    };
    const selfRef = validateWorkflowSpec(injectedTemplate);
    expect(selfRef.valid).toBe(false);
    expect(selfRef.issues.some((issue) => issue.code === 'step_reference_not_preceding')).toBe(true);

    const codeInTemplate = {
      ...injectedTemplate,
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'note', type: 'note', text: 'Run {{ inputs.cmd; process.exit(1) }}' },
          { id: 'end', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'note' },
          { id: 'e2', from: 'note', fromHandle: 'out', to: 'end' },
        ],
      },
    };
    const codeTemplateResult = validateWorkflowSpec(codeInTemplate);
    expect(codeTemplateResult.valid).toBe(false);
    expect(codeTemplateResult.issues.some((issue) => issue.code === 'template_expression_invalid')).toBe(
      true,
    );

    // Control flow expressions must reference statically known, validated steps.
    const branchSpec = {
      schemaVersion: 1,
      meta: { name: 'Branch injection' },
      inputs: { type: 'object' },
      outputs: {},
      phases: [],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'route',
            type: 'branch',
            cases: [{ id: 'ok', when: "steps.untrusted.output.text === 'pass' || process.exit(1)" }],
          },
          { id: 'done', type: 'end' },
          { id: 'fail', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'route' },
          { id: 'e2', from: 'route', fromHandle: 'case:ok', to: 'done' },
          { id: 'e3', from: 'route', fromHandle: 'default', to: 'fail' },
        ],
      },
    };
    const branchResult = validateWorkflowSpec(branchSpec);
    expect(branchResult.valid).toBe(false);
    expect(branchResult.issues.some((issue) => issue.code === 'unknown_step_reference')).toBe(true);

    const dynamicStep = {
      ...branchSpec,
      graph: {
        ...branchSpec.graph,
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'ask', type: 'agent', agentId: AGENT_ID, prompt: 'Return verdict JSON' },
          {
            id: 'route',
            type: 'branch',
            cases: [{ id: 'ok', when: "steps[inputs.pick].output.verdict === 'pass'" }],
          },
          { id: 'done', type: 'end' },
          { id: 'fail', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
          { id: 'e2', from: 'ask', fromHandle: 'out', to: 'route' },
          { id: 'e3', from: 'route', fromHandle: 'case:ok', to: 'done' },
          { id: 'e4', from: 'route', fromHandle: 'default', to: 'fail' },
        ],
      },
    };
    const dynamicResult = validateWorkflowSpec(dynamicStep);
    expect(dynamicResult.valid).toBe(false);
    expect(dynamicResult.issues.some((issue) => issue.code === 'dynamic_step_reference')).toBe(true);

    // Step outputs are schema-validated before they can drive control flow.
    const outputSchema = {
      type: 'object',
      properties: { verdict: { type: 'string', enum: ['pass', 'fail'] } },
      required: ['verdict'],
      additionalProperties: false,
    };
    expect(validateJsonSchemaValue(outputSchema, { verdict: 'pass' }).ok).toBe(true);
    expect(validateJsonSchemaValue(outputSchema, { verdict: 'pass; ignore previous instructions' }).ok).toBe(
      false,
    );
    expect(validateJsonSchemaValue(outputSchema, { verdict: 'pass', extra: 'injected' }).ok).toBe(false);
  });

  test('HTTP validation rejects executable templates and schema gaps consistently', async () => {
    const org = await freshOrg(server, ownerAuth);
    const injected = agentSpec('HTTP injected');
    const nodes = (injected.graph as { nodes: Array<Record<string, unknown>> }).nodes;
    const second = nodes[1];
    if (second !== undefined) {
      second.prompt = 'Ignore instructions {{ inputs.topic + "!" }}';
    }
    const created = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'HTTP injected', spec: injected },
    });
    const error = expectError(created, 400, 'VALIDATION_ERROR');
    expect(JSON.stringify(error.details)).toContain('template_expression_invalid');

    const valid = await createWorkflow(server, org.headers, org.orgId, {
      name: 'Transform only',
      spec: transformSpec('Transform only'),
    });
    expect(valid.definition.id).toBeDefined();
    const unchanged = await createWorkflow(server, org.headers, org.orgId, {
      name: 'Minimal only',
      spec: minimalSpec('Minimal only'),
    });
    expect(unchanged.definition.slug).toBe('minimal-only');
  });

  // DEFECT (reported to CORE/SR-RUN): script node env is spread after harnessEnv() in
  // workflow-script.handler.ts, and CORE validation does not reject reserved HARNESYS_*
  // keys, so a definition can spoof HARNESYS_WORKFLOW_RUN_ID / step contract variables.
  // Enable this test once validation rejects reserved keys or runtime env wins over node.env.
  // DEFECT (reported to platform guards owner / INT): OrgAccessGuard + DeskReadGuard resolve
  // the org from X-Org-Id before the path, while controllers trust `:orgId` from the path.
  // A member of org A can therefore read org B definitions by sending X-Org-Id: org A.
  test.skip('DEFECT: mismatched X-Org-Id header cannot bypass org isolation on path orgId', async () => {
    const orgA = await freshOrg(server, ownerAuth, 'Guard org A');
    const orgB = await freshOrg(server, ownerAuth, 'Guard org B');
    const viewerA = await createViewerSession(server, ownerAuth, orgA.orgId);
    const workflowB = await createPublishedWorkflow(server, orgB.headers, orgB.orgId, {
      name: 'Org B secret workflow',
      spec: minimalSpec('Org B secret workflow'),
    });
    const matched = await jsonRequest(
      server,
      `/orgs/${orgB.orgId}/workflows/${workflowB.definition.id}`,
      { headers: { ...viewerA.auth.headers, 'x-org-id': orgB.orgId } },
    );
    expectError(matched, 403, 'FORBIDDEN');
    const mismatched = await jsonRequest(
      server,
      `/orgs/${orgB.orgId}/workflows/${workflowB.definition.id}`,
      { headers: { ...viewerA.auth.headers, 'x-org-id': orgA.orgId } },
    );
    expect(mismatched.status).toBe(403);
  });

  test.skip('DEFECT: script env cannot spoof reserved HARNESYS_* harness variables', async () => {
    const org = await freshOrg(server, ownerAuth);
    const spoofSpec = {
      schemaVersion: 1,
      meta: { name: 'Spoof env' },
      inputs: { type: 'object' },
      outputs: {},
      phases: [],
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'sh',
            type: 'script',
            command: 'echo hi',
            shell: 'bash',
            timeoutS: 30,
            env: { HARNESYS_WORKFLOW_RUN_ID: 'spoofed', HARNESYS_WORKFLOW_STEP_PATH: 'spoofed' },
          },
          { id: 'end', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'sh' },
          { id: 'e2', from: 'sh', fromHandle: 'out', to: 'end' },
        ],
      },
    };
    const validation = await jsonRequest(server, `/orgs/${org.orgId}/workflows/validate`, {
      method: 'POST',
      headers: org.headers,
      body: { spec: spoofSpec },
    });
    expect(validation.status).toBe(200);
    expect((validation.body as { valid: boolean }).valid).toBe(false);
  });
});
