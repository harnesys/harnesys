import { describe, expect, test } from 'bun:test';
import type { BackgroundToolStatus, RunToolControl, ToolContext } from '../../ports/tools.ts';
import { createAgentsRunControlTools } from './run-control-tools.ts';

const STILL_RUNNING = 'still running — end your turn; the settle report wakes you';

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
  } as ToolContext;
  return {
    status: byName('agents_status'),
    send: byName('agents_send'),
    stop: byName('agents_stop'),
    ctx,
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

  test('a repeated board while the same children are still running returns counts only', async () => {
    const rows = ROWS.map((row) => ({ ...row }));
    const { status, ctx } = statusTool(rows);
    const first = (await status.execute({}, ctx)) as Record<string, unknown>;
    expect(Array.isArray(first.agents)).toBe(true);
    const second = (await status.execute({}, ctx)) as Record<string, unknown>;
    expect(second).toEqual({
      counts: { running: 1, done: 1, failed: 1 },
      allSettled: false,
      note: STILL_RUNNING,
    });
    expect(JSON.stringify(second)).not.toContain('reading src/');
    // A state change (the running child settles) unlocks the full snapshot again.
    const running = rows[0];
    if (running) {
      running.status = 'done';
    }
    const third = (await status.execute({}, ctx)) as Record<string, unknown>;
    expect(third.allSettled).toBe(true);
    expect(Array.isArray(third.agents)).toBe(true);
  });

  test('child detail keeps the full tail and omits output by default', async () => {
    const out = await run({ spawnId: 'spn-1' });
    expect(out.tail).toBe('reading src/ | thinking: check tests | writing the final summary');
    expect(out.output).toBeUndefined();
    expect(out.status).toBe('running');
  });

  test('a running child detail never includes output, even when asked', async () => {
    const out = await run({ spawnId: 'spn-1', output: true });
    expect(out.tail).toBe('reading src/ | thinking: check tests | writing the final summary');
    expect(out.output).toBeUndefined();
  });

  test('settled child detail includes output only when asked', async () => {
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
  test('repeats on a running child return only the still-running note', async () => {
    const { status, ctx } = statusTool();
    const first = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(first.tail).toBe('reading src/ | thinking: check tests | writing the final summary');
    const second = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(second).toEqual({
      spawnId: 'spn-1',
      status: 'running',
      note: STILL_RUNNING,
    });
    const withOutput = (await status.execute({ spawnId: 'spn-1', output: true }, ctx)) as Record<
      string,
      unknown
    >;
    expect(withOutput).toEqual({
      spawnId: 'spn-1',
      status: 'running',
      note: STILL_RUNNING,
    });
    const third = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(third).toEqual({
      spawnId: 'spn-1',
      status: 'running',
      note: STILL_RUNNING,
    });
  });

  test('observation is per spawnId: another child still gets its own snapshot', async () => {
    const { status, ctx } = statusTool();
    const firstChild = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(firstChild.tail).toBeDefined();
    const repeatChild = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<
      string,
      unknown
    >;
    expect(repeatChild.note).toBe(STILL_RUNNING);
    const settled = (await status.execute({ spawnId: 'spn-2', output: true }, ctx)) as Record<
      string,
      unknown
    >;
    expect(settled.status).toBe('done');
    expect(typeof settled.output).toBe('string');
  });

  test('agents_send resets the snapshot for that child and the board', async () => {
    const { status, send, ctx } = statusTool();
    await status.execute({}, ctx);
    await status.execute({}, ctx);
    const snapshot = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(snapshot.tail).toBeDefined();
    const repeat = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(repeat.note).toBe(STILL_RUNNING);
    const sent = (await send.execute({ spawnId: 'spn-1', text: 'focus on tests' }, ctx)) as Record<
      string,
      unknown
    >;
    expect(sent).toEqual({ ok: true });
    const refreshed = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(refreshed.tail).toBeDefined();
    const refreshedRepeat = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<
      string,
      unknown
    >;
    expect(refreshedRepeat.note).toBe(STILL_RUNNING);
    const board = (await status.execute({}, ctx)) as Record<string, unknown>;
    expect(Array.isArray(board.agents)).toBe(true);
  });

  test('agents_stop resets the snapshot for that child', async () => {
    const { status, stop, ctx } = statusTool();
    await status.execute({ spawnId: 'spn-1' }, ctx);
    const repeat = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(repeat.note).toBe(STILL_RUNNING);
    const stopped = (await stop.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(stopped).toEqual({ ok: true });
    const refreshed = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(refreshed.tail).toBeDefined();
  });

  test('a settled child keeps returning full output on every call', async () => {
    const { status, ctx } = statusTool();
    const first = (await status.execute({ spawnId: 'spn-2', output: true }, ctx)) as Record<
      string,
      unknown
    >;
    const second = (await status.execute({ spawnId: 'spn-2', output: true }, ctx)) as Record<
      string,
      unknown
    >;
    expect(typeof first.output).toBe('string');
    expect(second.output).toBe(first.output);
  });

  test('observation state lives with the tool set and is isolated per run', async () => {
    const { status, ctx } = statusTool();
    await status.execute({ spawnId: 'spn-1' }, ctx);
    const repeat = (await status.execute({ spawnId: 'spn-1' }, ctx)) as Record<string, unknown>;
    expect(repeat.note).toBe(STILL_RUNNING);
    const otherRun = (await status.execute({ spawnId: 'spn-1' }, {
      ...ctx,
      runId: 'run-2',
    } as ToolContext)) as Record<string, unknown>;
    expect(otherRun.tail).toBeDefined();
    const fresh = statusTool();
    const freshSnapshot = (await fresh.status.execute({ spawnId: 'spn-1' }, fresh.ctx)) as Record<
      string,
      unknown
    >;
    expect(freshSnapshot.tail).toBeDefined();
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
    expect(status?.description).toContain('still-running note');
  });

  test('the run-control tools declare delegation guidance', () => {
    for (const tool of createAgentsRunControlTools()) {
      expect(tool.guidance).toEqual(['delegation']);
    }
  });
});
