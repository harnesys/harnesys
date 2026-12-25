import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import { pollObservationsOf } from '../../domain/poll-guard.ts';
import type {
  ProcessJobRecord,
  ProcessJobRegistry,
  ProcessJobStartInput,
} from '../../domain/process-job.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import type { TerminalSessionPorts } from './terminal-targets.ts';
import { terminalTools } from './terminal-tools.ts';

const OLD_NAMES = ['spawn', 'write', 'read', 'kill', 'list'].map((action) => `terminal_${action}`);

function makeRegistry(): {
  registry: ProcessJobRegistry;
  starts: ProcessJobStartInput[];
  writes: Array<{ id: string; data: string }>;
  kills: string[];
  exit: (code: number | null) => void;
  setExited: (code: number | null) => void;
} {
  const starts: ProcessJobStartInput[] = [];
  const writes: Array<{ id: string; data: string }> = [];
  const kills: string[] = [];
  let current: ProcessJobRecord = {
    id: 'job-1',
    orgId: 'org-1',
    cwd: '/run',
    mode: 'pty',
    title: 'bash',
    command: 'bash',
    status: 'running',
    exitCode: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  let exitListener: ((code: number | null) => void) | undefined;
  const registry: ProcessJobRegistry = {
    start: (input) => {
      starts.push(input);
      current = {
        ...current,
        ...(input.orgId === undefined ? {} : { orgId: input.orgId }),
        ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
        ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
        ...(input.origin === undefined ? {} : { origin: input.origin }),
        ...(input.notifyOnExit === undefined ? {} : { notifyOnExit: input.notifyOnExit }),
      };
      return current;
    },
    get: () => current,
    getByName: () => null,
    list: () => [current],
    read: () => ({ text: 'hello\n', nextSince: 6, truncated: false }),
    readStreams: () => ({ stdout: 'hello\n', stderr: '' }),
    write: (id, data) => {
      writes.push({ id, data });
      return true;
    },
    rename: () => false,
    resize: () => false,
    subscribe: (_id, _onData, onExit) => {
      exitListener = onExit;
      return () => {
        exitListener = undefined;
      };
    },
    kill: (id) => {
      kills.push(id);
      return true;
    },
    delete: () => true,
    reapOrg: () => 0,
  };
  return {
    registry,
    starts,
    writes,
    kills,
    exit: (code) => {
      current = { ...current, status: 'exited', exitCode: code };
      exitListener?.(code);
    },
    setExited: (code) => {
      current = { ...current, status: 'exited', exitCode: code };
    },
  };
}

function ctx(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    cwd: '/run',
    paths: { allow: [] },
    threadId: 'thread-1',
    agentId: 'agent-1',
    ...overrides,
  };
}

function terminalTool(ports: TerminalSessionPorts): ToolDefinition {
  const found = terminalTools(ports).find((tool) => tool.name === 'terminal');
  if (found === undefined) {
    throw new Error('terminal tool not registered');
  }
  return found;
}

describe('terminal action tool', () => {
  test('replaces the five terminal tools with one flat action schema', () => {
    const tools = terminalTools({ jobs: makeRegistry().registry });
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('terminal');
    for (const old of OLD_NAMES) {
      expect(names).not.toContain(old);
    }
    const schema = terminalTool({ jobs: makeRegistry().registry }).input as {
      properties: Record<string, unknown>;
      required?: string[];
      oneOf?: unknown;
      anyOf?: unknown;
    };
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema).not.toHaveProperty('anyOf');
    expect(schema.required).toEqual(['action']);
    expect((schema.properties.action as { enum?: string[] }).enum).toEqual([
      'spawn',
      'write',
      'read',
      'kill',
      'list',
    ]);
    for (const field of [
      'session',
      'sessionId',
      'jobId',
      'name',
      'command',
      'target',
      'mode',
      'sticky',
      'data',
      'since',
      'until',
      'timeout_ms',
    ]) {
      expect(schema.properties).toHaveProperty(field);
    }
    expect(validateToolInput(schema, { action: 'spawn', command: 'bash', name: 'dev' }).ok).toBe(
      true,
    );
    expect(validateToolInput(schema, { action: 'read', session: 'job-1' }).ok).toBe(true);
    expect(validateToolInput(schema, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(schema, { action: 'bogus' }).ok).toBe(false);
  });

  test('action spawn registers notifyOnExit and reports exit with agent identity', async () => {
    const mock = makeRegistry();
    const reported: ProcessJobRecord[] = [];
    const ports: TerminalSessionPorts = {
      jobs: mock.registry,
      resolveOrgId: () => 'org-1',
      reportJobExit: (record) => reported.push(record),
    };
    const tool = terminalTool(ports);
    const result = (await tool.execute(
      { action: 'spawn', name: 'dev', command: 'bash' },
      ctx(),
    )) as { sessionId: string; status?: string };
    expect(result.sessionId).toBe('job-1');
    expect(result.status).toBe('running');
    expect(mock.starts[0]?.notifyOnExit).toBe(true);
    expect(mock.starts[0]?.origin).toBe('agent');
    expect(mock.starts[0]?.agentId).toBe('agent-1');
    expect(mock.starts[0]?.orgId).toBe('org-1');
    mock.exit(0);
    expect(reported).toHaveLength(1);
    expect(reported[0]?.status).toBe('exited');
  });

  test('action spawn rejects container PTY and missing command with actionable errors', async () => {
    const mock = makeRegistry();
    const tool = terminalTool({ jobs: mock.registry });
    const missing = (await tool.execute({ action: 'spawn' }, ctx())) as { error?: string };
    expect(missing.error).toContain('action "spawn" requires command');
    expect(mock.starts).toHaveLength(0);
    const container = (await tool.execute(
      { action: 'spawn', command: 'bash', target: { kind: 'container', containerId: 'c1' } },
      ctx(),
    )) as { error?: string };
    expect(container.error).toBe('container mode does not support pty sessions');
    expect(mock.starts).toHaveLength(0);
  });

  test('action write writes stdin and resets the terminal read poll guard', async () => {
    const mock = makeRegistry();
    const resets: Array<{ tool: string; target?: string }> = [];
    const tool = terminalTool({
      jobs: mock.registry,
      resolveOrgId: () => 'org-1',
    });
    const result = (await tool.execute(
      { action: 'write', session: 'job-1', data: 'hello\n' },
      ctx({
        pollGuard: {
          check: () => ({ allow: true }),
          reset: (name, target) => resets.push({ tool: name, target }),
        },
      }),
    )) as { sessionId: string; ok: boolean };
    expect(result).toEqual({ sessionId: 'job-1', ok: true });
    expect(mock.writes).toEqual([{ id: 'job-1', data: 'hello\n' }]);
    expect(resets).toEqual([{ tool: 'terminal', target: 'job-1' }]);
    const alias = (await tool.execute(
      { action: 'write', sessionId: 'job-1', data: 'a' },
      ctx(),
    )) as { ok: boolean };
    expect(alias.ok).toBe(true);
  });

  test('action read returns output and action list maps sessions with poll metadata', async () => {
    const mock = makeRegistry();
    const tool = terminalTool({ jobs: mock.registry, resolveOrgId: () => 'org-1' });
    const read = (await tool.execute({ action: 'read', jobId: 'job-1' }, ctx())) as {
      sessionId: string;
      status: string;
      output: string;
    };
    expect(read.sessionId).toBe('job-1');
    expect(read.status).toBe('running');
    expect(read.output).toBe('hello\n');
    expect(pollObservationsOf(read)?.map((entry) => entry.target)).toEqual(['job-1']);
    const list = (await tool.execute({ action: 'list' }, ctx())) as {
      sessions: Array<{
        sessionId: string;
        status: string;
        origin: string;
        target: string;
      }>;
    };
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0]).toMatchObject({
      sessionId: 'job-1',
      status: 'running',
      origin: 'user',
      target: 'host',
    });
    expect(pollObservationsOf(list)?.map((entry) => entry.target)).toEqual(['terminal:list']);
  });

  test('action kill stops the session and returns ok with status', async () => {
    const mock = makeRegistry();
    const tool = terminalTool({ jobs: mock.registry, resolveOrgId: () => 'org-1' });
    const result = (await tool.execute({ action: 'kill', session: 'job-1' }, ctx())) as {
      sessionId: string;
      status: string;
      ok: boolean;
    };
    expect(result).toEqual({ sessionId: 'job-1', status: 'running', ok: true });
    expect(mock.kills).toEqual(['job-1']);
  });

  test('read/write/kill reject jobs owned by another organization', async () => {
    const mock = makeRegistry();
    mock.registry.start({ cwd: '/run', command: 'bash', mode: 'pty', orgId: 'org-1' });
    const tool = terminalTool({ jobs: mock.registry, resolveOrgId: () => 'org-2' });
    const readResult = (await tool.execute({ action: 'read', session: 'job-1' }, ctx())) as {
      status: string;
      error?: string;
    };
    expect(readResult.status).toBe('missing');
    expect(readResult.error).toContain('unknown session');
    const writeResult = (await tool.execute(
      { action: 'write', session: 'job-1', data: 'x' },
      ctx(),
    )) as { ok: boolean; error?: string };
    expect(writeResult.ok).toBe(false);
    expect(writeResult.error).toContain('unknown session');
    const killResult = (await tool.execute({ action: 'kill', session: 'job-1' }, ctx())) as {
      ok: boolean;
      status: string;
    };
    expect(killResult.ok).toBe(false);
    expect(killResult.status).toBe('missing');
    expect(mock.writes).toHaveLength(0);
    expect(mock.kills).toHaveLength(0);
  });

  test('unknown action returns an error naming the valid actions', async () => {
    const mock = makeRegistry();
    const result = (await terminalTool({ jobs: mock.registry }).execute(
      { action: 'attach' },
      ctx(),
    )) as { error?: string };
    expect(result.error).toContain('unknown action: "attach"');
    expect(result.error).toContain('spawn, write, read, kill, list');
    expect(mock.starts).toHaveLength(0);
  });

  test('missing action-specific fields return actionable errors', async () => {
    const mock = makeRegistry();
    const tool = terminalTool({ jobs: mock.registry });
    const write = (await tool.execute({ action: 'write', data: 'x' }, ctx())) as {
      error?: string;
    };
    expect(write.error).toContain('action "write" requires session');
    const writeData = (await tool.execute({ action: 'write', session: 'job-1' }, ctx())) as {
      error?: string;
    };
    expect(writeData.error).toContain('action "write" requires data');
    const read = (await tool.execute({ action: 'read' }, ctx())) as {
      status?: string;
      error?: string;
    };
    expect(read.status).toBe('missing');
    expect(read.error).toContain('action "read" requires session');
    const kill = (await tool.execute({ action: 'kill' }, ctx())) as {
      ok?: boolean;
      error?: string;
    };
    expect(kill.ok).toBe(false);
    expect(kill.error).toContain('action "kill" requires session');
  });

  test('side effects and ssh gate follow the action', async () => {
    const ports: TerminalSessionPorts = {
      jobs: makeRegistry().registry,
      sshHostApproved: () => false,
    };
    const tool = terminalTool(ports);
    expect(tool.sideEffect).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'read' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'list' })).toBe('read');
    expect(tool.sideEffectFor?.({ action: 'spawn' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'write' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'kill' })).toBe('write');
    const sshTarget = { kind: 'ssh', host: 'rig' };
    expect(
      await tool.gate?.({ action: 'read', target: sshTarget }, { cwd: '/run' }),
    ).toBeUndefined();
    expect(await tool.gate?.({ action: 'spawn', target: sshTarget }, { cwd: '/run' })).toEqual({
      decision: 'ask',
    });
  });
});
