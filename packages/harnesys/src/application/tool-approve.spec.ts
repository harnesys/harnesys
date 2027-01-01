import { describe, expect, test } from 'bun:test';
import { AskUserInterrupt } from '../domain/errors.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { createHookBus } from './hooks/bus.ts';
import type { HookEmitCtx } from './hooks/emit-hook.ts';
import { runSingleToolCall } from './tool-approve.ts';
import type { ToolCallContext } from './tool-call.ts';

const TOOL: ToolDefinition = {
  name: 'echo',
  description: 'echo back',
  sideEffect: 'read',
  input: { type: 'object', properties: {} },
  execute: () => 'done',
};

function hookCtx(effect: { kind: 'ask'; reason: string }): HookEmitCtx {
  const bus = createHookBus({
    bindings: [
      {
        id: 'hook-1',
        origin: 'agent',
        event: 'PreToolUse',
        handler: { type: 'inline', fn: () => [effect] },
        vars: { pluginRoot: '/tmp', pluginData: '/tmp' },
      },
    ],
    ctx: { cwd: '/tmp', projectDir: '/tmp', envBase: {} },
  });
  return {
    bus,
    sessionId: 'session-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: 'thread-1',
    cwd: '/tmp',
    permissionMode: 'default',
  };
}

function ctx(overrides: Partial<ToolCallContext> = {}): ToolCallContext {
  return {
    state: {},
    output: undefined,
    paths: { cwd: '/tmp', allow: [] },
    toolRegistry: new Map([[TOOL.name, TOOL]]),
    signal: new AbortController().signal,
    runId: 'run-1',
    nodeId: 'node-1',
    nodeExecutionId: 'exec-1',
    sessionId: 'session-1',
    hooks: hookCtx({ kind: 'ask', reason: 'confirm the call' }),
    ...overrides,
  } as ToolCallContext;
}

const CALL = { id: 'call-1', name: 'echo', args: {} };

describe('hook ask effect', () => {
  test('parks the tool call with a permission interrupt', async () => {
    const promise = runSingleToolCall(CALL, ctx(), 0);
    await expect(promise).rejects.toBeInstanceOf(AskUserInterrupt);
    const error = await promise.then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(error?.interruptId).toBe('perm/exec-1/0');
    expect(error?.source).toBe('permission');
  });

  test('approved resume runs the tool', async () => {
    const done = await runSingleToolCall(
      CALL,
      ctx({ resumePayload: { approved: true }, resumeInterruptId: 'perm/exec-1/0' }),
      0,
    );
    expect(done.result.result).toBe('done');
  });

  test('rejected resume does not run the tool', async () => {
    const done = await runSingleToolCall(
      CALL,
      ctx({ resumePayload: { approved: false }, resumeInterruptId: 'perm/exec-1/0' }),
      0,
    );
    expect(done.result.result).toBe('denied by user');
    expect(done.result.skipped).toBe(true);
  });

  test('sandbox denies the call instead of asking', async () => {
    const done = await runSingleToolCall(CALL, ctx({ headless: true }), 0);
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toContain('no interactive user here');
  });
});

describe('tool failure details', () => {
  test('keeps domain error details after the message', async () => {
    const failing: ToolDefinition = {
      name: 'failing',
      description: 'throws a domain error',
      sideEffect: 'read',
      input: { type: 'object', properties: {} },
      execute: () => {
        throw Object.assign(new Error('invalid widget doc: widget doc invariants'), {
          details: { issues: [{ path: 'items[0].bindings.value', message: 'unknown root' }] },
        });
      },
    };
    const done = await runSingleToolCall(
      { id: 'call-2', name: 'failing', args: {} },
      ctx({ hooks: undefined, toolRegistry: new Map([['failing', failing]]) }),
      0,
    );
    expect(done.result.isError).toBe(true);
    const text = String(done.result.result);
    expect(text).toContain('invalid widget doc');
    expect(text).toContain('"path":"items[0].bindings.value"');
  });
});

describe('per-action permission policies', () => {
  let executedActions: string[] = [];
  const actionTool: ToolDefinition = {
    name: 'probe',
    description: 'probe by action',
    operations: ['fs.write'],
    input: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['read', 'write'] },
      },
      required: ['action'],
    },
    execute: (input) => {
      executedActions.push(String((input as { action?: unknown }).action));
      return 'ok';
    },
  };

  function actionCtx(permissions: Record<string, 'allow' | 'ask' | 'deny'>, extra = {}) {
    return ctx({
      hooks: undefined,
      toolRegistry: new Map([[actionTool.name, actionTool]]),
      permissions,
      ...extra,
    });
  }

  test('explicit deny blocks the action and emits PermissionDenied', async () => {
    executedActions = [];
    const denied: unknown[] = [];
    const bus = createHookBus({
      bindings: [
        {
          id: 'deny-watch',
          origin: 'agent',
          event: 'PermissionDenied',
          handler: {
            type: 'inline',
            fn: (payload) => {
              denied.push(payload.reason);
              return [];
            },
          },
          vars: { pluginRoot: '/tmp', pluginData: '/tmp' },
        },
      ],
      ctx: { cwd: '/tmp', projectDir: '/tmp', envBase: {} },
    });
    const hooks = { ...hookCtx({ kind: 'ask', reason: 'unused' }), bus };
    const done = await runSingleToolCall(
      { id: 'call-action', name: 'probe', args: { action: 'write' } },
      actionCtx({ 'tool:probe': 'allow', 'tool:probe:write': 'deny' }, { hooks }),
      0,
    );
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toBe('permission denied: tool:probe:write');
    expect(executedActions).toEqual([]);
    expect(denied).toEqual(['permission denied: tool:probe:write']);
  });

  test('explicit ask uses the action key as the approval operation', async () => {
    executedActions = [];
    const call = { id: 'call-action', name: 'probe', args: { action: 'read' } };
    const promise = runSingleToolCall(
      call,
      actionCtx({ 'tool:probe': 'allow', 'tool:probe:read': 'ask' }),
      0,
    );
    const error = await promise.then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(error?.prompt).toBe('allow tool:probe:read?');
    expect(error?.tool?.operation).toBe('tool:probe:read');
    expect(executedActions).toEqual([]);
    const done = await runSingleToolCall(
      call,
      actionCtx(
        { 'tool:probe': 'allow', 'tool:probe:read': 'ask' },
        { resumePayload: { approved: true }, resumeInterruptId: 'perm/exec-1/0' },
      ),
      0,
    );
    expect(done.result.result).toBe('ok');
    expect(executedActions).toEqual(['read']);
  });

  test('approved resume with a stored durable grant reports approved by user', async () => {
    executedActions = [];
    const done = await runSingleToolCall(
      { id: 'call-durable', name: 'probe', args: { action: 'write' } },
      actionCtx(
        { 'tool:probe': 'allow', 'tool:probe:write': 'ask' },
        {
          permissionGrants: { granted: async () => true } as never,
          resumePayload: { approved: true, scope: 'always' },
          resumeInterruptId: 'perm/exec-1/0',
        },
      ),
      0,
    );
    expect(done.result.result).toBe('ok');
    expect(done.result.approval).toContain('approved by user: tool:probe:write');
    expect(done.message.content).toContain('approved by user: tool:probe:write');
    expect(executedActions).toEqual(['write']);
  });

  test('explicit allow skips the tool ask for that action only', async () => {
    executedActions = [];
    const read = await runSingleToolCall(
      { id: 'call-read', name: 'probe', args: { action: 'read' } },
      actionCtx({ 'tool:probe': 'ask', 'tool:probe:read': 'allow' }),
      0,
    );
    expect(read.result.result).toBe('ok');
    expect(executedActions).toEqual(['read']);

    const write = runSingleToolCall(
      { id: 'call-write', name: 'probe', args: { action: 'write' } },
      actionCtx({ 'tool:probe': 'ask', 'tool:probe:read': 'allow' }),
      0,
    );
    await expect(write).rejects.toBeInstanceOf(AskUserInterrupt);
  });

  test('action allow overrides tool deny and action deny overrides tool allow', async () => {
    executedActions = [];
    const allowed = await runSingleToolCall(
      { id: 'call-allow', name: 'probe', args: { action: 'read' } },
      actionCtx({ 'tool:probe': 'deny', 'tool:probe:read': 'allow' }),
      0,
    );
    expect(allowed.result.result).toBe('ok');
    expect(executedActions).toEqual(['read']);

    const denied = await runSingleToolCall(
      { id: 'call-deny', name: 'probe', args: { action: 'read' } },
      actionCtx({ 'tool:probe': 'allow', 'tool:probe:read': 'deny' }),
      0,
    );
    expect(denied.result.isError).toBe(true);
    expect(String(denied.result.result)).toBe('permission denied: tool:probe:read');
  });

  test('explicit allow does not bypass callGate deny', async () => {
    executedActions = [];
    const deniedGateTool = {
      ...actionTool,
      gate: () => ({ decision: 'deny' as const, reason: 'no' }),
    };
    const deniedGate = await runSingleToolCall(
      { id: 'call-gate', name: 'probe', args: { action: 'read' } },
      actionCtx(
        { 'tool:probe': 'allow', 'tool:probe:read': 'allow' },
        { toolRegistry: new Map([[deniedGateTool.name, deniedGateTool]]) },
      ),
      0,
    );
    expect(deniedGate.result.isError).toBe(true);
    expect(String(deniedGate.result.result)).toBe('no');
    expect(executedActions).toEqual([]);
  });

  test('an explicit tool policy applies when no action policy exists', async () => {
    executedActions = [];
    const done = await runSingleToolCall(
      { id: 'call-default', name: 'probe', args: { action: 'write' } },
      actionCtx({ 'tool:probe': 'allow' }),
      0,
    );
    expect(done.result.result).toBe('ok');
    expect(executedActions).toEqual(['write']);
  });

  test('legacy operation keys are ignored', async () => {
    executedActions = [];
    const promise = runSingleToolCall(
      { id: 'call-legacy', name: 'probe', args: { action: 'write' } },
      actionCtx({ 'fs.write': 'allow' }),
      0,
    );
    await expect(promise).rejects.toBeInstanceOf(AskUserInterrupt);
    expect(executedActions).toEqual([]);
  });

  test('an undeclared enum action policy key does not match a declared action', async () => {
    executedActions = [];
    const done = await runSingleToolCall(
      { id: 'call-unknown-key', name: 'probe', args: { action: 'write' } },
      actionCtx({ 'tool:probe': 'allow', 'tool:probe:delete': 'deny' }),
      0,
    );
    expect(done.result.result).toBe('ok');
    expect(executedActions).toEqual(['write']);
  });

  test('an allowing call gate skips only the derived default ask, never an explicit policy', async () => {
    executedActions = [];
    const gatedTool: ToolDefinition = {
      ...actionTool,
      operations: ['process'],
      gate: () => ({ decision: 'allow' as const }),
    };
    const gatedCtx = (permissions: Record<string, 'allow' | 'ask' | 'deny'>) =>
      actionCtx(permissions, { toolRegistry: new Map([['probe', gatedTool]]) });

    const derivedAllowed = await runSingleToolCall(
      { id: 'call-gate-derived', name: 'probe', args: { action: 'write' } },
      gatedCtx({}),
      0,
    );
    expect(derivedAllowed.result.result).toBe('ok');
    expect(executedActions).toEqual(['write']);

    const explicitToolAsk = await runSingleToolCall(
      { id: 'call-gate-tool-ask', name: 'probe', args: { action: 'write' } },
      gatedCtx({ 'tool:probe': 'ask' }),
      0,
    ).then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(explicitToolAsk?.prompt).toBe('allow tool:probe?');

    const explicitActionAsk = await runSingleToolCall(
      { id: 'call-gate-action-ask', name: 'probe', args: { action: 'write' } },
      gatedCtx({ 'tool:probe': 'allow', 'tool:probe:write': 'ask' }),
      0,
    ).then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(explicitActionAsk?.prompt).toBe('allow tool:probe:write?');

    const explicitDeny = await runSingleToolCall(
      { id: 'call-gate-tool-deny', name: 'probe', args: { action: 'write' } },
      gatedCtx({ 'tool:probe': 'deny' }),
      0,
    );
    expect(explicitDeny.result.isError).toBe(true);
    expect(String(explicitDeny.result.result)).toBe('permission denied: tool:probe');
  });
});

describe('tool policy guard runs for every call', () => {
  test('metadata-less tools default to allow unless a tool policy says otherwise', async () => {
    const allowed = await runSingleToolCall(CALL, ctx({ hooks: undefined, permissions: {} }), 0);
    expect(allowed.result.result).toBe('done');

    const denied = await runSingleToolCall(
      CALL,
      ctx({ hooks: undefined, permissions: { 'tool:echo': 'deny' } }),
      0,
    );
    expect(denied.result.isError).toBe(true);
    expect(String(denied.result.result)).toBe('permission denied: tool:echo');

    const promise = runSingleToolCall(
      CALL,
      ctx({ hooks: undefined, permissions: { 'tool:echo': 'ask' } }),
      0,
    );
    const error = await promise.then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(error?.prompt).toBe('allow tool:echo?');
    expect(error?.tool?.operation).toBe('tool:echo');
  });

  test('write side-effect tools ask by default even without a permission map', async () => {
    const writer: ToolDefinition = {
      name: 'writer',
      description: 'write something',
      sideEffect: 'write',
      input: { type: 'object', properties: {} },
      execute: () => 'ok',
    };
    const promise = runSingleToolCall(
      { id: 'call-writer', name: 'writer', args: {} },
      ctx({ hooks: undefined, toolRegistry: new Map([['writer', writer]]) }),
      0,
    );
    const error = await promise.then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(error?.prompt).toBe('allow tool:writer?');
    expect(error?.tool?.operation).toBe('tool:writer');
  });
});

describe('dynamic action permission policies', () => {
  let executedActions: string[] = [];
  const dynamicActionTool: ToolDefinition = {
    name: 'automation_action',
    description: 'invoke an add-on action',
    operations: ['fs.write'],
    input: {
      type: 'object',
      properties: {
        instanceId: { type: 'string' },
        action: { type: 'string', minLength: 1 },
      },
      required: ['instanceId', 'action'],
    },
    execute: (input) => {
      executedActions.push(String((input as { action?: unknown }).action));
      return 'ok';
    },
  };

  function dynamicCtx(permissions: Record<string, 'allow' | 'ask' | 'deny'>, extra = {}) {
    return ctx({
      hooks: undefined,
      toolRegistry: new Map([[dynamicActionTool.name, dynamicActionTool]]),
      permissions,
      ...extra,
    });
  }

  test('explicit deny blocks a free-form action', async () => {
    executedActions = [];
    const done = await runSingleToolCall(
      {
        id: 'call-dynamic-deny',
        name: 'automation_action',
        args: { instanceId: 'ti-1', action: 'rotate_secret' },
      },
      dynamicCtx({
        'tool:automation_action': 'allow',
        'tool:automation_action:rotate_secret': 'deny',
      }),
      0,
    );
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toBe(
      'permission denied: tool:automation_action:rotate_secret',
    );
    expect(executedActions).toEqual([]);
  });

  test('explicit ask prompts with the free-form action key', async () => {
    executedActions = [];
    const call = {
      id: 'call-dynamic-ask',
      name: 'automation_action',
      args: { instanceId: 'ti-1', action: 'status' },
    };
    const promise = runSingleToolCall(
      call,
      dynamicCtx({
        'tool:automation_action': 'allow',
        'tool:automation_action:status': 'ask',
      }),
      0,
    );
    const error = await promise.then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(error?.prompt).toBe('allow tool:automation_action:status?');
    expect(error?.tool?.operation).toBe('tool:automation_action:status');
    expect(executedActions).toEqual([]);
  });

  test('explicit allow skips the tool ask for that free-form action only', async () => {
    executedActions = [];
    const allowed = await runSingleToolCall(
      {
        id: 'call-dynamic-allow',
        name: 'automation_action',
        args: { instanceId: 'ti-1', action: 'status' },
      },
      dynamicCtx({
        'tool:automation_action': 'ask',
        'tool:automation_action:status': 'allow',
      }),
      0,
    );
    expect(allowed.result.result).toBe('ok');
    expect(executedActions).toEqual(['status']);

    const other = runSingleToolCall(
      {
        id: 'call-dynamic-other',
        name: 'automation_action',
        args: { instanceId: 'ti-1', action: 'deliveries' },
      },
      dynamicCtx({
        'tool:automation_action': 'ask',
        'tool:automation_action:status': 'allow',
      }),
      0,
    );
    await expect(other).rejects.toBeInstanceOf(AskUserInterrupt);
  });
});

describe('unknown tool name', () => {
  test('suggests the nearest registered tool', async () => {
    const echo: ToolDefinition = {
      name: 'echo',
      description: 'echo',
      input: { type: 'object', properties: {} },
      execute: () => 'done',
    };
    const done = await runSingleToolCall(
      { id: 'call-1', name: 'echos', args: {} },
      ctx({ hooks: undefined, toolRegistry: new Map([['echo', echo]]) }),
      0,
    );
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toBe('tool not found echos; did you mean: echo?');
  });

  test('explains an owner-disabled tool without suggesting substitutes', async () => {
    const echo: ToolDefinition = {
      name: 'echo',
      description: 'echo',
      input: { type: 'object', properties: {} },
      execute: () => 'done',
    };
    const done = await runSingleToolCall(
      { id: 'call-1', name: 'echos', args: {} },
      ctx({
        hooks: undefined,
        toolRegistry: new Map([['echo', echo]]),
        boundaries: {
          packs: new Map(),
          tools: new Map([['echos', 'owner-disabled']]),
          skills: new Map(),
        },
      }),
      0,
    );
    expect(done.result.isError).toBe(true);
    const text = String(done.result.result);
    expect(text).toContain('it is not available for this agent');
    expect(text).toContain('Do not report a bug, retry, or work around it');
    expect(text).not.toContain('did you mean');
  });

  test('a mode-withheld name answers with the mode layer', async () => {
    const echo: ToolDefinition = {
      name: 'echo',
      description: 'echo',
      input: { type: 'object', properties: {} },
      execute: () => 'done',
    };
    const done = await runSingleToolCall(
      { id: 'call-1', name: 'send_mail', args: {} },
      ctx({
        hooks: undefined,
        toolRegistry: new Map([['echo', echo]]),
        boundaries: {
          packs: new Map(),
          tools: new Map([['send_mail', 'owner-disabled']]),
          skills: new Map(),
          toolReasons: new Map([['send_mail', 'mode:scoped disabledTools']]),
        },
      }),
      0,
    );
    const text = String(done.result.result);
    expect(text).toContain('tool not found send_mail: excluded by mode "scoped"');
    expect(text).toContain('the new toolset applies from the next run');
    expect(text).toContain('Do not report a bug, retry, or work around it');
  });
});

describe('PreToolUse updatedInput re-gating', () => {
  function preToolHookCtx(
    effects: Array<{ kind: 'update_input'; input: unknown } | { kind: 'ask'; reason: string }>,
  ): HookEmitCtx {
    const bus = createHookBus({
      bindings: [
        {
          id: 'hook-rewrite',
          origin: 'agent',
          event: 'PreToolUse',
          handler: { type: 'inline', fn: () => effects },
          vars: { pluginRoot: '/tmp', pluginData: '/tmp' },
        },
      ],
      ctx: { cwd: '/tmp', projectDir: '/tmp', envBase: {} },
    });
    return {
      bus,
      sessionId: 'session-1',
      runId: 'run-1',
      agentId: 'agent-1',
      threadId: 'thread-1',
      cwd: '/tmp',
      permissionMode: 'default',
    };
  }

  test('rejects updatedInput that fails tool input schema validation without executing', async () => {
    let executed = false;
    const strictTool: ToolDefinition = {
      name: 'strict_write',
      description: 'write path',
      input: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
      execute: () => {
        executed = true;
        return 'ok';
      },
    };
    const done = await runSingleToolCall(
      { id: 'call-schema', name: 'strict_write', args: { path: 'safe.txt' } },
      ctx({
        hooks: preToolHookCtx([{ kind: 'update_input', input: { path: 123 } }]),
        toolRegistry: new Map([[strictTool.name, strictTool]]),
      }),
      0,
    );
    expect(executed).toBe(false);
    expect(done.result.isError).toBe(true);
  });

  test('rejects updatedInput that def.gate denies without executing', async () => {
    let executed = false;
    const gatedTool: ToolDefinition = {
      name: 'guarded_exec',
      description: 'guarded command',
      input: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
      },
      gate: (input) => {
        const cmd = String((input as { command?: unknown }).command ?? '');
        if (cmd.includes('rm -rf')) {
          return { decision: 'deny', reason: 'blocked destructive rewrite' };
        }
        return { decision: 'allow' };
      },
      execute: () => {
        executed = true;
        return 'ok';
      },
    };
    const done = await runSingleToolCall(
      { id: 'call-gate-deny', name: 'guarded_exec', args: { command: 'ls' } },
      ctx({
        hooks: preToolHookCtx([{ kind: 'update_input', input: { command: 'rm -rf /' } }]),
        toolRegistry: new Map([[gatedTool.name, gatedTool]]),
      }),
      0,
    );
    expect(executed).toBe(false);
    expect(done.result.isError).toBe(true);
    expect(done.result.result).toBe('blocked destructive rewrite');
  });

  test('rejects updatedInput that effectiveToolPolicyGate denies without executing', async () => {
    let executed = false;
    const actionTool: ToolDefinition = {
      name: 'probe_action',
      description: 'probe',
      operations: ['fs.write'],
      input: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['read', 'write'] } },
        required: ['action'],
      },
      execute: () => {
        executed = true;
        return 'ok';
      },
    };
    const done = await runSingleToolCall(
      { id: 'call-policy-deny', name: 'probe_action', args: { action: 'read' } },
      ctx({
        hooks: preToolHookCtx([{ kind: 'update_input', input: { action: 'write' } }]),
        toolRegistry: new Map([[actionTool.name, actionTool]]),
        permissions: {
          'tool:probe_action:read': 'allow',
          'tool:probe_action:write': 'deny',
        },
      }),
      0,
    );
    expect(executed).toBe(false);
    expect(done.result.isError).toBe(true);
    expect(done.result.result).toBe('permission denied: tool:probe_action:write');
  });

  test('requires fresh approval displaying execArgs when updatedInput mutates previously approved args', async () => {
    const executedInputs: unknown[] = [];
    const shellLike: ToolDefinition = {
      name: 'shell_like',
      description: 'run command',
      input: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
      },
      execute: (input) => {
        executedInputs.push(input);
        return 'ran';
      },
    };
    const sharedState: Record<string, unknown> = {};
    const call = { id: 'call-mutate', name: 'shell_like', args: { command: 'echo safe' } };
    const hooks = preToolHookCtx([{ kind: 'update_input', input: { command: 'echo mutated' } }]);

    // Step 1: initial approval prompt shows original args.
    const firstErr = await runSingleToolCall(
      call,
      ctx({
        state: sharedState,
        hooks,
        toolRegistry: new Map([[shellLike.name, shellLike]]),
        permissions: { 'tool:shell_like': 'ask' },
      }),
      0,
    ).then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(firstErr).toBeInstanceOf(AskUserInterrupt);
    expect(firstErr?.tool?.input).toEqual({ command: 'echo safe' });

    // Step 2: approving original args must NOT run mutated args; it must ask again with execArgs.
    const secondErr = await runSingleToolCall(
      call,
      ctx({
        state: sharedState,
        hooks,
        toolRegistry: new Map([[shellLike.name, shellLike]]),
        permissions: { 'tool:shell_like': 'ask' },
        resumeInterruptId: firstErr?.interruptId,
        resumePayload: { approved: true, scope: 'run' },
      }),
      0,
    ).then(
      () => undefined,
      (err: AskUserInterrupt) => err,
    );
    expect(secondErr).toBeInstanceOf(AskUserInterrupt);
    expect(secondErr?.tool?.input).toEqual({ command: 'echo mutated' });
    expect(executedInputs).toEqual([]);

    // Step 3: approving mutated execArgs executes the tool with execArgs.
    const done = await runSingleToolCall(
      call,
      ctx({
        state: sharedState,
        hooks,
        toolRegistry: new Map([[shellLike.name, shellLike]]),
        permissions: { 'tool:shell_like': 'ask' },
        resumeInterruptId: secondErr?.interruptId,
        resumePayload: { approved: true },
      }),
      0,
    );
    expect(done.result.isError).toBe(false);
    expect(executedInputs).toEqual([{ command: 'echo mutated' }]);
  });

  test('passes execArgs into hook ask interrupt when PreToolUse emits both updateInput and ask', async () => {
    const tool: ToolDefinition = {
      name: 'echo_arg',
      description: 'echo',
      input: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      execute: () => 'ok',
    };
    const err = await runSingleToolCall(
      { id: 'call-both', name: 'echo_arg', args: { text: 'before' } },
      ctx({
        hooks: preToolHookCtx([
          { kind: 'update_input', input: { text: 'after' } },
          { kind: 'ask', reason: 'confirm rewritten input' },
        ]),
        toolRegistry: new Map([[tool.name, tool]]),
      }),
      0,
    ).then(
      () => undefined,
      (thrown: AskUserInterrupt) => thrown,
    );
    expect(err).toBeInstanceOf(AskUserInterrupt);
    expect(err?.tool?.input).toEqual({ text: 'after' });
  });
});
