import { describe, expect, test } from 'bun:test';
import { WORKFLOW_STEP_TOOL_POLICY } from '../../application/capability-set.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import { workflowsCapability } from './index.ts';
import {
  AGENT_ID,
  EXPECTED_TOOLS,
  exportDocument,
  FakePort,
  RUN_ID,
  SCOPE,
  toolsOf,
  VERSION_ID,
  validSpec,
  WORKFLOW_ID,
} from './tools-test-fixtures.ts';

function expectedSideEffect(_name: string): 'read' | 'pure' | 'write' {
  return 'write';
}

describe('workflows pack catalog and schemas', () => {
  test('registers exactly the 4 workflow tools in group workflows with metadata', () => {
    const port = new FakePort();
    const created = workflowsCapability.create({
      ports: { workflows: port },
      spec: {},
      scope: SCOPE,
    });
    const tools = created.tools ?? [];
    expect(workflowsCapability.name).toBe('workflows');
    expect(tools.map((entry) => entry.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
    expect(workflowsCapability.meta.tools.map((entry) => entry.name).sort()).toEqual(
      [...EXPECTED_TOOLS].sort(),
    );
    for (const entry of tools) {
      expect(entry.group).toBe('workflows');
      expect(entry.description.length).toBeGreaterThan(40);
      expect(entry.sideEffect).toBe(expectedSideEffect(entry.name));
    }
    expect(created.instructions).toContain('workflow-authoring');
  });

  test('workflow tools are classified for the workflow-step sandbox policy', () => {
    expect(WORKFLOW_STEP_TOOL_POLICY.denyPacks).toContain('workflows');
    for (const name of EXPECTED_TOOLS) {
      expect(WORKFLOW_STEP_TOOL_POLICY.denyTools).toContain(name);
    }
  });

  test('contract-derived input schemas accept valid samples and reject invalid shapes', () => {
    const port = new FakePort();
    const tools = new Map(toolsOf(port).map((entry) => [entry.name, entry]));
    const validSamples: Record<string, unknown> = {
      workflow_def: {
        action: 'list',
        query: 'audit',
        tag: 'audit',
        status: 'draft',
        sort: 'name_asc',
        limit: 25,
        offset: 10,
        detail: true,
      },
      workflow_run: { workflowId: WORKFLOW_ID, inputs: { target: 'src' }, idempotencyKey: 'run-1' },
      workflow_run_admin: { action: 'status', runId: RUN_ID },
      workflow_template: {
        action: 'list',
        query: 'audit',
        tag: 'audit',
        sort: 'name_desc',
        limit: 25,
        offset: 0,
        detail: true,
      },
    };
    for (const name of EXPECTED_TOOLS) {
      const tool = tools.get(name);
      expect(tool).toBeDefined();
      const validation = validateToolInput(tool?.input, validSamples[name]);
      expect(validation.ok).toBe(true);
    }
    const defInput = tools.get('workflow_def')?.input;
    for (const sample of [
      { action: 'get', workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      {
        action: 'create',
        name: 'Audit',
        slug: 'audit',
        description: 'desc',
        tags: ['audit'],
        spec: validSpec(),
      },
      { action: 'update', workflowId: WORKFLOW_ID, name: 'Audit 2' },
      { action: 'validate', spec: validSpec() },
      { action: 'publish', workflowId: WORKFLOW_ID, changeNote: 'first' },
      { action: 'archive', workflowId: WORKFLOW_ID, archived: false },
      { action: 'export', workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      { action: 'import', document: exportDocument(), agentMapping: { [AGENT_ID]: AGENT_ID } },
    ]) {
      expect(validateToolInput(defInput, sample).ok).toBe(true);
    }
    expect(validateToolInput(defInput, { action: 'create', name: 'Audit' }).ok).toBe(true);
    expect(
      validateToolInput(defInput, {
        action: 'create',
        name: 'Audit',
        spec: 'not an object',
      }).ok,
    ).toBe(false);
    expect(defInput).not.toHaveProperty('oneOf');
    expect(defInput).not.toHaveProperty('anyOf');
    expect(JSON.stringify(defInput)).not.toContain('"oneOf"');
    expect(JSON.stringify(defInput)).not.toContain('"anyOf"');
    expect(validateToolInput(defInput, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(defInput, {}).ok).toBe(false);
    const defTool = tools.get('workflow_def');
    expect(defTool?.operations).toBeUndefined();
    expect(defTool?.operationsFor).toBeUndefined();
    for (const action of ['create', 'update', 'publish', 'archive', 'import']) {
      expect(defTool?.sideEffectFor?.({ action })).toBe('write');
    }
    expect(defTool?.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(defTool?.sideEffectFor?.({ action: 'get' })).toBe('read');
    expect(defTool?.sideEffectFor?.({ action: 'export' })).toBe('read');
    expect(defTool?.sideEffectFor?.({ action: 'validate' })).toBe('pure');
    expect(defTool?.sideEffectFor?.({ action: 'bogus' })).toBe('read');
    expect(
      validateToolInput(tools.get('workflow_run')?.input, {
        workflowId: WORKFLOW_ID,
        origin: 'ui',
      }).ok,
    ).toBe(false);
    const adminInput = tools.get('workflow_run_admin')?.input;
    for (const sample of [
      { action: 'status', runId: RUN_ID, include: ['run', 'steps'], stepOffset: 0, stepLimit: 10 },
      { action: 'events', runId: RUN_ID, fromSeq: 0, limit: 50 },
      { action: 'pause', runId: RUN_ID, reason: 'user asked' },
      {
        action: 'retry',
        runId: RUN_ID,
        stepPathKey: 'root/agent:verify',
        input: { retry: true },
        idempotencyKey: 'retry-1',
      },
      {
        action: 'step_retry',
        runId: RUN_ID,
        stepPathKey: 'root/agent:verify',
        idempotencyKey: 'retry-1',
        restart: true,
      },
    ]) {
      expect(validateToolInput(adminInput, sample).ok).toBe(true);
    }
    expect(validateToolInput(adminInput, { action: 'explode', runId: RUN_ID }).ok).toBe(false);
    expect(validateToolInput(adminInput, { action: 'control', runId: RUN_ID }).ok).toBe(false);
    expect(
      validateToolInput(adminInput, { action: 'pause', runId: RUN_ID, controlAction: 'pause' }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tools.get('workflow_def')?.input, { action: 'list', compact: true }).ok,
    ).toBe(false);
    expect(validateToolInput(adminInput, { action: 'status', runId: RUN_ID, bogus: 1 }).ok).toBe(
      false,
    );
    expect(validateToolInput(adminInput, { action: 'events', runId: RUN_ID, bogus: 1 }).ok).toBe(
      false,
    );
  });
});
