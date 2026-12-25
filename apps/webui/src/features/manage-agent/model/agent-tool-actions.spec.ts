import { describe, expect, test } from 'bun:test';
import {
  derivedActionGate,
  setToolActionPolicy,
  toolActionPolicyRows,
  toolActionsOf,
  toolHasDynamicAction,
} from './agent-tool-actions';

describe('tool action metadata', () => {
  test('uses catalog action operations and falls back to the schema enum', () => {
    expect(
      toolActionsOf({
        inputSchema: { type: 'object', properties: { action: { enum: ['list', 'get'] } } },
      }),
    ).toEqual([{ name: 'list' }, { name: 'get' }]);
    expect(
      toolActionsOf({
        inputSchema: { type: 'object', properties: { action: { enum: ['list'] } } },
        actions: [{ name: 'list', operations: [] }],
      }),
    ).toEqual([{ name: 'list', operations: [] }]);
    expect(toolActionsOf({})).toEqual([]);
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

describe('derived action gates', () => {
  test('combines operations with defaults and current agent permissions', () => {
    expect(derivedActionGate([], {})).toBe('allow');
    expect(derivedActionGate(['fs.write'], {})).toBe('ask');
    expect(derivedActionGate(['fs.write'], { 'fs.write': 'allow' })).toBe('allow');
    expect(derivedActionGate(['fs.read', 'fs.write'], { 'fs.read': 'allow' })).toBe('ask');
    expect(derivedActionGate(['fs.read', 'fs.write'], { 'fs.write': 'deny' })).toBe('deny');
    expect(derivedActionGate(undefined, {})).toBe('allow');
  });

  test('explicit policy wins over the derived gate and marks itself explicit', () => {
    const rows = toolActionPolicyRows({
      toolName: 'terminal',
      actions: [
        { name: 'read', operations: ['process'] },
        { name: 'spawn', operations: ['process'] },
      ],
      permissions: { process: 'ask', 'tool:terminal:read': 'allow' },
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
        effective: 'ask',
        derived: true,
      },
    ]);
  });

  test('dynamic action rows come only from explicit permission keys for that tool', () => {
    const rows = toolActionPolicyRows({
      toolName: 'automation_action',
      actions: [],
      permissions: {
        process: 'ask',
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

  test('setting a policy writes the namespaced key without dropping the rest', () => {
    expect(setToolActionPolicy({ process: 'allow' }, 'terminal', 'read', 'deny')).toEqual({
      process: 'allow',
      'tool:terminal:read': 'deny',
    });
    expect(setToolActionPolicy(null, 'terminal', 'list', 'ask')).toEqual({
      'tool:terminal:list': 'ask',
    });
  });
});
