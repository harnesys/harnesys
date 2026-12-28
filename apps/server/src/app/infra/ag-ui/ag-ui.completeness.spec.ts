import { describe, expect, test } from 'bun:test';
import { extractLastUserText } from './ag-ui.input.ts';
import { createAgUiMapper } from './ag-ui.mapper.ts';
import { AgUiRunAgentInputSchema } from './ag-ui.types.ts';

describe('AG-UI completeness', () => {
  test('maps run.notice to a named CUSTOM event', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    mapper.start();
    expect(
      mapper.map({ type: 'run.notice', code: 'harness_session_reset', message: 'session reset' }),
    ).toEqual([
      {
        type: 'CUSTOM',
        name: 'harness.run.notice',
        value: { code: 'harness_session_reset', message: 'session reset' },
      },
    ]);
    expect(mapper.isClosed()).toBe(false);
  });

  test('maps ask_user interrupts with prompt and response schema', () => {
    const mapper = createAgUiMapper({ threadId: 't1', runId: 'r1' });
    mapper.start();
    expect(
      mapper.map({
        type: 'ask',
        askId: 'ask-user-1',
        source: 'ask_user',
        prompt: 'Which branch?',
        schema: {
          type: 'object',
          properties: { text: { type: 'string' } },
        },
      }),
    ).toEqual([
      {
        type: 'RUN_FINISHED',
        threadId: 't1',
        runId: 'r1',
        outcome: {
          type: 'interrupt',
          interrupts: [
            {
              id: 'ask-user-1',
              reason: 'ask_user',
              message: 'Which branch?',
              responseSchema: {
                type: 'object',
                properties: { text: { type: 'string' } },
              },
            },
          ],
        },
      },
    ]);
  });

  test('accepts full RunAgentInput fields and extracts multi-part user text', () => {
    const parsed = AgUiRunAgentInputSchema.parse({
      threadId: 'thread-1',
      runId: 'run-1',
      parentRunId: 'parent-1',
      protocolVersion: '1.0',
      state: { step: 1 },
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: [
            { type: 'text', text: 'line one\n' },
            { type: 'image', url: 'https://example.com/a.png' },
            { type: 'text', text: 'line two' },
          ],
        },
        { role: 'assistant', content: 'ignored' },
      ],
      tools: [{ name: 'search', description: 'Search', parameters: { type: 'object' } }],
      context: [{ description: 'tenant', value: 'acme' }],
      forwardedProps: { trace: true },
      resume: [{ interruptId: 'ask-1', status: 'resolved', payload: { ok: true } }],
    });
    expect(extractLastUserText(parsed.messages)).toBe('line one\nline two');
    expect(parsed.threadId).toBe('thread-1');
    expect(parsed.parentRunId).toBe('parent-1');
    expect(parsed.tools?.[0]?.name).toBe('search');
    expect(parsed.context?.[0]?.value).toBe('acme');
    expect(parsed.resume?.[0]?.interruptId).toBe('ask-1');
  });
});
