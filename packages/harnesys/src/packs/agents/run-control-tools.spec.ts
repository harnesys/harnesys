import { describe, expect, test } from 'bun:test';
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

function statusTool(rows: BackgroundToolStatus[] = ROWS) {
  const tool = createAgentsRunControlTools().find((t) => t.name === 'agents_status');
  if (!tool) {
    throw new Error('agents_status tool missing');
  }
  const ctx = { threadId: 'thread-1', runControl: controlOf(rows) } as ToolContext;
  return { tool, ctx };
}

async function run(input: Record<string, unknown>, rows?: BackgroundToolStatus[]) {
  const { tool, ctx } = statusTool(rows);
  return (await tool.execute(input, ctx)) as Record<string, unknown>;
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

  test('child detail keeps the full tail and omits output by default', async () => {
    const out = await run({ spawnId: 'spn-1' });
    expect(out.tail).toBe('reading src/ | thinking: check tests | writing the final summary');
    expect(out.output).toBeUndefined();
    expect(out.status).toBe('running');
  });

  test('child detail includes output only when asked', async () => {
    const out = await run({ spawnId: 'spn-2', output: true });
    expect(typeof out.output).toBe('string');
  });

  test('unknown spawnId lists the known ones', async () => {
    const out = await run({ spawnId: 'spn-404' });
    expect(out.error).toContain('spn-404');
    expect(out.error).toContain('spn-1 (explorer): running');
  });

  test('output without spawnId is rejected', async () => {
    const out = await run({ output: true });
    expect(out.error).toContain('output requires spawnId');
  });
});

describe('agents_status polling', () => {
  test('the third and later identical calls in one run carry the anti-poll note', async () => {
    const { tool, ctx } = statusTool();
    const first = (await tool.execute({}, ctx)) as Record<string, unknown>;
    const second = (await tool.execute({}, ctx)) as Record<string, unknown>;
    const third = (await tool.execute({}, ctx)) as Record<string, unknown>;
    const fourth = (await tool.execute({}, ctx)) as Record<string, unknown>;
    expect(first.note).toBeUndefined();
    expect(second.note).toBeUndefined();
    expect(third.note).toBe('the settle report wakes you — do not poll');
    expect(fourth.note).toBe('the settle report wakes you — do not poll');
  });

  test('streaks are per arguments: a different call does not inherit another streak', async () => {
    const { tool, ctx } = statusTool();
    await tool.execute({ spawnId: 'spn-1' }, ctx);
    await tool.execute({ spawnId: 'spn-1' }, ctx);
    const board = (await tool.execute({}, ctx)) as Record<string, unknown>;
    expect(board.note).toBeUndefined();
    const detail = (await tool.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(detail.note).toBe('the settle report wakes you — do not poll');
  });

  test('the counter lives with the tool set, so a rebuilt run starts fresh', async () => {
    const { tool, ctx } = statusTool();
    await tool.execute({}, ctx);
    await tool.execute({}, ctx);
    const third = (await tool.execute({}, ctx)) as Record<string, unknown>;
    expect(third.note).toBe('the settle report wakes you — do not poll');
    const fresh = statusTool();
    const board = (await fresh.tool.execute({}, fresh.ctx)) as Record<string, unknown>;
    expect(board.note).toBeUndefined();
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
    expect(status?.description).toContain('not to poll for completion');
    expect(status?.description).toContain('steering message');
  });
});
