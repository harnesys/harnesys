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
    const done = await runSingleToolCall(CALL, ctx({ sandbox: true }), 0);
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toContain('no interactive user here');
  });
});

describe('tool failure details', () => {
  test('keeps domain error details after the message', async () => {
    const failing: ToolDefinition = {
      name: 'failing',
      description: 'throws a domain error',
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
