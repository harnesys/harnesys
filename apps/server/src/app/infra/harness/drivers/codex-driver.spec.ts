// biome-ignore-all lint/style/noExcessiveLinesPerFile: Codex protocol, options and HITL coverage stays with the driver spec
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HarnessStreamEvent } from 'harnesys';
import { CodexDriver } from './codex-driver.ts';
import {
  codexPermissionResult,
  codexThreadParams,
  mapCodexServerRequest,
} from './codex-protocol.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-codex-'));
  dirs.push(dir);
  return dir;
}

function fakeCodexScript(): string {
  return [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    "const readline = require('node:readline');",
    'const args = process.argv.slice(2);',
    "if (process.env.TEST_LOG) fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ argv: args }) + '\\n');",
    "if (args.includes('--version')) { console.log('codex-cli 0.163.0'); process.exit(0); }",
    "if (args[0] === 'login') { console.log(process.env.TEST_AUTH === 'off' ? 'Not logged in' : 'Logged in using ChatGPT'); process.exit(process.env.TEST_AUTH === 'off' ? 1 : 0); }",
    "const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');",
    "let threadId = 'thread-1';",
    'let pendingApproval = false;',
    'const finishTurn = () => {',
    "  out({ method: 'item/completed', params: { threadId, turnId: 'turn-1', completedAtMs: 9, item: { id: 'msg1', type: 'agentMessage', text: 'Hello' } } });",
    "  out({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-1', status: 'completed', items: [] } } });",
    '};',
    'const emitTurn = () => {',
    "  out({ method: 'turn/started', params: { threadId, turn: { id: 'turn-1', status: 'inProgress', items: [] } } });",
    "  out({ method: 'item/agentMessage/delta', params: { threadId, turnId: 'turn-1', itemId: 'msg1', delta: 'Hel' } });",
    "  out({ method: 'item/agentMessage/delta', params: { threadId, turnId: 'turn-1', itemId: 'msg1', delta: 'lo' } });",
    "  out({ method: 'item/reasoning/summaryTextDelta', params: { threadId, turnId: 'turn-1', itemId: 'r1', summaryIndex: 0, delta: 'think' } });",
    "  out({ method: 'item/started', params: { threadId, turnId: 'turn-1', startedAtMs: 1, item: { id: 'cmd1', type: 'commandExecution', command: 'ls', cwd: '/tmp', commandActions: [], status: 'inProgress' } } });",
    "  out({ method: 'item/completed', params: { threadId, turnId: 'turn-1', completedAtMs: 2, item: { id: 'cmd1', type: 'commandExecution', command: 'ls', cwd: '/tmp', commandActions: [], status: 'completed', aggregatedOutput: 'ok', exitCode: 0 } } });",
    "  out({ method: 'thread/tokenUsage/updated', params: { threadId, turnId: 'turn-1', tokenUsage: { last: { inputTokens: 11, outputTokens: 4, reasoningOutputTokens: 1, cachedInputTokens: 2, cacheWriteInputTokens: 0, totalTokens: 15 }, total: { inputTokens: 11, outputTokens: 4, reasoningOutputTokens: 1, cachedInputTokens: 2, cacheWriteInputTokens: 0, totalTokens: 15 } } } });",
    "  if (process.env.TEST_APPROVAL === '1') {",
    '    pendingApproval = true;',
    "    out({ id: 777, method: 'item/commandExecution/requestApproval', params: { itemId: 'cmd2', threadId, turnId: 'turn-1', startedAtMs: 3, command: 'rm -rf x', cwd: '/tmp', reason: 'Needs approval' } });",
    '    return;',
    '  }',
    '  finishTurn();',
    '};',
    'const rl = readline.createInterface({ input: process.stdin });',
    "rl.on('line', (line) => {",
    '  const msg = JSON.parse(line);',
    "  if (process.env.TEST_LOG) fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ input: msg }) + '\\n');",
    "  if (msg.method === 'initialize') { out({ id: msg.id, result: { userAgent: 'codex/0.163.0', codexHome: '/tmp', platformFamily: 'unix', platformOs: 'macos' } }); return; }",
    "  if (msg.method === 'thread/start') { out({ id: msg.id, result: { thread: { id: 'thread-1' }, model: 'gpt-test', approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: { type: 'workspaceWrite' }, cwd: '/tmp' } }); return; }",
    "  if (msg.method === 'thread/resume') { threadId = msg.params.threadId; out({ id: msg.id, result: { thread: { id: threadId }, model: 'gpt-test', approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: { type: 'workspaceWrite' }, cwd: '/tmp' } }); return; }",
    "  if (msg.method === 'turn/start') { out({ id: msg.id, result: { turn: { id: 'turn-1', status: 'inProgress', items: [] } } }); setTimeout(emitTurn, 15); return; }",
    "  if (msg.method === 'model/list') { out({ id: msg.id, result: { data: [{ id: 'gpt-test', model: 'gpt-test', displayName: 'GPT Test', description: 'test', supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'low' }, { reasoningEffort: 'high', description: 'high' }], defaultReasoningEffort: 'high', isDefault: true }] } }); return; }",
    '  if (msg.id === 777 && pendingApproval) {',
    '    pendingApproval = false;',
    "    const accepted = msg.result && msg.result.decision === 'accept';",
    "    out({ method: 'item/started', params: { threadId, turnId: 'turn-1', startedAtMs: 4, item: { id: 'cmd2', type: 'commandExecution', command: 'rm -rf x', cwd: '/tmp', commandActions: [], status: 'inProgress' } } });",
    "    out({ method: 'item/completed', params: { threadId, turnId: 'turn-1', completedAtMs: 5, item: { id: 'cmd2', type: 'commandExecution', command: 'rm -rf x', cwd: '/tmp', commandActions: [], status: accepted ? 'completed' : 'declined', aggregatedOutput: '', exitCode: accepted ? 0 : null } } });",
    '    finishTurn();',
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
      instructions: 'be careful',
      model: 'gpt-test',
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: process.env.HOME ?? dir,
        TEST_LOG: log,
        TEST_APPROVAL: '1',
      },
      mcpServers: [
        {
          name: 'local',
          transport: 'stdio' as const,
          command: 'node',
          args: ['srv.js'],
          env: { A: '1' },
        },
      ],
      persistSession: false,
      options: { binaryPath: script },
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

describe('CodexDriver', () => {
  test('initializes app-server, streams deltas/tools/usage, gates approval and resumes', async () => {
    const dir = tempDir();
    const script = join(dir, 'codex');
    writeFileSync(script, fakeCodexScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const driver = new CodexDriver();
    const session = await driver.createSession(input);
    try {
      expect(session.nativeSessionId).toBe('thread-1');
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
        tools.some((event) => event.phase === 'requested' && event.toolCallId === 'cmd1'),
      ).toBe(true);
      expect(
        tools.some((event) => event.phase === 'completed' && event.toolCallId === 'cmd1'),
      ).toBe(true);
      const usage = first.find((event) => event.type === 'model.usage');
      expect(usage?.type === 'model.usage' ? usage.usage : null).toMatchObject({
        model: 'gpt-test',
        promptTokens: 11,
        generatedTokens: 4,
        reasoningTokens: 1,
        cacheReadTokens: 2,
        totalTokens: 15,
      });
      expect(first.at(-1)).toMatchObject({
        type: 'ask',
        askId: '777',
        schema: {},
        source: 'permission',
        prompt: 'Needs approval',
        tool: { name: 'shell', toolCallId: 'cmd2' },
      });

      const second: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({
        input: null,
        resume: { askId: '777', payload: { approved: true } },
      })) {
        second.push(event);
      }
      expect(
        second.some(
          (event) =>
            event.type === 'tool' && event.phase === 'requested' && event.toolCallId === 'cmd2',
        ),
      ).toBe(true);
      expect(
        second.some(
          (event) =>
            event.type === 'tool' && event.phase === 'completed' && event.toolCallId === 'cmd2',
        ),
      ).toBe(true);
      const completed = second.find((event) => event.type === 'run.completed');
      expect(completed?.type === 'run.completed' ? completed.text : null).toBe('Hello');

      const entries = parseLog(log);
      expect(entries[0]?.argv).toEqual(['app-server', '--stdio']);
      const inputs = entries
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.find((entry) => entry.method === 'initialize')).toBeTruthy();
      const threadStart = inputs.find((entry) => entry.method === 'thread/start');
      expect(threadStart?.params).toMatchObject({
        cwd: dir,
        approvalPolicy: 'on-request',
        sandbox: 'workspace-write',
        model: 'gpt-test',
        developerInstructions: 'be careful',
        ephemeral: true,
        config: { 'mcp_servers.local': { command: 'node', args: ['srv.js'], env: { A: '1' } } },
      });
      const approvalResponse = inputs.find((entry) => entry.id === 777);
      expect(approvalResponse?.result).toEqual({ decision: 'accept' });
    } finally {
      await session.close();
    }
  });

  test('maps the native web_search policy into thread config', () => {
    const base = {
      orgId: 'org',
      threadId: 't',
      agentId: 'a',
      cwd: '/tmp',
      instructions: '',
      env: {},
      persistSession: true,
    };
    expect(
      codexThreadParams({ ...base, options: { builtinToolsMode: 'none' } }).config,
    ).toMatchObject({ web_search: 'disabled' });
    expect(
      codexThreadParams({
        ...base,
        options: { builtinToolsMode: 'selected', builtinTools: ['web_search'] },
      }).config,
    ).toBeUndefined();
    expect(
      codexThreadParams({
        ...base,
        options: { builtinToolsMode: 'selected', builtinTools: ['other'] },
      }).config,
    ).toMatchObject({ web_search: 'disabled' });
  });

  test('resumeSession calls thread/resume with the persisted thread id', async () => {
    const dir = tempDir();
    const script = join(dir, 'codex');
    writeFileSync(script, fakeCodexScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script, {
      resumeNativeSessionId: 'thread-old',
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: process.env.HOME ?? dir,
        TEST_LOG: join(dir, 'log.jsonl'),
      },
    });
    const driver = new CodexDriver();
    const session = await driver.resumeSession({ ...input, nativeSessionId: 'thread-old' });
    try {
      expect(session.nativeSessionId).toBe('thread-old');
      const events: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({ input: { text: 'again' } })) {
        events.push(event);
      }
      expect(events.some((event) => event.type === 'run.completed')).toBe(true);
      const inputs = parseLog(log)
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.find((entry) => entry.method === 'thread/resume')?.params).toMatchObject({
        threadId: 'thread-old',
        excludeTurns: true,
      });
    } finally {
      await session.close();
    }
  });

  test('rejects a permission request and resumes the same thread', async () => {
    const dir = tempDir();
    const script = join(dir, 'codex');
    writeFileSync(script, fakeCodexScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const driver = new CodexDriver();
    const session = await driver.createSession(input);
    try {
      const first: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({ input: { text: 'hi' } })) {
        first.push(event);
      }
      expect(first.at(-1)).toMatchObject({ type: 'ask', askId: '777' });
      const second: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({
        input: null,
        resume: { askId: '777', payload: { approved: false }, rejected: true, note: 'no' },
      })) {
        second.push(event);
      }
      expect(
        second.some(
          (event) =>
            event.type === 'tool' && event.phase === 'skipped' && event.toolCallId === 'cmd2',
        ),
      ).toBe(true);
      expect(second.some((event) => event.type === 'run.completed')).toBe(true);
      const inputs = parseLog(log)
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.find((entry) => entry.id === 777)?.result).toEqual({ decision: 'decline' });
    } finally {
      await session.close();
    }
  });

  test('rejects an unknown approval ask after restart instead of hanging', async () => {
    const dir = tempDir();
    const script = join(dir, 'codex');
    writeFileSync(script, fakeCodexScript(), { mode: 0o755 });
    const { input } = baseInput(dir, script);
    const driver = new CodexDriver();
    const session = await driver.createSession(input);
    try {
      await expect(
        (async () => {
          for await (const _event of session.runTurn({
            input: null,
            resume: { askId: '999', payload: { approved: true } },
          })) {
            // consume
          }
        })(),
      ).rejects.toThrow(/No pending Codex permission request: 999/);
    } finally {
      await session.close();
    }
  });

  test('passes effort to turn/start and validated approval/sandbox options to thread/start', async () => {
    const dir = tempDir();
    const script = join(dir, 'codex');
    writeFileSync(script, fakeCodexScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script, {
      effort: 'xhigh',
      options: { binaryPath: script, approvalPolicy: 'never', sandbox: 'read-only' },
    });
    const driver = new CodexDriver();
    const session = await driver.createSession(input);
    try {
      for await (const _event of session.runTurn({ input: { text: 'hi' } })) {
        // consume turn
      }
      const inputs = parseLog(log)
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        );
      expect(inputs.find((entry) => entry.method === 'thread/start')?.params).toMatchObject({
        approvalPolicy: 'never',
        sandbox: 'read-only',
      });
      expect(inputs.find((entry) => entry.method === 'turn/start')?.params).toMatchObject({
        effort: 'xhigh',
      });
    } finally {
      await session.close();
    }
  });

  test('falls back to safe thread defaults for invalid options', () => {
    expect(
      codexThreadParams({
        orgId: 'org',
        threadId: 't',
        agentId: 'a',
        cwd: '/tmp',
        instructions: '',
        env: {},
        persistSession: true,
        options: { approvalPolicy: 'on-failure', sandbox: 'unsafe' },
      }),
    ).toMatchObject({ approvalPolicy: 'on-request', sandbox: 'workspace-write' });
  });

  test('probes version/auth and lists models', async () => {
    const dir = tempDir();
    const script = join(dir, 'codex');
    writeFileSync(script, fakeCodexScript(), { mode: 0o755 });
    const driver = new CodexDriver();
    const environment = { pathEnv: `${dir}:${process.env.PATH ?? ''}`, binaryPath: script };
    expect(await driver.probe(environment)).toEqual({
      available: true,
      installedVersion: '0.163.0',
    });
    expect(await driver.listModels(environment)).toEqual([
      {
        id: 'gpt-test',
        label: 'GPT Test',
        model: 'gpt-test',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        default: true,
      },
    ]);
  });

  test('maps MCP elicitation requests to form asks and field-keyed answers', () => {
    const params = {
      threadId: 'thread-1',
      turnId: 'turn-1',
      serverName: 'harnesys',
      environmentId: null,
      mode: 'form',
      _meta: null,
      message: 'Choose a color',
      requestedSchema: {
        type: 'object',
        properties: {
          answer: {
            type: 'string',
            title: 'Answer',
            enum: ['red', 'blue'],
            enumNames: ['Red', 'Blue'],
          },
        },
        required: ['answer'],
      },
    };
    const mapping = mapCodexServerRequest('mcpServer/elicitation/request', params, 42);
    expect(mapping).toMatchObject({
      kind: 'elicitation',
      ask: {
        type: 'ask',
        askId: '42',
        source: 'ask_user',
        prompt: 'Choose a color',
        schema: {
          type: 'object',
          options: [
            { id: 'red', label: 'Red' },
            { id: 'blue', label: 'Blue' },
          ],
        },
      },
    });
    const result = codexPermissionResult('elicitation', params, {
      approved: true,
      payload: { optionIds: ['blue'] },
    });
    expect(result).toEqual({ action: 'accept', content: { answer: 'blue' } });

    const approvalParams = {
      ...params,
      message: 'allow tool:shell?',
      requestedSchema: {
        type: 'object',
        properties: { approved: { type: 'boolean', title: 'Approve' } },
        required: ['approved'],
      },
    };
    const approval = mapCodexServerRequest('mcpServer/elicitation/request', approvalParams, 43);
    expect(approval?.ask).toMatchObject({
      source: 'permission',
      prompt: 'allow tool:shell?',
    });
    expect(
      codexPermissionResult('elicitation', approvalParams, {
        approved: true,
        payload: { approved: true },
      }),
    ).toEqual({ action: 'accept', content: { approved: true } });
  });
});
