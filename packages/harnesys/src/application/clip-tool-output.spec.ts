import { describe, expect, test } from 'bun:test';
import type { GuardInspection, GuardScreenRequest, GuardScreenResult } from '@harnesys/contracts';
import { ContentGuardPort } from '../ports/content-guard.ts';
import { presentCallResult, presentToolOutput } from './clip-tool-output.ts';

class RecordingGuard extends ContentGuardPort {
  readonly seen: GuardScreenRequest[] = [];

  constructor(private readonly text: (request: GuardScreenRequest) => string) {
    super();
  }

  screen(request: GuardScreenRequest): Promise<GuardScreenResult> {
    this.seen.push(request);
    const text = this.text(request);
    return Promise.resolve({
      action: text === request.text ? 'pass' : 'tag',
      text,
    });
  }

  inspect(): Promise<GuardInspection> {
    return Promise.resolve({ hits: [], threshold: 0.75, flagged: false });
  }
}

const CALL = { id: 'call-1', name: 'fetch' };

describe('presentToolOutput clipping', () => {
  const text = 'x'.repeat(40000);

  test('clips an ordinary tool result and spills the full text', async () => {
    const out = await presentToolOutput({
      value: text,
      toolName: 'fetch',
      toolCallId: 'c-1',
      sessionId: '',
    });
    expect(out).toContain('chars omitted');
  });

  test('returns load_skill instructions whole', async () => {
    const out = await presentToolOutput({
      value: { instructions: text },
      toolName: 'load_skill',
      toolCallId: 'c-2',
      sessionId: '',
    });
    expect(out).not.toContain('chars omitted');
    expect(out).toContain(text);
  });
});

describe('presentCallResult with a content guard', () => {
  test('keeps the message byte-identical when no guard is wired', async () => {
    const plain = await presentCallResult({ sessionId: 's-1' }, CALL, { result: 'hello' });
    const guarded = await presentCallResult(
      { sessionId: 's-1', guard: new RecordingGuard((request) => request.text) },
      CALL,
      { result: 'hello' },
    );
    expect(guarded).toEqual(plain);
    expect(plain.content).toBe('hello');
  });

  test('uses the text the guard returns and passes the tool name', async () => {
    const guard = new RecordingGuard((request) => `[tagged]\n${request.text}`);
    const message = await presentCallResult({ sessionId: 's-1', guard }, CALL, { result: 'body' });
    expect(message.content).toBe('[tagged]\nbody');
    expect(guard.seen).toEqual([
      { seam: 'tool_output', text: 'body', tool: 'fetch', callId: 'call-1' },
    ]);
  });

  test('keeps the approval note above the screened text', async () => {
    const guard = new RecordingGuard((request) => `[tagged]\n${request.text}`);
    const message = await presentCallResult({ sessionId: 's-1', guard }, CALL, {
      result: 'body',
      approval: 'approved by user',
    });
    expect(message.content).toBe('approved by user\n[tagged]\nbody');
  });
});
