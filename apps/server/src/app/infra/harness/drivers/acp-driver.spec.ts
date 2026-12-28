// biome-ignore-all lint/style/noExcessiveLinesPerFile: ACP protocol, mode and HITL coverage stays with the driver spec
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HarnessStreamEvent } from 'harnesys';
import { AcpDriver } from './acp-driver.ts';
import { commandFromInput } from './acp-protocol.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-acp-'));
  dirs.push(dir);
  return dir;
}

function fakeAcpScript(): string {
  return [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    "const readline = require('node:readline');",
    'const args = process.argv.slice(2);',
    "if (process.env.TEST_LOG) fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ argv: args }) + '\\n');",
    "if (args.includes('--version')) { console.log('acp-test 1.2.3'); process.exit(0); }",
    "const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');",
    'let promptId = null;',
    'let pendingPermission = false;',
    'let permissionResponse = null;',
    "const loadSupported = process.env.TEST_RESUME_MODE !== 'resume';",
    "const emitUpdate = (sessionId, update) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });",
    'const finishPrompt = () => {',
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: ' Done' } });",
    "  out({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn', usage: { inputTokens: 7, outputTokens: 3, totalTokens: 10, thoughtTokens: 1 } } });",
    '  promptId = null;',
    '};',
    'const startPrompt = () => {',
    "  if (process.env.TEST_HANG === '1') return;",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'Hel' } });",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'lo' } });",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'agent_thought_chunk', messageId: 'm1', content: { type: 'text', text: 'think' } });",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'tool_call', toolCallId: 'call1', name: 'read', title: 'Read file', kind: 'read', status: 'pending', rawInput: { path: 'a' } });",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'tool_call_update', toolCallId: 'call1', status: 'in_progress', content: [{ type: 'content', content: { type: 'text', text: 'partial' } }] });",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'tool_call_update', toolCallId: 'call1', status: 'completed', rawOutput: { ok: true } });",
    "  emitUpdate('sess-acp-1', { sessionUpdate: 'plan', entries: [{ content: 'step1', priority: 'high', status: 'pending' }] });",
    '  pendingPermission = true;',
    "  out({ jsonrpc: '2.0', id: 42, method: 'session/request_permission', params: { sessionId: 'sess-acp-1', toolCall: { toolCallId: 'call2', title: 'Write file', name: 'write', rawInput: { path: 'b' } }, options: [{ optionId: 'once', name: 'Allow once', kind: 'allow_once' }, { optionId: 'always', name: 'Allow always', kind: 'allow_always' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }] } });",
    '};',
    'const rl = readline.createInterface({ input: process.stdin });',
    "rl.on('line', (line) => {",
    '  const msg = JSON.parse(line);',
    "  if (process.env.TEST_LOG) fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ input: msg }) + '\\n');",
    "  if (msg.method === 'initialize') {",
    "    out({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: loadSupported, sessionCapabilities: { resume: {}, close: {} } }, agentInfo: { name: 'fake-acp', version: '1.2.3' } } });",
    '    return;',
    '  }',
    "  if (msg.method === 'session/new') { out({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-acp-1', ...(process.env.TEST_MODES === '1' ? { modes: { currentModeId: 'build', availableModes: [{ id: 'build', name: 'Build' }, { id: 'plan', name: 'Plan' }] } } : {}) } }); return; }",
    "  if (msg.method === 'session/set_mode') { out({ jsonrpc: '2.0', id: msg.id, result: {} }); return; }",
    "  if (msg.method === 'session/load') { emitUpdate('sess-old', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'history' } }); out({ jsonrpc: '2.0', id: msg.id, result: {} }); return; }",
    "  if (msg.method === 'session/resume') { out({ jsonrpc: '2.0', id: msg.id, result: {} }); return; }",
    "  if (msg.method === 'session/prompt') { promptId = msg.id; startPrompt(); return; }",
    "  if (msg.method === 'session/close') { out({ jsonrpc: '2.0', id: msg.id, result: {} }); return; }",
    '  if (msg.id === 42 && pendingPermission) {',
    '    pendingPermission = false;',
    '    permissionResponse = msg.result;',
    "    if (msg.result && msg.result.outcome && msg.result.outcome.outcome === 'selected') finishPrompt();",
    '    return;',
    '  }',
    '});',
    "rl.on('close', () => process.exit(0));",
  ].join('\n');
}

function baseInput(dir: string, script: string, overrides: Record<string, unknown> = {}) {
  const log = join(dir, 'log.jsonl');
  return {
    log,
    input: {
      orgId: 'org',
      threadId: 'thread',
      agentId: 'agent',
      cwd: dir,
      instructions: 'ignored',
      model: 'acp-model',
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: process.env.HOME ?? dir,
        TEST_LOG: log,
      },
      mcpServers: [
        {
          name: 'local',
          transport: 'stdio' as const,
          command: 'node',
          args: ['srv.js'],
          env: { A: '1' },
        },
        {
          name: 'remote',
          transport: 'http' as const,
          url: 'http://example.test/mcp',
          headers: { X: '1' },
        },
      ],
      persistSession: false,
      options: { command: [script, '--stdio'] },
      ...overrides,
    },
  };
}

function parseLog(log: string): Array<Record<string, unknown>> {
  return readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('AcpDriver', () => {
  test('negotiates ACP, maps updates/tools/plan, gates permission and resumes', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const driver = new AcpDriver({ id: 'acp-test', label: 'Test ACP' });
    expect(driver.id).toBe('acp-test');
    expect(driver.label).toBe('Test ACP');
    const session = await driver.createSession(input);
    try {
      expect(session.nativeSessionId).toBe('sess-acp-1');
      const first: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({ input: { text: 'hi' } })) {
        first.push(event);
      }
      expect(
        first.filter((event) => event.type === 'text-delta').map((event) => event.text),
      ).toEqual(['Hel', 'lo']);
      expect(
        first.some((event) => event.type === 'reasoning-delta' && event.text === 'think'),
      ).toBe(true);
      const tools = first.filter((event) => event.type === 'tool');
      expect(
        tools.some((event) => event.phase === 'requested' && event.toolCallId === 'call1'),
      ).toBe(true);
      expect(
        tools.some(
          (event) =>
            event.phase === 'streaming' &&
            event.toolCallId === 'call1' &&
            event.delta === 'partial',
        ),
      ).toBe(true);
      expect(
        tools.some(
          (event) =>
            event.phase === 'completed' &&
            event.toolCallId === 'call1' &&
            (event.output as Record<string, unknown>).ok === true,
        ),
      ).toBe(true);
      expect(tools.some((event) => event.phase === 'completed' && event.name === 'plan')).toBe(
        true,
      );
      expect(first.at(-1)).toEqual({
        type: 'ask',
        askId: '42',
        schema: {},
        source: 'permission',
        prompt: 'Write file',
        tool: { name: 'write', input: { path: 'b' }, toolCallId: 'call2' },
      });

      const second: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({
        input: null,
        resume: { askId: '42', payload: { approved: true } },
      })) {
        second.push(event);
      }
      expect(second.some((event) => event.type === 'text-delta' && event.text === ' Done')).toBe(
        true,
      );
      const usage = second.find((event) => event.type === 'model.usage');
      expect(usage?.type === 'model.usage' ? usage.usage : null).toMatchObject({
        promptTokens: 7,
        generatedTokens: 3,
        reasoningTokens: 1,
        totalTokens: 10,
      });
      const completed = second.find((event) => event.type === 'run.completed');
      expect(completed?.type === 'run.completed' ? completed.text : null).toBe('Hello Done');

      const entries = parseLog(log);
      expect(entries[0]?.argv).toEqual(['--stdio']);
      const inputs = entries
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.find((entry) => entry.method === 'initialize')?.params).toMatchObject({
        protocolVersion: 1,
        clientInfo: { name: 'harnesys' },
      });
      expect(inputs.find((entry) => entry.method === 'session/new')?.params).toEqual({
        cwd: dir,
        mcpServers: [
          {
            name: 'local',
            command: 'node',
            args: ['srv.js'],
            env: [{ name: 'A', value: '1' }],
          },
          {
            type: 'http',
            name: 'remote',
            url: 'http://example.test/mcp',
            headers: [{ name: 'X', value: '1' }],
          },
        ],
      });
      const permissionResponse = inputs.find((entry) => entry.id === 42);
      expect(permissionResponse?.result).toEqual({
        outcome: { outcome: 'selected', optionId: 'once' },
      });
    } finally {
      await session.close();
    }
  });

  test('rejects a permission request and resumes the same ACP session', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const driver = new AcpDriver();
    const session = await driver.createSession(input);
    try {
      const first: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({ input: { text: 'hi' } })) {
        first.push(event);
      }
      expect(first.at(-1)).toMatchObject({ type: 'ask', askId: '42' });
      const second: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({
        input: null,
        resume: { askId: '42', payload: { approved: false }, rejected: true, note: 'no' },
      })) {
        second.push(event);
      }
      expect(second.at(-1)).toMatchObject({ type: 'run.completed' });
      const inputs = parseLog(log)
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.find((entry) => entry.id === 42)?.result).toEqual({
        outcome: { outcome: 'selected', optionId: 'reject' },
      });
    } finally {
      await session.close();
    }
  });

  test('rejects an unknown permission ask after restart instead of hanging', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const { input } = baseInput(dir, script);
    const driver = new AcpDriver();
    const session = await driver.createSession(input);
    try {
      await expect(
        (async () => {
          for await (const _event of session.runTurn({
            input: null,
            resume: { askId: 'missing', payload: { approved: true } },
          })) {
            // consume
          }
        })(),
      ).rejects.toThrow(/No pending ACP permission request: missing/);
    } finally {
      await session.close();
    }
  });

  test('applies mode via session/set_mode only when the agent advertises modes', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const driver = new AcpDriver();
    for (const advertised of [true, false]) {
      const log = join(dir, `modes-${String(advertised)}.jsonl`);
      const { input } = baseInput(dir, script, {
        mode: 'plan',
        env: {
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          HOME: process.env.HOME ?? dir,
          TEST_LOG: log,
          ...(advertised ? { TEST_MODES: '1' } : {}),
        },
      });
      const session = await driver.createSession(input);
      try {
        const inputs = parseLog(log)
          .map((entry) => entry.input)
          .filter(
            (value): value is Record<string, unknown> =>
              typeof value === 'object' && value !== null,
          );
        const setMode = inputs.find((entry) => entry.method === 'session/set_mode');
        if (advertised) {
          expect(setMode?.params).toEqual({ sessionId: 'sess-acp-1', modeId: 'plan' });
        } else {
          expect(setMode).toBeUndefined();
        }
      } finally {
        await session.close();
      }
    }
  });

  test('validates ACP command option defensively', () => {
    const fallback = ['opencode', 'acp'];
    const inputOf = (command: unknown) => ({ options: { command } }) as never;
    expect(commandFromInput(inputOf(['/bin/agent', '--stdio']), fallback)).toEqual([
      '/bin/agent',
      '--stdio',
    ]);
    expect(commandFromInput(inputOf('/bin/agent --stdio'), fallback)).toEqual([
      '/bin/agent',
      '--stdio',
    ]);
    expect(commandFromInput(inputOf(['/bin/agent', 'bad\narg']), fallback)).toEqual(fallback);
    expect(commandFromInput(inputOf('bad\ncommand'), fallback)).toEqual(fallback);
    expect(commandFromInput(inputOf([]), fallback)).toEqual(fallback);
    expect(commandFromInput(inputOf('   '), fallback)).toEqual(fallback);
  });

  test('resumes via session/load and session/resume based on advertised capabilities', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const driver = new AcpDriver();
    for (const mode of ['load', 'resume'] as const) {
      const log = join(dir, `log-${mode}.jsonl`);
      const input = {
        orgId: 'org',
        threadId: 'thread',
        agentId: 'agent',
        cwd: dir,
        instructions: '',
        env: {
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          HOME: process.env.HOME ?? dir,
          TEST_LOG: log,
          ...(mode === 'resume' ? { TEST_RESUME_MODE: 'resume' } : {}),
        },
        persistSession: true,
        options: { command: [script] },
        resumeNativeSessionId: 'sess-old',
      };
      const session = await driver.resumeSession({ ...input, nativeSessionId: 'sess-old' });
      try {
        expect(session.nativeSessionId).toBe('sess-old');
        const inputs = parseLog(log)
          .map((entry) => entry.input)
          .filter(
            (value): value is Record<string, unknown> =>
              typeof value === 'object' && value !== null,
          );
        const method = mode === 'load' ? 'session/load' : 'session/resume';
        expect(inputs.find((entry) => entry.method === method)?.params).toMatchObject({
          sessionId: 'sess-old',
          cwd: dir,
          mcpServers: [],
        });
      } finally {
        await session.close();
      }
    }
  });

  test('cancel notifies session/cancel and ends the active turn', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script, {
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: process.env.HOME ?? dir,
        TEST_LOG: join(dir, 'log.jsonl'),
        TEST_HANG: '1',
      },
    });
    const driver = new AcpDriver();
    const session = await driver.createSession(input);
    try {
      const controller = new AbortController();
      const events: HarnessStreamEvent[] = [];
      const iterator = session.runTurn({ input: { text: 'hang' }, signal: controller.signal });
      setTimeout(() => controller.abort('stop'), 30);
      for await (const event of iterator) {
        events.push(event);
      }
      expect(
        events.some((event) => event.type === 'run.cancelled' && event.reason === 'stop'),
      ).toBe(true);
      await Bun.sleep(50);
      const inputs = parseLog(log)
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.some((entry) => entry.method === 'session/cancel')).toBe(true);
    } finally {
      await session.close();
    }
  });

  test('probes version', async () => {
    const dir = tempDir();
    const script = join(dir, 'acp-agent');
    writeFileSync(script, fakeAcpScript(), { mode: 0o755 });
    const driver = new AcpDriver({ command: [script] });
    expect(
      await driver.probe({ pathEnv: `${dir}:${process.env.PATH ?? ''}`, binaryPath: script }),
    ).toEqual({
      available: true,
      installedVersion: '1.2.3',
    });
  });
});
