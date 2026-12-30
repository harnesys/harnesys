import { describe, expect, test } from 'bun:test';
import { AskUserInterrupt } from '../domain/errors.ts';
import type { AutoModePort } from '../ports/auto-mode.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { runSingleToolCall } from './tool-approve.ts';
import type { ToolCallContext } from './tool-call.ts';
import { applyPermissionGate, isPermissionGateDone } from './tool-permission.ts';

let executes = 0;
const TOOL: ToolDefinition = {
  name: 'probe',
  description: 'probe',
  input: { type: 'object', properties: {} },
  sideEffect: 'write',
  execute: () => {
    executes += 1;
    return 'done';
  },
};
const CALL = { id: 'call-1', name: 'probe', args: { path: '/w/file.txt' } };

function port(verdict: 'allow' | 'ask' | 'deny', reason?: string): AutoModePort {
  return {
    assess: async () => ({ verdict, ...(reason === undefined ? {} : { reason }) }),
  };
}

function ctx(autoMode: AutoModePort): ToolCallContext {
  return {
    state: {},
    output: undefined,
    paths: { cwd: '/w', allow: [] },
    toolRegistry: new Map([[TOOL.name, TOOL]]),
    signal: new AbortController().signal,
    runId: 'run-1',
    nodeId: 'node-1',
    nodeExecutionId: 'exec-1',
    sessionId: 'session-1',
    clientId: undefined,
    autoMode,
  } as ToolCallContext;
}

function gateCtx(autoMode: AutoModePort) {
  return {
    nodeExecutionId: 'run-1:act:0',
    state: {},
    nodeId: 'act',
    agentId: 'agent-1',
    autoMode,
  };
}

describe('auto mode permission classifier', () => {
  test('allow approves the call and adds an approval note without parking', async () => {
    const outcome = await applyPermissionGate({
      call: CALL,
      ctx: gateCtx(port('allow', 'routine write')),
      idx: 0,
      operation: 'tool:probe',
    });
    expect(isPermissionGateDone(outcome)).toBe(false);
    if (!isPermissionGateDone(outcome)) {
      expect(outcome.approvalNote).toBe('approved by auto mode: routine write');
    }
  });

  test('allow lets the tool run through the full single-call path', async () => {
    executes = 0;
    const done = await runSingleToolCall(CALL, ctx(port('allow')), 0);
    expect(done.result.result).toBe('done');
    expect(executes).toBe(1);
  });

  test('deny blocks the call with a visible error and does not execute', async () => {
    executes = 0;
    const done = await runSingleToolCall(CALL, ctx(port('deny', 'deletes data')), 0);
    expect(executes).toBe(0);
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toContain('blocked by auto mode: deletes data');
  });

  test('ask falls through to the normal user approval prompt', async () => {
    const promise = applyPermissionGate({
      call: CALL,
      ctx: gateCtx(port('ask')),
      idx: 0,
      operation: 'tool:probe',
    });
    await expect(promise).rejects.toBeInstanceOf(AskUserInterrupt);
  });

  test('classifier errors fail closed and ask the user', async () => {
    const broken: AutoModePort = {
      assess: async () => {
        throw new Error('provider down');
      },
    };
    const promise = applyPermissionGate({
      call: CALL,
      ctx: gateCtx(broken),
      idx: 0,
      operation: 'tool:probe',
    });
    await expect(promise).rejects.toBeInstanceOf(AskUserInterrupt);
  });
});
