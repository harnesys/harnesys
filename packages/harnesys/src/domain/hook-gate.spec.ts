import { describe, expect, test } from 'bun:test';
import type { AgentHook } from '@harnesys/contracts';
import {
  hookGateStatus,
  hookIdOf,
  hookRequiredPolicyKey,
  resolveHookBindings,
} from './hook-gate.ts';

function hook(overrides: Partial<AgentHook> = {}): AgentHook {
  return {
    id: 'hook-1',
    event: 'PreToolUse',
    handler: { type: 'command', command: 'echo hi' },
    ...overrides,
  };
}

describe('hookRequiredPolicyKey', () => {
  test('maps handler types to representative tool policy keys', () => {
    expect(hookRequiredPolicyKey('command')).toBe('tool:shell');
    expect(hookRequiredPolicyKey('http')).toBe('tool:fetch');
    expect(hookRequiredPolicyKey('mcp_tool')).toBe('tool:mcp');
    expect(hookRequiredPolicyKey('agent')).toBe('tool:agents_spawn');
    expect(hookRequiredPolicyKey('prompt')).toBeUndefined();
  });
});

describe('hookGateStatus', () => {
  test('prompt hooks are always granted', () => {
    const status = hookGateStatus({ type: 'prompt', prompt: 'x' }, { 'tool:shell': 'deny' });
    expect(status.status).toBe('granted');
  });

  test('command hook needs tool:shell allow', () => {
    expect(
      hookGateStatus({ type: 'command', command: 'x' }, { 'tool:shell': 'allow' }).status,
    ).toBe('granted');
    const denied = hookGateStatus({ type: 'command', command: 'x' }, { 'tool:shell': 'ask' });
    expect(denied.status).toBe('denied');
    expect(denied.permission).toBe('tool:shell');
    expect(denied.reason).toContain('tool:shell');
  });

  test('legacy operation keys no longer grant hook handlers', () => {
    const denied = hookGateStatus({ type: 'command', command: 'x' }, { process: 'allow' });
    expect(denied.status).toBe('denied');
    expect(denied.reason).toContain('tool:shell');
  });

  test('missing policy is treated as ask', () => {
    const status = hookGateStatus({ type: 'http', url: 'https://example.com' }, undefined);
    expect(status.status).toBe('denied');
    expect(status.reason).toContain('tool:fetch');
  });
});

describe('resolveHookBindings', () => {
  test('binds allowed hooks and drops denied ones', () => {
    const result = resolveHookBindings(
      [
        hook({ id: 'a', handler: { type: 'command', command: 'x' } }),
        hook({ id: 'b', handler: { type: 'http', url: 'https://example.com' } }),
      ],
      {
        agentId: 'agent-1',
        root: '/tmp',
        permissions: { 'tool:shell': 'allow', 'tool:fetch': 'deny' },
      },
    );
    expect(result.bindings.map((binding) => binding.id)).toEqual(['a']);
    expect(result.dropped).toHaveLength(1);
    expect(result.dropped[0]?.hookId).toBe('b');
    expect(result.dropped[0]?.reason).toContain('tool:fetch');
  });

  test('disabled hooks are dropped with a reason', () => {
    const result = resolveHookBindings([hook({ enabled: false })], {
      agentId: 'agent-1',
      root: '/tmp',
      permissions: { 'tool:shell': 'allow' },
    });
    expect(result.bindings).toHaveLength(0);
    expect(result.dropped[0]?.reason).toBe('disabled');
  });

  test('bindings carry origin, root vars and matcher', () => {
    const result = resolveHookBindings([hook({ matcher: 'Bash' })], {
      agentId: 'agent-1',
      root: '/tmp',
      permissions: { 'tool:shell': 'allow' },
    });
    const binding = result.bindings[0];
    expect(binding?.origin).toBe('agent');
    expect(binding?.matcher).toBe('Bash');
    expect(binding?.vars.pluginRoot).toBe('/tmp');
  });
});

describe('hookIdOf', () => {
  test('uses the hook id when present', () => {
    expect(hookIdOf(hook({ id: 'x' }), 'agent-1', 3)).toBe('x');
  });

  test('falls back to agent, event and index', () => {
    expect(hookIdOf(hook({ id: undefined }), 'agent-1', 3)).toBe('agent-1:PreToolUse:3');
  });
});
