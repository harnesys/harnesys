import { describe, expect, test } from 'bun:test';
import {
  setToolActionPolicy,
  setToolPolicy,
  toolActionInfosOf,
  toolActionPolicyRows,
  toolActionsOf,
  toolEffectiveGate,
  toolHasDynamicAction,
  toolPolicyState,
} from './agent-tool-actions';

describe('tool action metadata', () => {
  test('uses catalog action default gates and falls back to the schema enum', () => {
    expect(
      toolActionsOf({
        inputSchema: { type: 'object', properties: { action: { enum: ['list', 'get'] } } },
      }),
    ).toEqual([{ name: 'list' }, { name: 'get' }]);
    expect(
      toolActionsOf({
        inputSchema: { type: 'object', properties: { action: { enum: ['list'] } } },
        actions: [
          { name: 'list', defaultGate: 'ask' },
          { name: 'get', defaultGate: 'deny' },
        ],
      }),
    ).toEqual([
      { name: 'list', defaultGate: 'ask' },
      { name: 'get', defaultGate: 'deny' },
    ]);
    expect(toolActionsOf({})).toEqual([]);
  });

  test('tool policy metadata includes tool default gates for tools without actions', () => {
    const infos = toolActionInfosOf([
      { name: 'shell', defaultGate: 'ask' },
      {
        name: 'terminal',
        defaultGate: 'ask',
        actions: [
          { name: 'read', defaultGate: 'allow' },
          { name: 'spawn', defaultGate: 'ask' },
        ],
      },
      { name: 'fetch' },
    ]);
    expect(infos.get('shell')).toEqual({
      actions: [],
      dynamicActions: false,
      defaultGate: 'ask',
    });
    expect(infos.get('terminal')?.actions).toEqual([
      { name: 'read', defaultGate: 'allow' },
      { name: 'spawn', defaultGate: 'ask' },
    ]);
    expect(infos.get('fetch')?.defaultGate).toBe('allow');
  });

  test('marks free-form action schemas as dynamic', () => {
    expect(
      toolHasDynamicAction({
        inputSchema: {
          type: 'object',
          properties: { action: { type: 'string', minLength: 1 } },
        },
      }),
    ).toBe(true);
    expect(
      toolHasDynamicAction({
        inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['list'] } } },
      }),
    ).toBe(false);
    expect(toolHasDynamicAction({})).toBe(false);
  });
});

describe('tool and action policies', () => {
  test('tool effective gate prefers the explicit tool key over the catalog default', () => {
    expect(toolEffectiveGate({ toolName: 'shell', permissions: {} })).toBe('allow');
    expect(toolEffectiveGate({ toolName: 'shell', permissions: {}, defaultGate: 'ask' })).toBe(
      'ask',
    );
    expect(
      toolEffectiveGate({
        toolName: 'shell',
        permissions: { 'tool:shell': 'deny' },
        defaultGate: 'ask',
      }),
    ).toBe('deny');
    expect(toolPolicyState({ toolName: 'shell', permissions: {}, defaultGate: 'ask' })).toEqual({
      policyKey: 'tool:shell',
      explicit: undefined,
      effective: 'ask',
      derived: true,
    });
    expect(
      toolPolicyState({
        toolName: 'shell',
        permissions: { 'tool:shell': 'allow' },
        defaultGate: 'deny',
      }),
    ).toEqual({
      policyKey: 'tool:shell',
      explicit: 'allow',
      effective: 'allow',
      derived: false,
    });
  });

  test('action rows resolve action policy, tool policy, action default, tool default, allow', () => {
    const rows = toolActionPolicyRows({
      toolName: 'terminal',
      defaultGate: 'ask',
      actions: [
        { name: 'read', defaultGate: 'allow' },
        { name: 'spawn', defaultGate: 'ask' },
        { name: 'kill' },
      ],
      permissions: { 'tool:terminal': 'deny', 'tool:terminal:read': 'allow' },
    });
    expect(rows).toEqual([
      {
        name: 'read',
        policyKey: 'tool:terminal:read',
        explicit: 'allow',
        effective: 'allow',
        derived: false,
      },
      {
        name: 'spawn',
        policyKey: 'tool:terminal:spawn',
        explicit: undefined,
        effective: 'deny',
        derived: true,
      },
      {
        name: 'kill',
        policyKey: 'tool:terminal:kill',
        explicit: undefined,
        effective: 'deny',
        derived: true,
      },
    ]);
    const defaults = toolActionPolicyRows({
      toolName: 'terminal',
      defaultGate: 'ask',
      actions: [
        { name: 'read', defaultGate: 'allow' },
        { name: 'spawn', defaultGate: 'ask' },
      ],
      permissions: {},
    });
    expect(defaults.map((row) => row.effective)).toEqual(['allow', 'ask']);
    const fallback = toolActionPolicyRows({
      toolName: 'mystery',
      actions: [{ name: 'run' }],
      permissions: {},
    });
    expect(fallback[0]?.effective).toBe('allow');
    const toolDefault = toolActionPolicyRows({
      toolName: 'mystery',
      defaultGate: 'deny',
      actions: [{ name: 'run' }],
      permissions: {},
    });
    expect(toolDefault[0]?.effective).toBe('deny');
  });

  test('dynamic action rows come only from explicit permission keys for that tool', () => {
    const rows = toolActionPolicyRows({
      toolName: 'automation_action',
      actions: [],
      permissions: {
        process: 'ask',
        'tool:automation_action': 'deny',
        'tool:automation_action:status': 'allow',
        'tool:automation_action:rotate_secret': 'deny',
        'tool:other:test': 'allow',
      },
      dynamic: true,
    });
    expect(rows).toEqual([
      {
        name: 'rotate_secret',
        policyKey: 'tool:automation_action:rotate_secret',
        explicit: 'deny',
        effective: 'deny',
        derived: false,
      },
      {
        name: 'status',
        policyKey: 'tool:automation_action:status',
        explicit: 'allow',
        effective: 'allow',
        derived: false,
      },
    ]);
    expect(
      toolActionPolicyRows({
        toolName: 'automation_action',
        actions: [],
        permissions: { 'tool:automation_action:status': 'allow' },
      }),
    ).toEqual([]);
  });

  test('adding a dynamic action writes an explicit ask key', () => {
    const next = setToolActionPolicy({}, 'automation_action', 'status', 'ask');
    expect(next).toEqual({ 'tool:automation_action:status': 'ask' });
    expect(
      toolActionPolicyRows({
        toolName: 'automation_action',
        actions: [],
        permissions: next,
        dynamic: true,
      })[0]?.effective,
    ).toBe('ask');
  });

  test('setting tool and action policies writes namespaced keys and drops legacy ops', () => {
    expect(setToolPolicy({ process: 'allow' }, 'shell', 'deny')).toEqual({
      'tool:shell': 'deny',
    });
    expect(setToolPolicy({ 'tool:fetch': 'ask' }, 'shell', 'allow')).toEqual({
      'tool:fetch': 'ask',
      'tool:shell': 'allow',
    });
    expect(setToolActionPolicy({ process: 'allow' }, 'terminal', 'read', 'deny')).toEqual({
      'tool:terminal:read': 'deny',
    });
    expect(setToolActionPolicy(null, 'terminal', 'list', 'ask')).toEqual({
      'tool:terminal:list': 'ask',
    });
  });
});
