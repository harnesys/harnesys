import { describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { type CommandMessage, commandNameOf, handleCommand } from './commands.ts';

interface RunRow {
  runId: string;
  status: string;
  createdAt?: string;
  startedAt: string | null;
  agentId?: string | null;
}

interface CompactDone {
  compacted: true;
  id: string;
  coveredFrom: number;
  coveredUntil: number;
  tokensBefore: number;
  tokensAfter: number;
}

interface CompactSkipped {
  compacted: false;
  reason?: string;
}

type CompactResult = CompactDone | CompactSkipped;

interface ModelUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  byModel: ModelUsage[];
}

interface SkillRow {
  id: string;
  name: string;
  description: string | null;
  source: string;
}

interface FakeServices {
  bindings?: Array<{ channel: string; threadId: string }>;
  runs?: RunRow[];
  compact?: CompactResult;
  usage?: UsageSummary;
  skills?: SkillRow[];
  failOn?: string;
}

interface FakeHarness {
  ctx: AddonContext;
  sent: string[];
  cancelled: string[];
  logged: string[];
}

function fakeCtx(services: FakeServices): FakeHarness {
  const sent: string[] = [];
  const cancelled: string[] = [];
  const logged: string[] = [];
  const fail = (): Error => {
    if (services.failOn !== undefined) {
      throw new Error(`permission not granted: ${services.failOn}`);
    }
    return new Error('unexpected service call');
  };
  const partial: Partial<AddonContext> = {
    http: {
      fetch: async (params) => {
        if (typeof params.body === 'string') {
          const payload = JSON.parse(params.body) as { text?: string };
          if (typeof payload.text === 'string') {
            sent.push(payload.text);
          }
        }
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ ok: true, result: true }),
        };
      },
    },
    log: {
      debug: async () => {},
      info: async () => {},
      warn: async () => {},
      error: async (message: string) => {
        logged.push(message);
      },
    },
    bindings: {
      channels: async () =>
        (services.bindings ?? []).map((binding) => ({
          provider: 'telegram',
          createdAt: '2026-01-01T00:00:00Z',
          ...binding,
        })),
      bind: async () => {
        throw fail();
      },
      unbind: async () => {
        throw fail();
      },
    },
    runs: {
      dispatch: async () => {
        throw fail();
      },
      list: async () => {
        if (services.failOn === 'runs.list') {
          throw fail();
        }
        return (services.runs ?? []).map((run) => ({
          ...run,
          createdAt: run.createdAt ?? run.startedAt ?? new Date(0).toISOString(),
          agentId: run.agentId ?? null,
        }));
      },
      cancel: async (params: { runId: string }) => {
        cancelled.push(params.runId);
        return { ok: true as const };
      },
    },
    threads: {
      create: async () => {
        throw fail();
      },
      get: async () => null,
      patch: async () => {},
      compact: async () => {
        if (services.failOn === 'threads.compact') {
          throw fail();
        }
        return services.compact ?? { compacted: false };
      },
    },
    usage: {
      summary: async () => {
        if (services.failOn === 'usage.summary') {
          throw fail();
        }
        return services.usage ?? { inputTokens: 0, outputTokens: 0, costUsd: 0, byModel: [] };
      },
    },
    skills: {
      list: async () => {
        if (services.failOn === 'skills.list') {
          throw fail();
        }
        return services.skills ?? [];
      },
    },
  };
  return { ctx: partial as AddonContext, sent, cancelled, logged };
}

function command(text: string): CommandMessage {
  return { chatId: '100', topicId: null, text, channel: '100' };
}

describe('bot commands', () => {
  test('commandNameOf strips the slash, bot mention and extra whitespace', () => {
    expect(commandNameOf('  /START@HarnesysBot   ')).toBe('start');
    expect(commandNameOf('/help@HarnesysBot')).toBe('help');
    expect(commandNameOf('plain text')).toBe('plain');
  });

  test('/start, /help and /id reply with their documented output', async () => {
    const start = fakeCtx({});
    expect(await handleCommand(start.ctx, command('/start'))).toBe(true);
    expect(start.sent[0]).toContain('This chat is paired with Harnesys.');

    const help = fakeCtx({});
    expect(await handleCommand(help.ctx, command('/help@HarnesysBot'))).toBe(true);
    expect(help.sent[0]).toContain('/start - pair this chat with Harnesys');

    const id = fakeCtx({});
    expect(await handleCommand(id.ctx, command('/id'))).toBe(true);
    expect(id.sent).toEqual(['chat: 100\nchannel: 100']);
  });

  test('/link replies that identity linking is unavailable', async () => {
    const fake = fakeCtx({});
    expect(await handleCommand(fake.ctx, command('/link'))).toBe(true);
    expect(fake.sent).toEqual(['Identity linking is not available in this add-on yet.']);
  });

  test('unknown commands are left for normal message bridging', async () => {
    const fake = fakeCtx({});
    expect(await handleCommand(fake.ctx, command('/unknown'))).toBe(false);
    expect(fake.sent).toEqual([]);
  });
});

describe('thread commands', () => {
  test('replies that the chat has no bound thread', async () => {
    const fake = fakeCtx({});
    const handled = await handleCommand(fake.ctx, command('/stats'));
    expect(handled).toBe(true);
    expect(fake.sent).toEqual(['This chat is not paired with a Harnesys thread yet.']);
  });

  test('/stop reports when nothing is running', async () => {
    const fake = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      runs: [{ runId: 'run-old', status: 'completed', startedAt: '2026-01-01T00:00:00Z' }],
    });
    const handled = await handleCommand(fake.ctx, command('/stop'));
    expect(handled).toBe(true);
    expect(fake.cancelled).toEqual([]);
    expect(fake.sent).toEqual(['No active run in this chat.']);
  });

  test('/stop cancels the most recent active run and mentions the rest', async () => {
    const fake = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      runs: [
        { runId: 'run-old', status: 'running', startedAt: '2026-01-01T00:00:00Z' },
        { runId: 'run-new', status: 'queued', startedAt: '2026-01-02T00:00:00Z' },
        { runId: 'run-done', status: 'completed', startedAt: '2026-01-03T00:00:00Z' },
      ],
    });
    await handleCommand(fake.ctx, command('/stop'));
    expect(fake.cancelled).toEqual(['run-new']);
    expect(fake.sent[0]).toContain('Stopped run run-new');
    expect(fake.sent[0]).toContain('1 other active run left untouched');
  });

  test('/compact reports tokens before and after', async () => {
    const fake = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      compact: {
        compacted: true,
        id: 'cmp-1',
        coveredFrom: 0,
        coveredUntil: 40,
        tokensBefore: 12345,
        tokensAfter: 2345,
      },
    });
    await handleCommand(fake.ctx, command('/compact'));
    expect(fake.sent).toEqual(['Compacted: 12,345 → 2,345 tokens.']);
  });

  test('/compact reports the refusal reason', async () => {
    const fake = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      compact: { compacted: false, reason: 'compaction is not configured' },
    });
    await handleCommand(fake.ctx, command('/compact'));
    expect(fake.sent).toEqual(['Not compacted: compaction is not configured']);
  });

  test('/stats formats totals and per-model lines', async () => {
    const fake = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      usage: {
        inputTokens: 1200,
        outputTokens: 340,
        costUsd: 0.0125,
        byModel: [
          { model: 'model-a', inputTokens: 1000, outputTokens: 300, costUsd: 0.01 },
          { model: 'model-b', inputTokens: 200, outputTokens: 40, costUsd: 0.0025 },
        ],
      },
    });
    await handleCommand(fake.ctx, command('/stats'));
    const text = fake.sent[0] ?? '';
    expect(text).toContain('Tokens: 1,200 in / 340 out');
    expect(text).toContain('Cost: $0.0125');
    expect(text).toContain('By model:');
    expect(text).toContain('- model-a: 1,000 in / 300 out ($0.0100)');
    expect(text).toContain('- model-b: 200 in / 40 out ($0.0025)');
  });

  test('/skills lists skills or reports an empty list', async () => {
    const listed = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      skills: [{ id: 's1', name: 'report', description: 'Builds reports', source: 'org' }],
    });
    await handleCommand(listed.ctx, command('/skills'));
    expect(listed.sent).toEqual(['Skills:\n- report — Builds reports']);

    const empty = fakeCtx({ bindings: [{ channel: '100', threadId: 't-1' }] });
    await handleCommand(empty.ctx, command('/skills'));
    expect(empty.sent).toEqual(['No skills available.']);
  });

  test('a failing service call logs and replies with an honest error', async () => {
    const fake = fakeCtx({
      bindings: [{ channel: '100', threadId: 't-1' }],
      failOn: 'usage.summary',
    });
    const handled = await handleCommand(fake.ctx, command('/stats'));
    expect(handled).toBe(true);
    expect(fake.sent[0]).toBe('Command failed: permission not granted: usage.summary');
    expect(fake.logged).toEqual(['telegram command failed']);
  });
});
