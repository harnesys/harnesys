import { describe, expect, test } from 'bun:test';
import { abortableSleep, callModel } from './ai-llm-adapter.ts';

describe('abortableSleep', () => {
  test('resolves after delay without signal', async () => {
    const start = Date.now();
    await abortableSleep(30, undefined);
    expect(Date.now() - start).toBeGreaterThanOrEqual(20);
  });

  test('resolves immediately when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const start = Date.now();
    await abortableSleep(60_000, controller.signal);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  test('wakes early on abort during sleep', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const start = Date.now();
    await abortableSleep(60_000, controller.signal);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});

describe('callModel pre-aborted signal', () => {
  test('returns immediately without starting attempt 0 when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('cancelled before start'));
    let activityCalls = 0;
    const chunks = [];
    for await (const chunk of callModel({
      binding: {
        name: 'openai',
        driver: 'openai',
        model: { name: 'gpt-4o-mini' },
      } as never,
      prompt: 'hello',
      messages: [],
      toolNames: [],
      signalOrRegistry: controller.signal,
      onModelActivity: () => {
        activityCalls += 1;
      },
    })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual([]);
    expect(activityCalls).toBe(0);
  });
});
