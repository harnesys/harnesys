import { describe, expect, test } from 'bun:test';
import type {
  ProcessJobRecord,
  ProcessJobRegistry,
  ProcessJobStartInput,
} from '../../domain/process-job.ts';
import type { ToolContext } from '../../ports/tools.ts';
import type { TerminalSessionPorts } from './terminal-targets.ts';
import { terminalTools } from './terminal-tools.ts';

function makeRegistry(): {
  registry: ProcessJobRegistry;
  starts: ProcessJobStartInput[];
  exit: (code: number | null) => void;
  setExited: (code: number | null) => void;
} {
  const starts: ProcessJobStartInput[] = [];
  let current: ProcessJobRecord = {
    id: 'job-1',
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
    write: () => true,
    rename: () => false,
    resize: () => false,
    subscribe: (_id, _onData, onExit) => {
      exitListener = onExit;
      return () => {
        exitListener = undefined;
      };
    },
    kill: () => true,
    delete: () => true,
    reapOrg: () => 0,
  };
  return {
    registry,
    starts,
    exit: (code) => {
      current = { ...current, status: 'exited', exitCode: code };
      exitListener?.(code);
    },
    setExited: (code) => {
      current = { ...current, status: 'exited', exitCode: code };
    },
  };
}

function ctx(): ToolContext {
  return {
    cwd: '/run',
    paths: { allow: [] },
    threadId: 'thread-1',
    agentId: 'agent-1',
  };
}

describe('terminal tools job ownership and reporting', () => {
  test('terminal_spawn registers notifyOnExit and reports exit with agent identity', async () => {
    const mock = makeRegistry();
    const reported: ProcessJobRecord[] = [];
    const ports: TerminalSessionPorts = {
      jobs: mock.registry,
      resolveOrgId: () => 'org-1',
      reportJobExit: (record) => reported.push(record),
    };
    const spawn = terminalTools(ports).find((tool) => tool.name === 'terminal_spawn');
    expect(spawn).toBeDefined();
    const result = (await spawn?.execute({ name: 'dev', command: 'bash' }, ctx())) as {
      sessionId: string;
    };
    expect(result.sessionId).toBe('job-1');
    expect(mock.starts[0]?.notifyOnExit).toBe(true);
    expect(mock.starts[0]?.origin).toBe('agent');
    expect(mock.starts[0]?.agentId).toBe('agent-1');
    expect(mock.starts[0]?.orgId).toBe('org-1');
    mock.exit(0);
    expect(reported).toHaveLength(1);
    expect(reported[0]?.status).toBe('exited');
  });

  test('terminal_read/write/kill reject jobs owned by another organization', async () => {
    const mock = makeRegistry();
    mock.registry.start({ cwd: '/run', command: 'bash', mode: 'pty', orgId: 'org-1' });
    const tools = terminalTools({ jobs: mock.registry, resolveOrgId: () => 'org-2' });
    const read = tools.find((tool) => tool.name === 'terminal_read');
    const kill = tools.find((tool) => tool.name === 'terminal_kill');
    const readResult = (await read?.execute({ session: 'job-1' }, ctx())) as {
      status: string;
      error?: string;
    };
    expect(readResult.status).toBe('missing');
    expect(readResult.error).toContain('unknown session');
    const killResult = (await kill?.execute({ session: 'job-1' }, ctx())) as {
      ok: boolean;
      status: string;
    };
    expect(killResult.ok).toBe(false);
    expect(killResult.status).toBe('missing');
  });
});
