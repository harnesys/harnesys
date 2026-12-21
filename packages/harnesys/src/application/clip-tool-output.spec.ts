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

describe('structural clipping of structured outputs', () => {
  test('large objects stay valid JSON with explicit truncation markers and spill path', async () => {
    const value = {
      items: Array.from({ length: 80 }, (_, index) => ({
        id: `item-${index}`,
        body: `payload ${'x'.repeat(600)}`,
      })),
      total: 80,
    };
    const out = await presentToolOutput({
      value,
      toolName: 'fetch',
      toolCallId: 'c-struct-1',
      sessionId: '',
      settings: { maxChars: 2500, headChars: 1000, tailChars: 500 },
    });
    expect(out.length).toBeLessThanOrEqual(2500);
    const parsed = JSON.parse(out) as {
      _truncated: boolean;
      _originalChars: number;
      _omittedChars: number;
      _spilledTo: string | null;
      preview: { items?: unknown; _truncated?: boolean; _omittedItems?: number };
    };
    expect(parsed._truncated).toBe(true);
    expect(parsed._originalChars).toBeGreaterThan(2500);
    expect(parsed._omittedChars).toBeGreaterThan(0);
    expect(parsed._spilledTo).toBeNull();
    expect(parsed.preview).toBeDefined();
    expect(out).toContain('truncated');
  });

  test('spills the full redacted text and never leaks a secret into the preview or spill', async () => {
    const { mkdtemp, readFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const threadDir = await mkdtemp(path.join(tmpdir(), 'harnesys-clip-'));
    const secret = 'ghp_aaaaaaaaaaaaaaaaaaaaaaaa';
    const value = {
      text: `Authorization token ${secret} ${'y'.repeat(4000)}`,
      nested: { list: Array.from({ length: 50 }, (_, i) => `entry-${i}-${'z'.repeat(80)}`) },
    };
    const out = await presentToolOutput({
      value,
      toolName: 'fetch',
      toolCallId: 'c-struct-2',
      sessionId: 's-1',
      paths: { allow: [], threadDir },
      settings: { maxChars: 1800, redactSecrets: true },
    });
    expect(out.length).toBeLessThanOrEqual(1800);
    expect(out).not.toContain(secret);
    expect(out).toContain('[REDACTED');
    const parsed = JSON.parse(out) as { _spilledTo: string | null };
    expect(parsed._spilledTo).toBeTruthy();
    const spilled = await readFile(parsed._spilledTo ?? '', 'utf8');
    expect(spilled).not.toContain(secret);
    expect(spilled).toContain('[REDACTED');
    expect(out).not.toContain(secret);
  });
});
