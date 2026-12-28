// biome-ignore-all lint/style/noExcessiveLinesPerFile: runtime lifecycle, MCP scope and HITL coverage stays together
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HarnessRunInput, HarnessStreamEvent } from 'harnesys';
import { ScopedTokenStore } from '../mcp-server/scoped-token.ts';
import type { HarnessDriver, HarnessDriverSession, HarnessSessionInput } from './driver.ts';
import { mergeOpencodeConfigContent, opencodeMcpConfig } from './opencode-config.ts';
import { HarnessRegistry } from './registry.ts';
import { HarnessRuntimeService } from './runtime.ts';
import { HarnessSessionStore } from './session-store.ts';

function fakeLayout(dir: string) {
  return {
    home: () => dir,
    orgDir: (orgId: string) => join(dir, 'orgs', orgId),
    orgDataDir: (orgId: string) => join(dir, 'orgs', orgId, 'data'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(dir, 'orgs', orgId), { recursive: true });
    },
  } as never;
}

const TOOLCHAIN = {
  resolve: () => ({ pathEnv: process.env.PATH ?? '', dirs: [] }),
  overrides: () => ({}),
} as never;

function agentOf() {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'Do work' } },
    graph: { nodes: {}, edges: [] },
    engine: { kind: 'harness' as const, driver: 'fake' },
  };
}

function runInput(overrides: Partial<HarnessRunInput> = {}): HarnessRunInput {
  return {
    orgId: 'org-1',
    runId: 'run-1',
    threadId: 'thread-1',
    agent: agentOf(),
    driver: 'fake',
    input: { text: 'hello' },
    cwd: '/tmp',
    persistSession: true,
    ...overrides,
  };
}

class FakeSession implements HarnessDriverSession {
  readonly driverId = 'fake';
  closed = false;
  cancelled: string[] = [];
  turns: Array<{ input: unknown; resume: unknown }> = [];
  constructor(
    readonly nativeSessionId: string,
    private readonly events: HarnessStreamEvent[] = [{ type: 'run.completed', text: 'ok' }],
  ) {}

  async *runTurn(request: {
    input: { text: string } | null;
    resume?: { askId: string } | null;
  }): AsyncIterable<HarnessStreamEvent> {
    this.turns.push({ input: request.input, resume: request.resume });
    for (const event of this.events) {
      yield event;
    }
  }

  async respondPermission(): Promise<void> {}
  async cancel(reason: string): Promise<void> {
    this.cancelled.push(reason);
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

function driverOf(options?: {
  resumeFails?: boolean;
  events?: HarnessStreamEvent[];
  created?: HarnessSessionInput[];
  resumed?: Array<HarnessSessionInput & { nativeSessionId: string }>;
  sessions?: FakeSession[];
}) {
  const created = options?.created ?? [];
  const resumed = options?.resumed ?? [];
  const sessions = options?.sessions ?? [];
  const driver: HarnessDriver = {
    id: 'fake',
    label: 'Fake',
    probe: async () => ({ available: true }),
    async createSession(input) {
      created.push(input);
      const session = new FakeSession(`native-${sessions.length + 1}`, options?.events);
      sessions.push(session);
      return session;
    },
    async resumeSession(input) {
      resumed.push(input);
      if (options?.resumeFails === true) {
        throw new Error('resume failed');
      }
      const session = new FakeSession(input.nativeSessionId, options?.events);
      sessions.push(session);
      return session;
    },
  };
  return { driver, created, resumed, sessions };
}

async function collect(handle: {
  events: AsyncIterable<HarnessStreamEvent>;
}): Promise<HarnessStreamEvent[]> {
  const out: HarnessStreamEvent[] = [];
  for await (const event of handle.events) {
    out.push(event);
  }
  return out;
}

function runtimeOf(dir: string, driver: HarnessDriver) {
  return new HarnessRuntimeService({
    registry: new HarnessRegistry([driver]),
    store: new HarnessSessionStore(fakeLayout(dir)),
    layout: fakeLayout(dir),
    toolchain: TOOLCHAIN,
  });
}

describe('HarnessRuntimeService', () => {
  test('persists native session id and reuses the live session', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const fake = driverOf();
      const runtime = runtimeOf(dir, fake.driver);
      const first = await collect(await runtime.run(runInput()));
      expect(first.at(-1)).toMatchObject({ type: 'run.completed' });
      expect(fake.created).toHaveLength(1);
      expect(fake.sessions[0]?.nativeSessionId).toBe('native-1');
      const second = await collect(await runtime.run(runInput({ runId: 'run-2' })));
      expect(second.at(-1)).toMatchObject({ type: 'run.completed' });
      expect(fake.created).toHaveLength(1);
      expect(fake.resumed).toHaveLength(0);
      expect(fake.sessions[0]?.turns).toHaveLength(2);
      const store = new HarnessSessionStore(fakeLayout(dir));
      expect(store.get('org-1', 'thread-1', 'agent-1', 'fake')?.nativeSessionId).toBe('native-1');
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('resumes persisted session after restart and falls back to a fresh one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const first = driverOf();
      const runtime1 = runtimeOf(dir, first.driver);
      await collect(await runtime1.run(runInput()));
      await runtime1.closeAll();

      const second = driverOf();
      const runtime2 = runtimeOf(dir, second.driver);
      const events = await collect(await runtime2.run(runInput({ runId: 'run-2' })));
      expect(second.resumed).toHaveLength(1);
      expect(second.resumed[0]?.nativeSessionId).toBe('native-1');
      expect(events.some((event) => event.type === 'run.notice')).toBe(false);
      await runtime2.closeAll();

      const third = driverOf({ resumeFails: true });
      const runtime3 = runtimeOf(dir, third.driver);
      const fallback = await collect(await runtime3.run(runInput({ runId: 'run-3' })));
      expect(third.created).toHaveLength(1);
      expect(fallback[0]).toMatchObject({ type: 'run.notice', code: 'harness_session_reset' });
      expect(fallback.at(-1)).toMatchObject({ type: 'run.completed' });
      await runtime3.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('fails explicitly when a resume answer arrives after the session was lost', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const fake = driverOf();
      const runtime = runtimeOf(dir, fake.driver);
      const events = await collect(
        await runtime.run(
          runInput({
            input: null,
            resume: { askId: 'ask-1', payload: { approved: true } },
          }),
        ),
      );
      expect(events).toEqual([
        {
          type: 'run.failed',
          code: 'harness_session_lost',
          message: expect.stringContaining('lost while waiting for input'),
        },
      ]);
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('propagates effort, mode and options into the session input', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const fake = driverOf();
      const runtime = runtimeOf(dir, fake.driver);
      await collect(
        await runtime.run(
          runInput({
            effort: 'high',
            mode: 'plan',
            options: { approvalPolicy: 'never', sandbox: 'read-only' },
          }),
        ),
      );
      expect(fake.created[0]).toMatchObject({
        effort: 'high',
        mode: 'plan',
        options: { approvalPolicy: 'never', sandbox: 'read-only' },
      });
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('passes the resolved thread cwd into the driver session', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const fake = driverOf();
      const runtime = runtimeOf(dir, fake.driver);
      await collect(await runtime.run(runInput({ cwd: '/workspace/thread-location' })));
      expect(fake.created[0]?.cwd).toBe('/workspace/thread-location');
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('derives Harnesys MCP token scopes from mcpTools and mcpDenyTools options', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const layout = fakeLayout(dir);
      const fake = driverOf();
      const tokenStore = new ScopedTokenStore(layout);
      const runtime = new HarnessRuntimeService({
        registry: new HarnessRegistry([fake.driver]),
        store: new HarnessSessionStore(layout),
        layout,
        toolchain: TOOLCHAIN,
        mcpServer: { origin: 'http://harnesys.test/', tokenStore },
      });
      await collect(
        await runtime.run(
          runInput({
            options: {
              mcpTools: 'read_file, write_file read_file',
              mcpDenyTools: ['shell_exec', 'shell_exec', ''],
            },
          }),
        ),
      );
      const server = fake.created[0]?.mcpServers?.[0];
      expect(server).toMatchObject({
        name: 'harnesys',
        transport: 'http',
        url: 'http://harnesys.test/api/mcp/org-1',
      });
      const token = server?.headers?.Authorization?.replace(/^Bearer /, '') ?? '';
      const principal = await tokenStore.verify('org-1', token);
      expect(principal?.scopes).toEqual({
        allowTools: ['read_file', 'write_file'],
        denyTools: ['shell_exec'],
      });
      const tokens = await tokenStore.list('org-1');
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.scopes).toEqual({
        allowTools: ['read_file', 'write_file'],
        denyTools: ['shell_exec'],
      });
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('merges Harnesys MCP config into existing OpenCode config content', () => {
    const existing = JSON.stringify({
      theme: 'dark',
      mcp: { user: { type: 'local', command: ['user-mcp'] } },
    });
    const merged = JSON.parse(
      mergeOpencodeConfigContent(existing, {
        harnesys: { type: 'remote', url: 'http://harnesys.test/mcp' },
      }),
    ) as Record<string, unknown>;
    expect(merged.theme).toBe('dark');
    expect(merged.mcp).toEqual({
      user: { type: 'local', command: ['user-mcp'] },
      harnesys: { type: 'remote', url: 'http://harnesys.test/mcp' },
    });
    const fromMalformed = JSON.parse(
      mergeOpencodeConfigContent('{not json', { harnesys: { type: 'remote' } }),
    ) as Record<string, unknown>;
    expect(fromMalformed).toEqual({ mcp: { harnesys: { type: 'remote' } } });
  });

  test('exposes OpenCode MCP tools through Code Mode unless execute is disabled', () => {
    const servers = [
      {
        name: 'harnesys',
        transport: 'http' as const,
        url: 'http://harnesys.test/api/mcp/org-1',
        headers: { Authorization: 'Bearer hmt_test' },
      },
    ];
    const expected = {
      type: 'remote',
      url: 'http://harnesys.test/api/mcp/org-1',
      headers: { Authorization: 'Bearer hmt_test' },
      oauth: false,
    };
    expect(opencodeMcpConfig(servers, undefined).harnesys).toEqual(expected);
    expect(
      opencodeMcpConfig(servers, { builtinToolsMode: 'selected', builtinTools: ['read'] }).harnesys,
    ).toEqual({ ...expected, codemode: false });
    expect(opencodeMcpConfig(servers, { builtinToolsMode: 'none' }).harnesys).toEqual({
      ...expected,
      codemode: false,
    });
    expect(
      opencodeMcpConfig(servers, {
        builtinToolsMode: 'selected',
        builtinTools: ['read', 'execute'],
      }).harnesys,
    ).toEqual(expected);
  });

  test('ephemeral runs close their session and skip persistence', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const fake = driverOf();
      const runtime = runtimeOf(dir, fake.driver);
      await collect(await runtime.run(runInput({ persistSession: false })));
      expect(fake.sessions[0]?.closed).toBe(true);
      const store = new HarnessSessionStore(fakeLayout(dir));
      expect(store.get('org-1', 'thread-1', 'agent-1', 'fake')).toBeNull();
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('can disable Harnesys MCP entirely or expose only selected tools', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-harness-runtime-'));
    try {
      const layout = fakeLayout(dir);
      const fake = driverOf();
      const tokenStore = new ScopedTokenStore(layout);
      const runtime = new HarnessRuntimeService({
        registry: new HarnessRegistry([fake.driver]),
        store: new HarnessSessionStore(layout),
        layout,
        toolchain: TOOLCHAIN,
        mcpServer: { origin: 'http://harnesys.test/', tokenStore },
      });
      await collect(await runtime.run(runInput({ options: { mcpToolsMode: 'none' } })));
      expect(fake.created[0]?.mcpServers).toBeUndefined();
      expect(await tokenStore.list('org-1')).toHaveLength(0);

      await collect(
        await runtime.run(
          runInput({
            runId: 'run-2',
            threadId: 'thread-2',
            options: { mcpToolsMode: 'selected', mcpTools: ['read_file'], mcpDenyTools: [] },
          }),
        ),
      );
      const server = fake.created[1]?.mcpServers?.[0];
      const token = server?.headers?.Authorization?.replace(/^Bearer /, '') ?? '';
      const principal = await tokenStore.verify('org-1', token);
      expect(principal?.scopes).toEqual({ allowTools: ['read_file'] });

      await collect(
        await runtime.run(
          runInput({
            runId: 'run-3',
            threadId: 'thread-3',
            options: { mcpToolsMode: 'agent' },
          }),
        ),
      );
      const agentServer = fake.created[2]?.mcpServers?.[0];
      expect(agentServer?.name).toBe('harnesys');
      await runtime.closeAll();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
