import { afterEach, describe, expect, test } from 'bun:test';
import { THRESHOLD_SUMMARY_NAME } from '../../constants.ts';
import type { AgentDefinition, AgentGenerationSettings } from '../../domain/agent-definition.ts';
import type { ModelBinding, ProviderConfig } from '../../ports/models.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { MICROCOMPACT_CLEARED_MARKER } from './microcompact.ts';
import type { CompactionPassContext } from './run.ts';
import {
  type CompactionGuard,
  compactForced,
  runForcedCompaction,
  runSummaryPassIfDue,
} from './run.ts';

const TOOL_REGISTRY = new Map<string, ToolDefinition>();

function agentOf(spec: Record<string, unknown>): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    compaction: { name: THRESHOLD_SUMMARY_NAME, spec },
    graph: { nodes: { start: { type: 'core:start' } }, edges: [] },
  };
}

function bindingOf(contextLength?: number): ModelBinding {
  return {
    name: 'prov',
    driver: 'openai-compatible',
    apiUrl: 'http://127.0.0.1:9/v1',
    enabled: true,
    model: {
      name: 'main-model',
      ...(contextLength === undefined ? {} : { context_length: contextLength }),
    },
  };
}

function user(chars: number): unknown {
  return { role: 'user', content: 'a'.repeat(chars) };
}

function ctxOf(opts: {
  agent: AgentDefinition;
  binding?: ModelBinding;
  models?: ProviderConfig[];
  messages?: unknown[];
  modelGeneration?: AgentGenerationSettings;
}): CompactionPassContext {
  return {
    agent: opts.agent,
    state: { messages: opts.messages ?? [] },
    sessionId: 'thread-1',
    binding: opts.binding ?? bindingOf(1000),
    ...(opts.modelGeneration === undefined ? {} : { modelGeneration: opts.modelGeneration }),
    models: opts.models ?? [],
    toolRegistry: TOOL_REGISTRY,
    signal: new AbortController().signal,
  };
}

async function collect(
  events: AsyncGenerator<{
    type: string;
    reason?: string;
    error?: string;
    message?: { model?: { provider: string; model: string }; content?: string };
  }>,
): Promise<Array<{ type: string; reason?: string; error?: string; message?: unknown }>> {
  const out: Array<{ type: string; reason?: string; error?: string; message?: unknown }> = [];
  for await (const ev of events) {
    out.push(ev as { type: string });
  }
  return out;
}

const originalFetch = globalThis.fetch;
function stubFetch(handler: () => Response): void {
  globalThis.fetch = Object.assign(async () => handler(), { preconnect: () => {} });
}
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
function summarySse(): Response {
  return sseResponse([
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'sum',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'SUMMARY TEXT' } }],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'sum',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }),
  ]);
}
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('runSummaryPassIfDue threshold evaluation', () => {
  test('unknown model window compacts at the absolute budget instead of skipping', async () => {
    stubFetch(summarySse);
    const ctx = ctxOf({
      agent: agentOf({ maxContextTokens: 1000, preCompactNote: false }),
      binding: bindingOf(),
      messages: [user(4400), user(2400)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events.at(-1)?.type).toBe('completed');
  });

  test('a known window caps the absolute budget', async () => {
    stubFetch(summarySse);
    const ctx = ctxOf({
      agent: agentOf({ maxContextTokens: 200_000, preCompactNote: false }),
      binding: bindingOf(1000),
      messages: [user(4400)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events.at(-1)?.type).toBe('completed');
  });

  test('the legacy ratio is ignored once an absolute budget is set', async () => {
    const ctx = ctxOf({
      agent: agentOf({ maxContextTokens: 200_000, thresholdRatio: 0.1, preCompactNote: false }),
      binding: bindingOf(1000),
      messages: [user(3000)],
    });
    expect(await collect(runSummaryPassIfDue(ctx))).toEqual([]);
  });

  test('spec context window overrides a missing model window', async () => {
    const agent = agentOf({ thresholdRatio: 0.8 });
    const ctx = ctxOf({
      agent,
      binding: bindingOf(),
      messages: [user(120)],
      modelGeneration: { contextWindowTokens: 1000 },
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([]);
  });

  test('agent context window override never exceeds the model window', async () => {
    const agent = agentOf({ thresholdRatio: 0.8 });
    const ctx = ctxOf({
      agent,
      binding: bindingOf(1000),
      messages: [user(3000)],
      modelGeneration: { contextWindowTokens: 100000 },
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([{ type: 'skipped', reason: 'near-threshold' }]);
  });

  test('microcompact runs even when automatic compaction is off', async () => {
    const tool = { role: 'tool', toolCallId: 't', name: 'read_file', content: 'a'.repeat(2000) };
    const messages: unknown[] = [user(10)];
    for (let i = 0; i < 11; i++) {
      messages.push({ role: 'assistant', content: 'step' }, { ...tool }, user(10));
    }
    const agent = agentOf({ thresholdRatio: 0.8, auto: false, microcompact: true });
    await collect(runSummaryPassIfDue(ctxOf({ agent, binding: bindingOf(100_000), messages })));
    const cleared = messages.filter((m) =>
      String((m as { content?: unknown }).content).includes(MICROCOMPACT_CLEARED_MARKER),
    );
    expect(cleared.length).toBeGreaterThan(0);
  });

  test('agent max tokens act as the output reserve', async () => {
    stubFetch(
      () =>
        new Response('{"error":{"message":"provider down"}}', {
          status: 500,
          headers: { 'retry-after-ms': '1' },
        }),
    );
    const reserved = agentOf({ maxContextTokens: 1000, protectTokens: 100, preCompactNote: false });
    const aboveThreshold = ctxOf({
      agent: reserved,
      binding: bindingOf(1000),
      messages: [user(120), user(3600), user(120)],
      modelGeneration: { maxTokens: 400 },
    });
    expect((await collect(runSummaryPassIfDue(aboveThreshold))).at(-1)?.type).toBe('failed');
    const plain = agentOf({ maxContextTokens: 1000, protectTokens: 100, preCompactNote: false });
    const belowThreshold = ctxOf({
      agent: plain,
      binding: bindingOf(1000),
      messages: [user(120), user(3600), user(120)],
    });
    expect(await collect(runSummaryPassIfDue(belowThreshold))).toEqual([]);
  });

  test('pressure note stays silent when auto compaction is disabled', async () => {
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, auto: false }),
      messages: [user(3000)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([]);
  });

  test('below the threshold stays silent', async () => {
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      messages: [user(120)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([]);
  });

  test('output reserve cap keeps the reserve below the window', async () => {
    const agent = agentOf({ thresholdRatio: 0.8 });
    const ctx = ctxOf({
      agent,
      binding: bindingOf(1000),
      messages: [user(120)],
      modelGeneration: { maxTokens: 1000 },
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([]);
  });

  test('near-threshold emits a note when enabled', async () => {
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      messages: [user(3000)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([{ type: 'skipped', reason: 'near-threshold' }]);
  });

  test('a custom pre-threshold gap moves the near-threshold note', async () => {
    const narrow = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preThresholdGapRatio: 0.02 }),
      messages: [user(3000)],
    });
    expect(await collect(runSummaryPassIfDue(narrow))).toEqual([]);
    const wide = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preThresholdGapRatio: 0.2 }),
      messages: [user(2600)],
    });
    expect(await collect(runSummaryPassIfDue(wide))).toEqual([
      { type: 'skipped', reason: 'near-threshold' },
    ]);
  });

  test('preCompactNote false silences both the near-threshold and pressure notes', async () => {
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      messages: [user(3000)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([]);
  });

  test('threshold is re-evaluated on every call, not once per run', async () => {
    const below = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      messages: [user(2500)],
    });
    expect(await collect(runSummaryPassIfDue(below))).toEqual([]);
    const grown = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      messages: [user(3000)],
    });
    const events = await collect(runSummaryPassIfDue(grown));
    expect(events).toEqual([{ type: 'skipped', reason: 'near-threshold' }]);
  });

  test('resume state skips the pass entirely', async () => {
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      messages: [user(3600)],
    });
    ctx.state.$resume = { answer: 1 };
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([{ type: 'skipped', reason: 'resume-pending' }]);
  });

  test('a small window caps the protected tail so the newest messages survive', async () => {
    stubFetch(summarySse);
    const messages: unknown[] = [];
    for (let i = 0; i < 10; i += 1) {
      messages.push(user(8000));
    }
    const total = messages.length;
    const ctx = ctxOf({
      agent: agentOf({}),
      binding: bindingOf(8192),
      messages,
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    const completed = events.at(-1) as { type: string; message?: { coveredUntil?: number } };
    expect(completed.type).toBe('completed');
    expect(completed.message?.coveredUntil).toBeLessThan(total - 1);
  });
});

describe('runSummaryPassIfDue failure and model choice', () => {
  test('summary stream failure yields a failed event instead of throwing', async () => {
    stubFetch(
      () =>
        new Response('{"error":{"message":"provider down"}}', {
          status: 500,
          headers: { 'retry-after-ms': '1' },
        }),
    );
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      messages: [user(120), user(3600), user(120)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events.map((ev) => ev.type)).toEqual(['started', 'failed']);
    const opened = events[0] as { id?: string };
    const closed = events[1] as { id?: string };
    expect(closed.id).toBe(opened.id);
  });

  test('summary model binding is used for the summary call', async () => {
    stubFetch(() => summarySse());
    const models: ProviderConfig[] = [
      {
        name: 'other',
        driver: 'openai-compatible',
        apiUrl: 'http://127.0.0.1:9/v1',
        enabled: true,
        models: [{ name: 'sum' }],
      },
    ];
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, summaryModel: { provider: 'other', model: 'sum' } }),
      messages: [user(120), user(3600), user(120)],
    });
    ctx.models = models;
    const events = await collect(runSummaryPassIfDue(ctx));
    const completed = events.at(-1) as {
      type: string;
      message?: { model?: { provider: string; model: string }; content?: string };
      usageModel?: { name: string; id?: string };
    };
    expect(completed.type).toBe('completed');
    expect(completed.message?.model).toEqual({ provider: 'openai-compatible', model: 'other' });
    expect(completed.message?.content).toBe('SUMMARY TEXT');
    expect(completed.usageModel).toMatchObject({ name: 'sum' });
  });

  test('summary model window caps the compaction window', async () => {
    stubFetch(
      () =>
        new Response('{"error":{"message":"provider down"}}', {
          status: 500,
          headers: { 'retry-after-ms': '1' },
        }),
    );
    const models: ProviderConfig[] = [
      {
        name: 'other',
        driver: 'openai-compatible',
        apiUrl: 'http://127.0.0.1:9/v1',
        enabled: true,
        models: [{ name: 'sum', context_length: 300 }],
      },
    ];
    const base = {
      protectTokens: 10,
      preCompactNote: false,
      summaryModel: { provider: 'other', model: 'sum' },
    };
    const capped = ctxOf({
      agent: agentOf(base),
      binding: bindingOf(1000),
      models,
      messages: [user(1000), user(120), user(120)],
    });
    expect((await collect(runSummaryPassIfDue(capped))).at(-1)?.type).toBe('failed');
    const uncapped = ctxOf({
      agent: agentOf({ protectTokens: 10, preCompactNote: false }),
      binding: bindingOf(1000),
      messages: [user(1000), user(120), user(120)],
    });
    expect(await collect(runSummaryPassIfDue(uncapped))).toEqual([]);
  });

  test('manual pass without a configured port reports compaction_not_configured', async () => {
    const agent = agentOf({ thresholdRatio: 0.8 });
    agent.compaction = null;
    const ctx = ctxOf({ agent, messages: [user(3600)] });
    try {
      await collect(compactForced(ctx));
      throw new Error('expected compactForced to throw');
    } catch (e) {
      expect((e as { code?: string }).code).toBe('compaction_not_configured');
    }
  });

  test('manual pass on an unknown window compacts at the absolute budget', async () => {
    stubFetch(summarySse);
    const ctx = ctxOf({
      agent: agentOf({ maxContextTokens: 1000, preCompactNote: false }),
      binding: bindingOf(),
      messages: [user(400), user(400)],
    });
    const events = await collect(compactForced(ctx));
    expect(events.at(-1)?.type).toBe('completed');
  });

  test('a protected tail with nothing left to cut skips with no-cut-plan', async () => {
    const ctx = ctxOf({
      agent: agentOf({ maxContextTokens: 100_000, protectTokens: 500 }),
      binding: bindingOf(4096),
      messages: [user(4000)],
    });
    const events = await collect(compactForced(ctx));
    expect(events).toEqual([{ type: 'skipped', reason: 'no-cut-plan' }]);
  });

  test('manual pass respects the failure breaker and rapid-refill guard', async () => {
    const breaker: CompactionGuard = { consecutiveFailures: 3, completedSteps: [] };
    const breakerCtx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      messages: [user(120), user(600), user(120)],
    });
    breakerCtx.guard = breaker;
    breakerCtx.step = 10;
    expect(await collect(compactForced(breakerCtx))).toEqual([
      { type: 'skipped', reason: 'breaker-open' },
    ]);
    const refill: CompactionGuard = { consecutiveFailures: 0, completedSteps: [8, 9, 10] };
    const refillCtx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      messages: [user(120), user(600), user(120)],
    });
    refillCtx.guard = refill;
    refillCtx.step = 11;
    expect(await collect(compactForced(refillCtx))).toEqual([
      { type: 'skipped', reason: 'rapid-refill' },
    ]);
  });
});

describe('forced overflow compaction and circuit breakers', () => {
  test('runForcedCompaction summarizes below the threshold with the overflow reason', async () => {
    stubFetch(summarySse);
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      binding: bindingOf(1000),
      messages: [user(600), user(600)],
    });
    const events = await collect(runForcedCompaction(ctx));
    const completed = events.find((e) => e.type === 'completed');
    expect(completed).toBeDefined();
    const message = completed?.message as { reason?: string; content?: string };
    expect(message.reason).toBe('overflow');
    expect(message.content).toBe('SUMMARY TEXT');
  });

  test('forced compaction without anything to summarize reports a failure', async () => {
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8 }),
      binding: bindingOf(1_000_000),
      messages: [user(20)],
    });
    const events = await collect(runForcedCompaction(ctx));
    expect(events.at(-1)?.type).toBe('failed');
  });

  test('three consecutive failures open the breaker for threshold and forced passes', async () => {
    const guard: CompactionGuard = { consecutiveFailures: 3, completedSteps: [] };
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: true }),
      messages: [user(3000)],
    });
    ctx.guard = guard;
    ctx.step = 10;
    expect(await collect(runSummaryPassIfDue(ctx))).toEqual([
      { type: 'skipped', reason: 'breaker-open' },
      { type: 'pressure' },
    ]);
    const forcedCtx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      binding: bindingOf(1_000_000),
      messages: [user(120), user(2800)],
    });
    forcedCtx.guard = guard;
    forcedCtx.step = 10;
    expect(await collect(runForcedCompaction(forcedCtx))).toEqual([
      { type: 'skipped', reason: 'breaker-open' },
    ]);
  });

  test('rapid refills open the breaker after three compactions in three steps', async () => {
    stubFetch(summarySse);
    const guard: CompactionGuard = { consecutiveFailures: 0, completedSteps: [8, 9, 10] };
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      binding: bindingOf(1_000_000),
      messages: [user(120), user(2800)],
    });
    ctx.guard = guard;
    ctx.step = 11;
    expect(await collect(runSummaryPassIfDue(ctx))).toEqual([
      { type: 'skipped', reason: 'rapid-refill' },
    ]);
  });

  test('a zero rapid-refill limit keeps the guard closed', async () => {
    stubFetch(summarySse);
    const guard: CompactionGuard = { consecutiveFailures: 0, completedSteps: [8, 9, 10] };
    const agent = agentOf({
      thresholdRatio: 0.8,
      preCompactNote: false,
      rapidRefillMaxCompactions: 0,
    });
    const ctx = ctxOf({
      agent,
      binding: bindingOf(1000),
      messages: [user(120), user(3400)],
    });
    ctx.guard = guard;
    ctx.step = 11;
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events.at(-1)?.type).toBe('completed');
  });

  test('a completed pass resets the failure counter', async () => {
    stubFetch(summarySse);
    const guard: CompactionGuard = { consecutiveFailures: 2, completedSteps: [] };
    const ctx = ctxOf({
      agent: agentOf({ thresholdRatio: 0.8, preCompactNote: false }),
      binding: bindingOf(1000),
      messages: [user(120), user(3400)],
    });
    ctx.guard = guard;
    ctx.step = 4;
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events.at(-1)?.type).toBe('completed');
    expect(guard.consecutiveFailures).toBe(0);
    expect(guard.completedSteps).toEqual([4]);
  });

  test('a zero failure limit keeps the breaker closed', async () => {
    stubFetch(summarySse);
    const guard: CompactionGuard = { consecutiveFailures: 99, completedSteps: [8, 9, 10] };
    const agent = agentOf({
      thresholdRatio: 0.8,
      preCompactNote: false,
      compactionFailureLimit: 0,
      compactionRapidRefillSteps: 0,
    });
    const ctx = ctxOf({
      agent,
      binding: bindingOf(1000),
      messages: [user(120), user(3400)],
    });
    ctx.guard = guard;
    ctx.step = 11;
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events.at(-1)?.type).toBe('completed');
  });

  test('a context threshold override above the pressure level skips the pass', async () => {
    stubFetch(summarySse);
    const agent = agentOf({ thresholdRatio: 0.99, preCompactNote: false });
    const ctx = ctxOf({
      agent,
      binding: bindingOf(1000),
      messages: [user(120), user(700)],
    });
    const events = await collect(runSummaryPassIfDue(ctx));
    expect(events).toEqual([]);
  });
});
