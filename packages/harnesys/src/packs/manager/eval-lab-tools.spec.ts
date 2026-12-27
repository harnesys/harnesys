import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../../application/permissions.ts';
import { createEvalLabTools } from './create-eval-lab-tools.ts';
import { EVAL_LAB_TOOL_DESCRIPTIONS } from './eval-lab-tool-descriptions.ts';
import {
  ctx,
  fakePort,
  type RecordedCall,
  scope,
  toolMap,
} from './eval-lab-tools.test-fixtures.ts';

const RESOURCE_TOOLS: Array<{
  name: string;
  actions: readonly string[];
  reads: readonly string[];
}> = [
  { name: 'eval_preset', actions: ['list', 'get', 'fork'], reads: ['list', 'get'] },
  {
    name: 'eval_suite',
    actions: ['list', 'get', 'create', 'create_version', 'import', 'export'],
    reads: ['list', 'get', 'export'],
  },
  {
    name: 'eval_variant',
    actions: ['list', 'get', 'diff', 'create', 'promote', 'compare'],
    reads: ['list', 'get', 'diff', 'compare'],
  },
  {
    name: 'eval_experiment',
    actions: [
      'create',
      'start',
      'rerun',
      'run_participant',
      'cancel',
      'cancel_participant',
      'get',
      'list',
      'wait',
    ],
    reads: ['get', 'list', 'wait'],
  },
  { name: 'eval_participant', actions: ['add', 'update', 'remove'], reads: [] },
  {
    name: 'eval_trial',
    actions: ['retry', 'trace', 'grade', 'set_verdict'],
    reads: ['trace'],
  },
  { name: 'eval_runner', actions: ['list', 'models'], reads: ['list', 'models'] },
];

describe('eval lab tools', () => {
  test('registers the seven resource tools in the manager group', () => {
    const tools = createEvalLabTools(fakePort(), () => scope);
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      EVAL_LAB_TOOL_DESCRIPTIONS.map((entry) => entry.name).sort(),
    );
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      RESOURCE_TOOLS.map((entry) => entry.name).sort(),
    );
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length);
    for (const tool of tools) {
      expect(tool.group).toBe('manager');
      expect(tool.description.trim().length).toBeGreaterThan(0);
      expect(tool.input.type).toBe('object');
      expect(tool.input.required).toContain('action');
    }
  });

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one assertion helper checks action enum, reads, gates and side effects
  function expectResourceMetadata(resource: (typeof RESOURCE_TOOLS)[number]): void {
    const tool = toolMap(fakePort()).get(resource.name);
    if (tool === undefined) {
      throw new Error(`missing tool ${resource.name}`);
    }
    const actionSchema = (tool.input.properties as Record<string, { enum?: string[] }>)?.action;
    expect(actionSchema?.enum).toEqual([...resource.actions]);
    expect(tool.operations).toBeUndefined();
    expect(tool.operationsFor).toBeUndefined();
    expect(tool.sideEffect).toBe(
      resource.reads.length === resource.actions.length ? 'read' : 'write',
    );
    if (tool.sideEffect === 'read') {
      expect(tool.sideEffectFor).toBeUndefined();
    }
    for (const action of resource.actions) {
      const read = resource.reads.includes(action);
      expect(defaultGateForTool(tool, { action })).toBe(read ? 'allow' : 'ask');
      if (tool.sideEffect === 'write') {
        expect(tool.sideEffectFor?.({ action })).toBe(read ? 'read' : 'write');
      }
    }
  }

  test('flat schemas expose action enums with per-action side effects and gates', () => {
    for (const resource of RESOURCE_TOOLS) {
      expectResourceMetadata(resource);
    }
  });

  test('unknown actions return an error naming all valid actions and call no port method', async () => {
    for (const resource of RESOURCE_TOOLS) {
      const calls: RecordedCall[] = [];
      const tool = toolMap(fakePort({ calls })).get(resource.name);
      const result = (await tool?.execute({ action: 'bogus' }, ctx)) as { error?: string };
      expect(result.error).toContain('unknown action: "bogus"');
      expect(result.error).toContain(resource.actions.join(', '));
      expect(calls).toEqual([]);
    }
  });

  test('eval_experiment create rejects missing variants and participants', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const missing = await byName
      .get('eval_experiment')
      ?.execute({ action: 'create', title: 'Empty', suite: { presetKey: 'code-fix' } }, ctx);
    expect(missing).toEqual({
      error:
        'title, suite and at least one variant or participant are required for eval_experiment action "create"',
    });
    expect(calls).toEqual([]);
  });

  test('participant and experiment actions require their ids', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const missing = await byName
      .get('eval_experiment')
      ?.execute({ action: 'run_participant', benchId: 'bench-1' }, ctx);
    expect(missing).toEqual({
      error: 'benchId and participantId are required for eval_experiment action "run_participant"',
    });
    const missingAdd = await byName
      .get('eval_participant')
      ?.execute({ action: 'add', benchId: 'bench-1' }, ctx);
    expect(missingAdd).toEqual({
      error: 'benchId and target are required for eval_participant action "add"',
    });
    const badKind = await byName.get('eval_participant')?.execute(
      {
        action: 'add',
        benchId: 'bench-1',
        target: { kind: 'existing', agentId: 'agent-1' },
      },
      ctx,
    );
    expect(badKind).toEqual({
      error:
        'target.kind "existing" is not valid for eval_participant action "add"; use one of: agent, variant, external.',
    });
    expect(calls).toEqual([]);
  });

  test('eval_variant promote is approval-gated and requires confirm', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const variant = byName.get('eval_variant');
    expect(variant?.sideEffectFor?.(undefined)).toBe('write');
    expect(
      variant?.gate?.(
        {
          action: 'promote',
          variantId: 'v-1',
          target: { kind: 'existing', agentId: 'a-1' },
          confirm: true,
        },
        { cwd: '/tmp' },
      ),
    ).toEqual({ decision: 'ask' });
    expect(variant?.gate?.({ action: 'get', variantId: 'v-1' }, { cwd: '/tmp' })).toBeUndefined();
    const unconfirmed = await variant?.execute(
      {
        action: 'promote',
        variantId: 'v-1',
        target: { kind: 'existing', agentId: 'a-1' },
        confirm: false,
      },
      ctx,
    );
    expect(unconfirmed).toEqual({
      error: 'confirm must be true for eval_variant action "promote"',
    });
    expect(calls).toEqual([]);
    const promoted = await variant?.execute(
      {
        action: 'promote',
        variantId: 'v-1',
        target: { kind: 'existing', agentId: 'a-1' },
        confirm: true,
      },
      ctx,
    );
    expect(promoted).toEqual({ ok: true, method: 'promoteVariant' });
    expect(calls).toEqual([
      {
        method: 'promoteVariant',
        args: [
          scope,
          {
            variantId: 'v-1',
            target: { kind: 'existing', agentId: 'a-1' },
            confirm: true,
          },
        ],
      },
    ]);
  });

  test('port errors become { error: message } results', async () => {
    const byName = toolMap(
      fakePort({
        result: () => {
          throw new Error('runner unavailable');
        },
      }),
    );
    const runners = await byName.get('eval_runner')?.execute({ action: 'list' }, ctx);
    const detail = await byName
      .get('eval_experiment')
      ?.execute({ action: 'get', benchId: 'bench-1' }, ctx);
    expect(runners).toEqual({ error: 'runner unavailable' });
    expect(detail).toEqual({ error: 'runner unavailable' });
  });
});
