import { describe, expect, test } from 'bun:test';
import { DEFAULT_PERMISSIONS } from '../constants.ts';
import {
  checkPermission,
  childPermissions,
  intersectPermissions,
  resolvePermissionCheck,
  resolvePermissions,
  toolActionPolicyOf,
} from './permissions.ts';

describe('childPermissions', () => {
  test('a grant cannot lift the default ask gate', () => {
    const out = childPermissions({ grant: { 'fs.write': 'allow' } });
    expect(out['fs.write']).toBe('ask');
    expect(out['fs.read']).toBe(DEFAULT_PERMISSIONS['fs.read']);
    expect(out.process).toBe(DEFAULT_PERMISSIONS.process);
  });

  test('a grant cannot lift an explicit parent ask gate', () => {
    const out = childPermissions({
      grant: { process: 'allow' },
      parent: { process: 'ask' },
    });
    expect(out.process).toBe('ask');
  });

  test('a grant never overrides an explicit parent deny', () => {
    const out = childPermissions({
      grant: { 'fs.write': 'allow' },
      parent: { 'fs.write': 'deny' },
    });
    expect(out['fs.write']).toBe('deny');
  });

  test('a grant applies its gate verbatim where the parent is not deny', () => {
    const out = childPermissions({
      grant: { network: 'deny' },
      parent: { network: 'allow' },
    });
    expect(out.network).toBe('deny');
  });

  test('a child inherits an allow gate from the parent', () => {
    const out = childPermissions({ parent: { process: 'allow' } });
    expect(out.process).toBe('allow');
  });

  test('a child definition can tighten the parent gate', () => {
    const out = childPermissions({
      childDef: { process: 'deny' },
      parent: { process: 'allow' },
    });
    expect(out.process).toBe('deny');
  });

  test('a child definition cannot loosen the parent gate', () => {
    const out = childPermissions({
      childDef: { 'fs.write': 'allow' },
      parent: { 'fs.write': 'ask' },
    });
    expect(out['fs.write']).toBe('ask');
  });

  test('without a grant or parent the defaults apply', () => {
    expect(childPermissions({})).toEqual(DEFAULT_PERMISSIONS);
  });

  test('a spawned child whose definition omits fs.read keeps the default allow', () => {
    const out = childPermissions({
      childDef: { 'fs.write': 'allow', process: 'allow', network: 'allow', agents: 'allow' },
      parent: {
        'fs.write': 'allow',
        process: 'allow',
        network: 'allow',
        mcp: 'allow',
        agents: 'allow',
      },
    });
    expect(out['fs.read']).toBe('allow');
    expect(checkPermission(out, ['fs.read'])).toEqual({ allowed: true, gate: 'allow' });
  });

  test('a spawn grant that omits fs.read keeps the default allow', () => {
    const out = childPermissions({
      grant: { 'fs.write': 'allow' },
      childDef: {},
      parent: {},
    });
    expect(out['fs.read']).toBe('allow');
    expect(checkPermission(out, ['fs.read'])).toEqual({ allowed: true, gate: 'allow' });
  });

  test('an explicit fs.read ask or deny still wins over the default', () => {
    expect(childPermissions({ childDef: { 'fs.read': 'ask' } })['fs.read']).toBe('ask');
    expect(childPermissions({ childDef: { 'fs.read': 'deny' } })['fs.read']).toBe('deny');
    expect(childPermissions({ parent: { 'fs.read': 'ask' } })['fs.read']).toBe('ask');
    expect(
      childPermissions({ grant: { 'fs.read': 'allow' }, parent: { 'fs.read': 'deny' } })['fs.read'],
    ).toBe('deny');
  });
});

describe('per-action permission policies', () => {
  test('resolvePermissions keeps explicit action keys from any map layer', () => {
    const out = resolvePermissions(
      ['process'],
      { process: 'ask', 'tool:terminal:read': 'allow' },
      { 'tool:terminal:spawn': 'deny' },
      { 'tool:terminal:read': 'deny' },
    );
    expect(out).toEqual({
      process: 'ask',
      'tool:terminal:read': 'allow',
      'tool:terminal:spawn': 'deny',
    });
  });

  test('intersectPermissions keeps agent action policies that a mode does not name', () => {
    const out = intersectPermissions(
      { process: 'allow', 'tool:terminal:read': 'allow', 'tool:terminal:spawn': 'deny' },
      { process: 'deny' },
    );
    expect(out.process).toBe('deny');
    expect(out['tool:terminal:read']).toBe('allow');
    expect(out['tool:terminal:spawn']).toBe('deny');
  });

  test('toolActionPolicyOf resolves dynamic action keys without declared actions', () => {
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

  test('resolvePermissionCheck applies deny, ask and allow per action without bypassing hard denies', () => {
    expect(
      resolvePermissionCheck({
        permissions: { 'tool:probe:read': 'deny' },
        operations: ['process'],
        actionPolicy: { key: 'tool:probe:read', gate: 'deny' },
      }),
    ).toEqual({ allowed: false, gate: 'deny', operation: 'tool:probe:read' });
    expect(
      resolvePermissionCheck({
        permissions: { 'tool:probe:read': 'ask' },
        operations: ['process'],
        actionPolicy: { key: 'tool:probe:read', gate: 'ask' },
      }),
    ).toEqual({ allowed: false, gate: 'ask', operation: 'tool:probe:read' });
    expect(
      resolvePermissionCheck({
        permissions: { process: 'ask', 'tool:probe:read': 'allow' },
        operations: ['process'],
        actionPolicy: { key: 'tool:probe:read', gate: 'allow' },
      }),
    ).toEqual({ allowed: true, gate: 'allow' });
    expect(
      resolvePermissionCheck({
        permissions: { process: 'deny', 'tool:probe:read': 'allow' },
        operations: ['process'],
        actionPolicy: { key: 'tool:probe:read', gate: 'allow' },
      }),
    ).toEqual({ allowed: false, gate: 'deny', operation: 'process' });
  });
});
