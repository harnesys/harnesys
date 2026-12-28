import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { JsonSchema } from '../domain/json-schema.ts';
import type { Snapshot } from '../domain/snapshot.ts';
import { RUNTIME_VERSION } from '../domain/snapshot.ts';
import { hashStr } from './graph-helpers.ts';
import { abandonForeignSnapshot, decisionTextOf, mkSnap, type SnapCtx } from './graph-snap.ts';
import { SYNTHETIC_TOOL_RESULT_ABANDONED, type ToolMessage } from './tool-message.ts';

function snapOf(runId: string, status: string, messages: unknown[]): Snapshot {
  return {
    sessionId: 'session-1',
    runId,
    definitionHash: 'def',
    planHash: 'plan',
    sequence: 3,
    status,
    runtimeVersion: RUNTIME_VERSION,
    initialInput: null,
    state: { messages },
    cursor: {
      nodes: { act: { phase: 'executing', nodeExecutionId: `${runId}:act:0` } },
      budget: { steps: 1, tokens: 0, startedAt: Date.now() },
    },
  };
}

describe('decisionTextOf', () => {
  test('rejected answer carries the note', () => {
    expect(decisionTextOf({ rejected: true, note: 'wrong file' })).toEqual({
      content: 'denied by user: wrong file',
    });
  });

  test('approved false payload denies', () => {
    expect(decisionTextOf({ payload: { approved: false } })).toEqual({
      content: 'denied by user',
    });
  });

  test('approved true payload reports unexecuted approval', () => {
    expect(decisionTextOf({ payload: { approved: true } })?.content).toContain(
      'closed before the call was executed',
    );
  });

  test('non-permission answers keep the abandoned marker', () => {
    expect(decisionTextOf({ payload: { text: 'continue' } })).toBeUndefined();
    expect(decisionTextOf(null)).toBeUndefined();
  });
});

describe('abandonForeignSnapshot', () => {
  test('stamps dangling calls with the recorded decision', async () => {
    const state = new InMemoryRuntimeState('session-1');
    state.hydrate(
      snapOf('run-1', 'needs_input', [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'call1', name: 'write_file', arguments: {} }],
        },
      ]),
    );
    await abandonForeignSnapshot(state, 'run-2', {
      content: 'denied by user: wrong file',
    });
    const snap = await state.load();
    expect(snap?.status).toBe('completed');
    const messages = (snap?.state.messages ?? []) as unknown[];
    const last = messages.at(-1) as ToolMessage;
    expect(last.role).toBe('tool');
    expect(last.content).toBe('denied by user: wrong file');
  });

  test('without a decision falls back to the abandoned marker', async () => {
    const state = new InMemoryRuntimeState('session-1');
    state.hydrate(
      snapOf('run-1', 'running', [
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'call1', name: 'write_file', arguments: {} }],
        },
      ]),
    );
    await abandonForeignSnapshot(state, 'run-2');
    const snap = await state.load();
    const messages = (snap?.state.messages ?? []) as unknown[];
    const last = messages.at(-1) as ToolMessage;
    expect(last.content).toBe(SYNTHETIC_TOOL_RESULT_ABANDONED);
  });

  test('interrupt context lands in the abandoned stub', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const snap = snapOf('run-1', 'needs_input', [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call1', name: 'browser', arguments: {} }],
      },
    ]);
    snap.cursor.interrupt = {
      interruptId: 'perm/act:0/0',
      reason: 'allow network?',
      resumeSchema: { type: 'object', properties: {} } as JsonSchema,
      nodeId: 'act',
      source: 'permission',
      tool: { name: 'browser', input: {}, toolCallId: 'call1' },
    };
    state.hydrate(snap);
    await abandonForeignSnapshot(state, 'run-2');
    const loaded = await state.load();
    const messages = (loaded?.state.messages ?? []) as unknown[];
    const last = messages.at(-1) as { content?: string };
    expect(last.content).toContain('allow network?');
    expect(last.content).toContain('browser');
    expect(last.content).toContain('do not retry');
  });

  test('own snapshot is left untouched', async () => {
    const state = new InMemoryRuntimeState('session-1');
    state.hydrate(snapOf('run-2', 'needs_input', []));
    await abandonForeignSnapshot(state, 'run-2', { content: 'denied by user' });
    expect((await state.load())?.status).toBe('needs_input');
  });
});

describe('mkSnap hash caching', () => {
  test('produces identical hashes across repeated calls and respects precomputed hashes', () => {
    const baseCtx: SnapCtx = {
      sessionId: 'session-1',
      runId: 'run-1',
      seq: 1,
      agentJson: '{"id":"agent-cache-test","nodes":[]}',
      orderJson: '["start","act"]',
      input: null,
      state: {},
      cur: 'act',
      steps: 1,
      tokens: 0,
      startedAt: 1,
      nodeStep: 0,
      stops: 0,
    };
    const first = mkSnap(baseCtx, 'running');
    const second = mkSnap({ ...baseCtx, seq: 2 }, 'running');
    expect(first.definitionHash).toBe(hashStr(baseCtx.agentJson));
    expect(first.planHash).toBe(hashStr(baseCtx.orderJson));
    expect(second.definitionHash).toBe(first.definitionHash);
    expect(second.planHash).toBe(first.planHash);

    const precomputed = mkSnap(
      { ...baseCtx, definitionHash: 'custom-def', planHash: 'custom-plan' },
      'running',
    );
    expect(precomputed.definitionHash).toBe('custom-def');
    expect(precomputed.planHash).toBe('custom-plan');
  });
});
