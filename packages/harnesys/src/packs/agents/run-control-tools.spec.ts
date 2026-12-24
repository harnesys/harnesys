import { describe, expect, test } from 'bun:test';
import { createPollGuard, pollObservationsOf } from '../../domain/poll-guard.ts';
import type { BackgroundToolStatus, RunToolControl, ToolContext } from '../../ports/tools.ts';
import { createAgentsRunControlTools } from './run-control-tools.ts';

function statusRow(
  parts: Partial<BackgroundToolStatus> & { spawnId: string },
): BackgroundToolStatus {
  return {
    runId: `run-${parts.spawnId}`,
    threadId: 'thread-1',
    agentId: 'agent-1',
    status: 'running',
    output: 'a very long child final output '.repeat(20),
    tail: 'reading src/ | thinking: check tests | writing the final summary',
    idleMs: 12_400,
    ...parts,
  };
}

const ROWS: BackgroundToolStatus[] = [
  statusRow({ spawnId: 'spn-1', agentName: 'explorer', status: 'running' }),
  statusRow({ spawnId: 'spn-2', agentName: 'fixer', status: 'done', idleMs: undefined }),
  statusRow({
    spawnId: 'spn-3',
    agentName: 'uploader',
    status: 'failed',
    idleMs: undefined,
    error: { code: 'spawn_aborted', message: 'stopped by user' },
    effects: { entries: [{ tool: 'fs_write', ok: true }], omitted: 4 },
  }),
];

function controlOf(rows: BackgroundToolStatus[]): RunToolControl {
  return {
    status: async (_threadId, spawnId) =>
      spawnId === undefined ? rows : rows.filter((r) => r.spawnId === spawnId),
    send: async () => ({ ok: true }),
    stop: async () => ({ ok: true }),
  };
}

function statusTool(rows: BackgroundToolStatus[] = ROWS, pollGuard = createPollGuard()) {
  const tools = createAgentsRunControlTools();
  const byName = (name: string) => {
    const tool = tools.find((t) => t.name === name);
    if (!tool) {
      throw new Error(`${name} tool missing`);
    }
    return tool;
  };
  const ctx = {
    threadId: 'thread-1',
    runId: 'run-1',
    runControl: controlOf(rows),
    pollGuard,
  } as ToolContext;
  return {
    status: byName('agents_status'),
    send: byName('agents_send'),
    stop: byName('agents_stop'),
    ctx,
    pollGuard,
  };
}

async function run(input: Record<string, unknown>, rows?: BackgroundToolStatus[]) {
  const { status, ctx } = statusTool(rows);
  return (await status.execute(input, ctx)) as Record<string, unknown>;
}

describe('agents_status board', () => {
  test('returns counts and compact rows without outputs', async () => {
    const out = await run({});
    expect(out.counts).toEqual({ running: 1, done: 1, failed: 1 });
    expect(out.allSettled).toBe(false);
    const agents = out.agents as Record<string, unknown>[];
    expect(agents.map((a) => a.spawnId)).toEqual(['spn-1', 'spn-2', 'spn-3']);
    expect(agents[0]).toEqual({
      spawnId: 'spn-1',
      name: 'explorer',
      status: 'running',
      idleSec: 12,
      last: 'reading src/ | thinking: check tests | writing the final summary',
    });
    expect(JSON.stringify(out)).not.toContain('final output');
    const failed = agents[2];
    expect(failed?.errorCode).toBe('spawn_aborted');
    expect(failed?.writes).toBe(5);
  });

  test('a running board carries poll observations; a settled board does not', async () => {
    const running = await run({});
    expect(pollObservationsOf(running)?.map((o) => o.target)).toEqual(['board', 'spn-1']);
    const settledRows = ROWS.map((row) => ({ ...row, status: 'done' as const }));
    const settled = await run({}, settledRows);
    expect(settled.allSettled).toBe(true);
    expect(pollObservationsOf(settled)).toBeUndefined();
  });
});

describe('agents_status child detail', () => {
  test('running child keeps full tail and never returns output, even when asked', async () => {
    const out = await run({ spawnId: 'spn-1', output: true });
    expect(out.tail).toBe('reading src/ | thinking: check tests | writing the final summary');
    expect(out.output).toBeUndefined();
    expect(out.status).toBe('running');
    expect(pollObservationsOf(out)?.map((o) => o.target)).toEqual(['spn-1']);
  });

  test('settled child detail includes output only when asked and is not poll-limited', async () => {
    const without = await run({ spawnId: 'spn-2' });
    expect(without.output).toBeUndefined();
    expect(pollObservationsOf(without)).toBeUndefined();
    const withOutput = await run({ spawnId: 'spn-2', output: true });
    expect(typeof withOutput.output).toBe('string');
    expect(pollObservationsOf(withOutput)).toBeUndefined();
  });

  test('settled child detail exposes budget, quota and usage', async () => {
    const rows = [
      statusRow({
        spawnId: 'spn-4',
        agentName: 'Dashboard Master',
        status: 'failed',
        idleMs: undefined,
        error: {
          code: 'budget_exceeded',
          message: 'spawn child ended with status budget_exceeded',
        },
        budget: { kind: 'tokens', limit: 320000, used: 409634, closingStep: true },
        quota: { maxSteps: 60, maxTokens: 320000, deadlineMs: 1200000 },
        usage: { steps: 19, tokens: 409634 },
      }),
    ];
    const out = await run({ spawnId: 'spn-4' }, rows);
    expect(out.budget).toEqual({
      kind: 'tokens',
      limit: 320000,
      used: 409634,
      closingStep: true,
    });
    expect(out.quota).toEqual({ maxSteps: 60, maxTokens: 320000, deadlineMs: 1200000 });
    expect(out.usage).toEqual({ steps: 19, tokens: 409634 });
  });

  test('unknown spawnId lists the known ones and output without spawnId is rejected', async () => {
    const unknown = await run({ spawnId: 'spn-404' });
    expect(unknown.error).toContain('spn-404');
    expect(unknown.error).toContain('spn-1 (explorer): running');
    const invalid = await run({ output: true });
    expect(invalid.error).toContain('output requires spawnId');
  });
});

describe('agents_status poll guard', () => {
  test('repeated unchanged running snapshots are denied by the shared poll guard', async () => {
    const { status, ctx, pollGuard } = statusTool();
    const first = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    const firstObs = pollObservationsOf(first);
    expect(firstObs).toBeDefined();
    if (firstObs === undefined) {
      return;
    }
    expect(pollGuard.check('agents_status', firstObs)).toEqual({ allow: true });
    const second = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    const secondObs = pollObservationsOf(second);
    expect(secondObs).toBeDefined();
    if (secondObs === undefined) {
      return;
    }
    const verdict = pollGuard.check('agents_status', secondObs);
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) {
      expect(verdict.message).toContain('poll_loop_denied');
      expect(verdict.message).toContain('settle report wakes you');
    }
  });

  test('a settled sibling stays readable while another child is running', async () => {
    const { status, ctx, pollGuard } = statusTool();
    const first = (await status.execute({}, ctx)) as Record<string, unknown>;
    const firstObs = pollObservationsOf(first);
    if (firstObs !== undefined) {
      expect(pollGuard.check('agents_status', firstObs).allow).toBe(true);
    }
    const settled = (await status.execute({ spawnId: 'spn-2', output: true }, ctx)) as Record<
      string,
      unknown
    >;
    expect(pollObservationsOf(settled)).toBeUndefined();
    expect(typeof settled.output).toBe('string');
  });

  test('agents_send and agents_stop clear the poll cooldown for a fresh snapshot', async () => {
    const { status, send, stop, ctx, pollGuard } = statusTool();
    const first = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    const firstObs = pollObservationsOf(first);
    if (firstObs === undefined) {
      throw new Error('missing poll observations');
    }
    expect(pollGuard.check('agents_status', firstObs).allow).toBe(true);
    expect(pollGuard.check('agents_status', firstObs).allow).toBe(false);
    await send.execute({ spawnId: 'spn-1', text: 'focus on tests' }, ctx);
    expect(pollGuard.check('agents_status', firstObs).allow).toBe(true);
    expect(pollGuard.check('agents_status', firstObs).allow).toBe(false);
    await stop.execute({ spawnId: 'spn-1' }, ctx);
    expect(pollGuard.check('agents_status', firstObs).allow).toBe(true);
  });
});

describe('run control tool set', () => {
  test('agents_wait is gone; only status, send and stop remain', () => {
    const names = createAgentsRunControlTools().map((tool) => tool.name);
    expect(names).toEqual(['agents_status', 'agents_send', 'agents_stop']);
  });

  test('agents_status and agents_stop never advertise agents_wait', () => {
    const tools = createAgentsRunControlTools();
    const described = tools.map((tool) => tool.description).join('\n');
    expect(described).not.toContain('agents_wait');
  });

  test('agents_status points the parent at steering reports instead of polling', () => {
    const status = createAgentsRunControlTools().find((tool) => tool.name === 'agents_status');
    expect(status?.description).toContain('push-based');
    expect(status?.description).toContain('steering message');
    expect(status?.description).toContain('poll_loop_denied');
    expect(status?.description).toContain('not a wait API');
    expect(status?.description).not.toContain('still-running note');
  });

  test('the run-control tools declare delegation guidance', () => {
    for (const tool of createAgentsRunControlTools()) {
      expect(tool.guidance).toEqual(['delegation']);
    }
  });
});
