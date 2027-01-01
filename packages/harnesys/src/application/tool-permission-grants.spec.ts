import { describe, expect, test } from 'bun:test';
import { AskUserInterrupt } from '../domain/errors.ts';
import { PermissionGrantsPort } from '../ports/permission-grants-port.ts';
import { applyPermissionGate, type PermissionGateContext } from './tool-permission.ts';

class FixedGrants extends PermissionGrantsPort {
  constructor(private readonly allowed: boolean) {
    super();
  }

  override async granted(): Promise<boolean> {
    return this.allowed;
  }
}

const call = { name: 'browser', args: {}, id: 'call-1' };

function ctxOf(grants?: PermissionGrantsPort): PermissionGateContext {
  return {
    nodeExecutionId: 'act:0',
    state: {},
    nodeId: 'act',
    agentId: 'agent-1',
    ...(grants !== undefined ? { permissionGrants: grants } : {}),
  };
}

describe('applyPermissionGate durable grants', () => {
  test('durable grant short-circuits the ask', async () => {
    await applyPermissionGate({
      call,
      ctx: ctxOf(new FixedGrants(true)),
      idx: 0,
      operation: 'network',
    });
  });

  test('without a grant the gate parks the call', async () => {
    expect(
      applyPermissionGate({
        call,
        ctx: ctxOf(new FixedGrants(false)),
        idx: 0,
        operation: 'network',
      }),
    ).rejects.toThrow(AskUserInterrupt);
  });

  test('no port keeps the ask behavior', () => {
    expect(() => applyPermissionGate({ call, ctx: ctxOf(), idx: 0, operation: 'network' })).toThrow(
      AskUserInterrupt,
    );
  });

  test('a path-scoped ask ignores an operation grant', () => {
    expect(() =>
      applyPermissionGate({
        call,
        ctx: ctxOf(new FixedGrants(true)),
        idx: 0,
        operation: undefined,
        subject: { file: { path: '/w/.env', action: 'read' } },
      }),
    ).toThrow(AskUserInterrupt);
  });

  test('an explicit always approval reports the note even when the rule is already persisted', async () => {
    const outcome = await applyPermissionGate({
      call,
      ctx: {
        ...ctxOf(new FixedGrants(true)),
        nodeExecutionId: 'run-1:act:0',
        resumePayload: { approved: true, scope: 'always' },
        resumeInterruptId: 'perm/run-1:act:0/0',
      },
      idx: 0,
      operation: 'tool:issue_board:delete',
    });
    expect(outcome).toEqual({
      approvalNote: 'approved by user: tool:issue_board:delete · scope: always',
    });
  });

  test('a run-scoped file approval covers that path for the rest of the run', async () => {
    const state: Record<string, unknown> = {};
    const subject = { file: { path: '/w/.env', action: 'read' as const } };
    await applyPermissionGate({
      call,
      ctx: {
        ...ctxOf(),
        nodeExecutionId: 'run-1:act:0',
        state,
        resumePayload: { approved: true, scope: 'run' },
        resumeInterruptId: 'perm/run-1:act:0/0',
      },
      idx: 0,
      operation: undefined,
      subject,
    });
    await expect(
      applyPermissionGate({
        call: { name: 'read_file', args: {}, id: 'call-2' },
        ctx: { ...ctxOf(), nodeExecutionId: 'run-1:act:1', state },
        idx: 1,
        operation: undefined,
        subject,
      }),
    ).resolves.toEqual({});
    await expect(
      applyPermissionGate({
        call: { name: 'read_file', args: {}, id: 'call-3' },
        ctx: { ...ctxOf(), nodeExecutionId: 'run-1:act:2', state },
        idx: 2,
        operation: undefined,
        subject: { file: { path: '/w/.env.local', action: 'read' } },
      }),
    ).rejects.toThrow(AskUserInterrupt);
  });
});
