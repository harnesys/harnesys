import { describe, expect, test } from 'bun:test';
import type { RunClaimer, RunEngine, RuntimeHandle } from 'harnesys';
import { createOrgRuntimeCloser } from './org-runtime-close.ts';

function makeCloserDeps(opts?: { onDelegatedClose?: () => void; whenIdle?: () => Promise<void> }) {
  const calls: string[] = [];
  const runtime: RuntimeHandle = {
    close: async () => {
      calls.push('runtime.close');
    },
  } as never;
  const engine: RunEngine = {
    stop: () => {
      calls.push('engine.stop');
    },
    whenIdle: async () => {
      calls.push('engine.whenIdle');
      await opts?.whenIdle?.();
    },
  } as never;
  const claimer: RunClaimer = {
    stop: () => {
      calls.push('claimer.stop');
    },
    halt: () => {
      calls.push('claimer.halt');
    },
  } as never;
  const delegatedApprovals = {
    close: () => {
      calls.push('delegatedApprovals.close');
      opts?.onDelegatedClose?.();
    },
  };
  return {
    calls,
    closer: createOrgRuntimeCloser({
      runtime,
      engine,
      claimerOf: () => claimer,
      threadSessions: new Map(),
      targetCache: new Map(),
      sessionRequested: new Map(),
      sessionRequestedModes: new Map(),
      delegatedApprovals,
      drainRunEvents: async () => {
        calls.push('drainRunEvents');
      },
    }),
  };
}

describe('createOrgRuntimeCloser', () => {
  test('closes delegatedApprovals during close()', async () => {
    const { calls, closer } = makeCloserDeps();
    await closer.close();
    expect(calls).toEqual([
      'claimer.stop',
      'delegatedApprovals.close',
      'engine.stop',
      'drainRunEvents',
      'runtime.close',
    ]);
  });

  test('closes delegatedApprovals before awaiting engine.whenIdle() during closeWhenIdle()', async () => {
    let unblockIdle!: () => void;
    const idleGate = new Promise<void>((resolve) => {
      unblockIdle = resolve;
    });
    const { calls, closer } = makeCloserDeps({
      onDelegatedClose: () => unblockIdle(),
      whenIdle: () => idleGate,
    });
    await closer.closeWhenIdle();
    expect(calls).toEqual([
      'claimer.halt',
      'delegatedApprovals.close',
      'engine.whenIdle',
      'engine.stop',
      'drainRunEvents',
      'runtime.close',
    ]);
  });
});
