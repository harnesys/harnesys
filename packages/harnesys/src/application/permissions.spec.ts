import { describe, expect, test } from 'bun:test';
import type { ToolDefinition } from '../ports/tools.ts';
import {
  childPermissions,
  defaultGateForTool,
  effectiveToolPolicyGate,
  intersectPermissions,
  resolvePermissions,
  toolActionPolicyOf,
  validateToolPolicyMap,
} from './permissions.ts';

function toolOf(extra: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    name: 'probe',
    description: 'probe',
    input: { type: 'object', properties: {} },
    execute: () => 'ok',
    ...extra,
  };
}

const ACTION_TOOL = toolOf({
  name: 'probe',
  operations: ['fs.write'],
  operationsFor: (input) => {
    const action = (input as { action?: unknown } | undefined)?.action;
    if (action === 'list') {
      return ['read'];
    }
    if (action === 'delete') {
      return ['fs.write'];
    }
    return [];
  },
  sideEffect: 'write',
  sideEffectFor: (input) => {
    const action = (input as { action?: unknown } | undefined)?.action;
    return action === 'list' ? 'read' : 'write';
  },
  input: {
    type: 'object',
    properties: { action: { type: 'string', enum: ['list', 'delete'] } },
    required: ['action'],
  },
});

describe('defaultGateForTool', () => {
  test('derives operation defaults: read ops allow, write/process/unknown ask', () => {
    expect(defaultGateForTool(toolOf({ operations: ['fs.read'] }))).toBe('allow');
    expect(defaultGateForTool(toolOf({ operations: ['read'] }))).toBe('allow');
    expect(defaultGateForTool(toolOf({ operations: ['fs.write'] }))).toBe('ask');
    expect(defaultGateForTool(toolOf({ operations: ['process'] }))).toBe('ask');
    expect(defaultGateForTool(toolOf({ operations: ['mcp_manage'] }))).toBe('ask');
    expect(defaultGateForTool(toolOf({ operations: ['custom_op'] }))).toBe('ask');
    expect(defaultGateForTool(toolOf({ operations: ['fs.read', 'network'] }))).toBe('ask');
  });

  test('derives side-effect defaults when there are no operations', () => {
    expect(defaultGateForTool(toolOf({ sideEffect: 'read' }))).toBe('allow');
    expect(defaultGateForTool(toolOf({ sideEffect: 'pure' }))).toBe('allow');
    expect(defaultGateForTool(toolOf({ sideEffect: 'write' }))).toBe('ask');
    expect(defaultGateForTool(toolOf({ sideEffect: 'destructive' }))).toBe('ask');
    expect(defaultGateForTool(toolOf())).toBe('allow');
  });

  test('derives per-action defaults from resolved operations and side effects', () => {
    expect(defaultGateForTool(ACTION_TOOL, { action: 'list' })).toBe('allow');
    expect(defaultGateForTool(ACTION_TOOL, { action: 'delete' })).toBe('ask');
    expect(
      defaultGateForTool(
        toolOf({
          sideEffect: 'write',
          sideEffectFor: (input) => ((input as { read?: boolean }).read ? 'read' : 'write'),
        }),
        { read: true },
      ),
    ).toBe('allow');
  });
});

describe('effectiveToolPolicyGate', () => {
  test('resolves explicit tool policy for non-action tools and falls back to default', () => {
    const shell = toolOf({ name: 'shell', operations: ['process'] });
    expect(effectiveToolPolicyGate(shell, {}, { 'tool:shell': 'ask' })).toEqual({
      gate: 'ask',
      key: 'tool:shell',
    });
    expect(effectiveToolPolicyGate(shell, {}, { 'tool:shell': 'allow' })).toEqual({
      gate: 'allow',
      key: 'tool:shell',
    });
    expect(effectiveToolPolicyGate(shell, {}, {})).toEqual({
      gate: 'ask',
      key: 'tool:shell',
    });
    expect(effectiveToolPolicyGate(toolOf({ name: 'echo' }), {}, undefined)).toEqual({
      gate: 'allow',
      key: 'tool:echo',
    });
  });

  test('action policy overrides tool policy in both directions', () => {
    expect(
      effectiveToolPolicyGate(
        ACTION_TOOL,
        { action: 'list' },
        { 'tool:probe': 'deny', 'tool:probe:list': 'allow' },
      ),
    ).toEqual({ gate: 'allow', key: 'tool:probe:list' });
    expect(
      effectiveToolPolicyGate(
        ACTION_TOOL,
        { action: 'list' },
        { 'tool:probe': 'allow', 'tool:probe:list': 'deny' },
      ),
    ).toEqual({ gate: 'deny', key: 'tool:probe:list' });
  });

  test('falls back from action to tool policy to derived default', () => {
    expect(
      effectiveToolPolicyGate(ACTION_TOOL, { action: 'delete' }, { 'tool:probe': 'allow' }),
    ).toEqual({ gate: 'allow', key: 'tool:probe' });
    expect(effectiveToolPolicyGate(ACTION_TOOL, { action: 'list' }, {})).toEqual({
      gate: 'allow',
      key: 'tool:probe:list',
    });
    expect(effectiveToolPolicyGate(ACTION_TOOL, { action: 'delete' }, {})).toEqual({
      gate: 'ask',
      key: 'tool:probe:delete',
    });
  });

  test('ignores legacy operation keys', () => {
    const shell = toolOf({ name: 'shell', operations: ['process'] });
    expect(effectiveToolPolicyGate(shell, {}, { process: 'allow' })).toEqual({
      gate: 'ask',
      key: 'tool:shell',
    });
  });
});

describe('childPermissions', () => {
  test('a grant cannot lift the default ask when the parent has no policy', () => {
    const out = childPermissions({ grant: { 'tool:shell': 'allow' } });
    expect(out['tool:shell']).toBe('ask');
  });

  test('a grant cannot lift an explicit parent ask gate', () => {
    const out = childPermissions({
      grant: { 'tool:shell': 'allow' },
      parent: { 'tool:shell': 'ask' },
    });
    expect(out['tool:shell']).toBe('ask');
  });

  test('a grant never overrides an explicit parent deny', () => {
    const out = childPermissions({
      grant: { 'tool:shell': 'allow' },
      parent: { 'tool:shell': 'deny' },
    });
    expect(out['tool:shell']).toBe('deny');
  });

  test('a grant applies its gate verbatim where the parent is not deny', () => {
    const out = childPermissions({
      grant: { 'tool:fetch': 'deny' },
      parent: { 'tool:fetch': 'allow' },
    });
    expect(out['tool:fetch']).toBe('deny');
  });

  test('a child inherits an allow gate from the parent', () => {
    const out = childPermissions({ parent: { 'tool:shell': 'allow' } });
    expect(out['tool:shell']).toBe('allow');
  });

  test('a child definition can tighten the parent gate', () => {
    const out = childPermissions({
      childDef: { 'tool:shell': 'deny' },
      parent: { 'tool:shell': 'allow' },
    });
    expect(out['tool:shell']).toBe('deny');
  });

  test('a child definition cannot loosen the parent gate', () => {
    const out = childPermissions({
      childDef: { 'tool:shell': 'allow' },
      parent: { 'tool:shell': 'ask' },
    });
    expect(out['tool:shell']).toBe('ask');
  });

  test('without a grant or parent there are no explicit policies', () => {
    expect(childPermissions({})).toEqual({});
  });

  test('operation keys are ignored while action keys are preserved', () => {
    expect(
      childPermissions({
        parent: { process: 'allow', 'tool:shell': 'allow', 'tool:shell:write': 'deny' },
      }),
    ).toEqual({ 'tool:shell': 'allow', 'tool:shell:write': 'deny' });
  });
});

describe('resolvePermissions and intersectPermissions', () => {
  test('resolvePermissions merges only tool policy keys from call > session > runtime', () => {
    const out = resolvePermissions(
      { process: 'allow', 'tool:shell': 'ask', 'tool:terminal:read': 'allow' },
      { 'tool:shell': 'deny', 'tool:terminal:spawn': 'deny' },
      { 'tool:terminal:read': 'deny', 'tool:fetch': 'allow' },
    );
    expect(out).toEqual({
      'tool:shell': 'ask',
      'tool:terminal:read': 'allow',
      'tool:terminal:spawn': 'deny',
      'tool:fetch': 'allow',
    });
  });

  test('intersectPermissions keeps tool/action keys and drops legacy op keys', () => {
    const out = intersectPermissions(
      { process: 'allow', 'tool:shell': 'allow', 'tool:terminal:read': 'allow' },
      { process: 'deny', 'tool:shell': 'deny', 'tool:terminal:spawn': 'deny' },
    );
    expect(out).toEqual({
      'tool:shell': 'deny',
      'tool:terminal:read': 'allow',
      'tool:terminal:spawn': 'deny',
    });
  });
});

describe('validateToolPolicyMap', () => {
  test('accepts tool and tool-action keys with valid gates', () => {
    expect(validateToolPolicyMap({ 'tool:shell': 'ask', 'tool:shell:write': 'deny' })).toEqual({
      map: { 'tool:shell': 'ask', 'tool:shell:write': 'deny' },
    });
  });

  test('rejects legacy operation keys and invalid gates', () => {
    expect(validateToolPolicyMap({ process: 'allow' })).toMatchObject({
      error: expect.stringContaining('tool:<toolName>'),
    });
    expect(validateToolPolicyMap({ 'tool:shell': 'maybe' })).toEqual({
      error: 'permissions.tool:shell must be allow|ask|deny',
    });
    expect(validateToolPolicyMap('allow')).toMatchObject({
      error: expect.stringContaining('permissions must be an object'),
    });
  });
});

describe('toolActionPolicyOf', () => {
  test('resolves dynamic action keys without declared actions', () => {
    const permissions = {
      'tool:automation_action:status': 'ask' as const,
      'tool:automation_action:rotate_secret': 'deny' as const,
    };
    expect(toolActionPolicyOf(permissions, 'automation_action', 'rotate_secret')).toEqual({
      key: 'tool:automation_action:rotate_secret',
      gate: 'deny',
    });
    expect(toolActionPolicyOf(permissions, 'automation_action', 'status')).toEqual({
      key: 'tool:automation_action:status',
      gate: 'ask',
    });
    expect(toolActionPolicyOf(permissions, 'automation_action', 'test')).toBeUndefined();
  });
});
