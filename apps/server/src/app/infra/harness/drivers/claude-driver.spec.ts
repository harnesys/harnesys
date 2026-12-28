// biome-ignore-all lint/style/noExcessiveLinesPerFile: Claude argv, model and HITL coverage stays with the driver spec
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HarnessStreamEvent } from 'harnesys';
import { buildClaudeArgv, ClaudeDriver } from './claude-driver.ts';
import { parseClaudeModelsFrame } from './claude-protocol.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-claude-'));
  dirs.push(dir);
  return dir;
}

function scriptFromLines(lines: string[]): string {
  return lines.join('\n');
}

async function collect(iterable: AsyncIterable<HarnessStreamEvent>): Promise<HarnessStreamEvent[]> {
  const events: HarnessStreamEvent[] = [];
  for await (const event of iterable) {
    events.push(event);
  }
  return events;
}

function fakeClaudeScript(): string {
  return scriptFromLines([
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    "const readline = require('node:readline');",
    "if (process.env.TEST_LOG) fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ argv: process.argv.slice(2) }) + '\\n');",
    "if (process.argv.includes('--version')) { console.log('2.1.304 (Claude Code)'); process.exit(0); }",
    "if (process.argv.includes('auth')) { console.log(JSON.stringify({ loggedIn: process.env.TEST_AUTH !== 'off' })); process.exit(0); }",
    "const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');",
    'let pendingPermission = false;',
    'let pendingQuestion = false;',
    'let pendingElicit = false;',
    'const finish = () => {',
    "  out({ type: 'stream_event', session_id: 'sess-1', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ' Done' } } });",
    "  out({ type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1', result: 'Hello Done', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2 }, total_cost_usd: 0.01 });",
    '};',
    'const rl = readline.createInterface({ input: process.stdin });',
    "rl.on('line', (line) => {",
    '  const msg = JSON.parse(line);',
    "  if (process.env.TEST_LOG) fs.appendFileSync(process.env.TEST_LOG, JSON.stringify({ input: msg }) + '\\n');",
    "  if (msg.type === 'control_request' && msg.request && msg.request.subtype === 'initialize') {",
    "    out({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { models: [{ value: 'sonnet', resolvedModel: 'claude-sonnet', displayName: 'Sonnet' }] } } });",
    '    return;',
    '  }',
    "  if (msg.type === 'control_request' && msg.request && msg.request.subtype === 'interrupt') {",
    "    out({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: {} } });",
    '    return;',
    '  }',
    "  if (msg.type === 'user') {",
    '    const text = msg.message && msg.message.content && msg.message.content[0] && msg.message.content[0].text;',
    "    if (text === 'native-question') {",
    '      pendingQuestion = true;',
    "      out({ type: 'control_request', request_id: 'q-1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: [{ question: 'Pick a color?', header: 'Color', options: [{ label: 'Red', description: 'Red' }, { label: 'Blue', description: 'Blue' }], multiSelect: false }] }, tool_use_id: 'tool-q', requires_user_interaction: true } });",
    '      return;',
    '    }',
    "    if (text === 'elicit') {",
    '      pendingElicit = true;',
    "      out({ type: 'control_request', request_id: 'e-1', request: { subtype: 'elicitation', mcp_server_name: 'harnesys', message: 'Choose a color', mode: 'form', requested_schema: { type: 'object', properties: { answer: { type: 'string', title: 'Answer', enum: ['red', 'blue'], enumNames: ['Red', 'Blue'] } }, required: ['answer'] }, property_order: ['answer'] } });",
    '      return;',
    '    }',
    "    out({ type: 'system', subtype: 'init', session_id: 'sess-1', model: 'claude-sonnet' });",
    "    out({ type: 'stream_event', session_id: 'sess-1', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } } });",
    "    out({ type: 'stream_event', session_id: 'sess-1', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } } });",
    "    out({ type: 'stream_event', session_id: 'sess-1', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tool-1', name: 'Bash' } } });",
    "    out({ type: 'stream_event', session_id: 'sess-1', event: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{\"command\":\"ls\"}' } } });",
    "    out({ type: 'assistant', session_id: 'sess-1', message: { id: 'msg-1', model: 'claude-sonnet', content: [{ type: 'text', text: 'Hello' }, { type: 'tool_use', id: 'tool-1', name: 'Bash', input: { command: 'ls' } }, { type: 'tool_use', id: 'tool-2', name: 'Write', input: { file: 'a' } }] } });",
    "    out({ type: 'user', session_id: 'sess-1', message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'ls-ok' }] } });",
    '    pendingPermission = true;',
    "    out({ type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: 'Write', input: { file: 'a' }, tool_use_id: 'tool-2', decision_reason: 'Needs write' } });",
    '    return;',
    '  }',
    "  if (msg.type === 'control_response' && msg.response && msg.response.request_id === 'perm-1' && pendingPermission) {",
    '    pendingPermission = false;',
    '    finish();',
    '  }',
    "  if (msg.type === 'control_response' && msg.response && msg.response.request_id === 'q-1' && pendingQuestion) {",
    '    pendingQuestion = false;',
    '    finish();',
    '  }',
    "  if (msg.type === 'control_response' && msg.response && msg.response.request_id === 'e-1' && pendingElicit) {",
    '    pendingElicit = false;',
    '    finish();',
    '  }',
    '});',
    "rl.on('close', () => process.exit(0));",
  ]);
}

function baseInput(dir: string, script: string, overrides: Partial<Record<string, unknown>> = {}) {
  const log = join(dir, 'log.jsonl');
  return {
    log,
    input: {
      orgId: 'org',
      threadId: 'thread',
      agentId: 'agent',
      cwd: dir,
      instructions: 'be nice',
      model: 'sonnet',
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
      options: { binaryPath: script },
      ...overrides,
    },
  };
}

describe('ClaudeDriver', () => {
  test('builds argv without auto-approval and with resume, model, prompt, mcp and persistence flags', () => {
    const argv = buildClaudeArgv(
      {
        orgId: 'org',
        threadId: 't',
        agentId: 'a',
        cwd: '/tmp',
        instructions: 'rules',
        model: 'sonnet',
        env: {},
        persistSession: false,
        resumeNativeSessionId: 'native-1',
        mcpServers: [{ name: 'srv', transport: 'stdio', command: 'node', args: ['x.js'] }],
      },
      'claude',
    );
    expect(argv.slice(0, 8)).toEqual([
      'claude',
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
    ]);
    expect(argv).toContain('--permission-prompts');
    expect(argv).toContain('host');
    expect(argv[argv.indexOf('--permission-prompt-tool') + 1]).toBe('stdio');
    expect(argv).toContain('--resume');
    expect(argv[argv.indexOf('--resume') + 1]).toBe('native-1');
    expect(argv[argv.indexOf('--model') + 1]).toBe('sonnet');
    expect(argv[argv.indexOf('--append-system-prompt') + 1]).toBe('rules');
    expect(argv).toContain('--mcp-config');
    expect(JSON.parse(argv[argv.indexOf('--mcp-config') + 1] ?? '{}')).toEqual({
      mcpServers: { srv: { type: 'stdio', command: 'node', args: ['x.js'] } },
    });
    expect(argv).toContain('--strict-mcp-config');
    expect(argv).toContain('--no-session-persistence');
    expect(argv).not.toContain('--dangerously-skip-permissions');
  });

  test('adds effort, permission mode and validated options to argv', () => {
    const argv = buildClaudeArgv(
      {
        orgId: 'org',
        threadId: 't',
        agentId: 'a',
        cwd: '/tmp',
        instructions: 'rules',
        model: 'sonnet',
        effort: 'xhigh',
        mode: 'plan',
        env: {},
        persistSession: false,
        options: {
          allowedTools: ['Bash(git *)', 'Read'],
          disallowedTools: ['Write'],
          fallbackModel: 'haiku',
          bare: true,
          addDirs: ['/repo/a', '/repo/b'],
        },
      },
      'claude',
    );
    expect(argv[argv.indexOf('--effort') + 1]).toBe('xhigh');
    expect(argv[argv.indexOf('--permission-mode') + 1]).toBe('plan');
    expect(
      argv.slice(argv.indexOf('--allowed-tools') + 1, argv.indexOf('--allowed-tools') + 3),
    ).toEqual(['Bash(git *)', 'Read']);
    expect(argv[argv.indexOf('--disallowed-tools') + 1]).toBe('Write');
    expect(argv[argv.indexOf('--fallback-model') + 1]).toBe('haiku');
    expect(argv).toContain('--bare');
    expect(argv.filter((item) => item === '--add-dir')).toHaveLength(2);
    expect(argv[argv.indexOf('--add-dir') + 1]).toBe('/repo/a');
  });

  test('maps native built-in tool policies to --tools while keeping MCP tools', () => {
    const base = {
      orgId: 'org',
      threadId: 't',
      agentId: 'a',
      cwd: '/tmp',
      instructions: '',
      env: {},
      persistSession: false,
      mcpServers: [{ name: 'harnesys', transport: 'http' as const, url: 'http://x' }],
    };
    const none = buildClaudeArgv({ ...base, options: { builtinToolsMode: 'none' } }, 'claude');
    expect(none[none.indexOf('--tools') + 1]).toBe('');
    expect(none).toContain('--mcp-config');
    const selected = buildClaudeArgv(
      { ...base, options: { builtinToolsMode: 'selected', builtinTools: ['Read', 'Bash'] } },
      'claude',
    );
    expect(selected[selected.indexOf('--tools') + 1]).toBe('Read,Bash');
    const defaults = buildClaudeArgv({ ...base }, 'claude');
    expect(defaults).not.toContain('--tools');
  });

  test('drops invalid defensive Claude options instead of passing them through', () => {
    const argv = buildClaudeArgv(
      {
        orgId: 'org',
        threadId: 't',
        agentId: 'a',
        cwd: '/tmp',
        instructions: '',
        model: 'sonnet',
        effort: 'turbo',
        mode: 'evil-mode',
        env: {},
        persistSession: false,
        options: {
          allowedTools: [123, 'bad\narg', 'Read'],
          disallowedTools: 'bad\u0000tool',
          fallbackModel: 'bad model;rm',
          bare: 'yes',
          addDirs: ['', 'bad\tpath', '/repo/ok'],
        },
      },
      'claude',
    );
    expect(argv).not.toContain('--effort');
    expect(argv).not.toContain('--permission-mode');
    expect(argv).not.toContain('--fallback-model');
    expect(argv).not.toContain('--bare');
    expect(argv[argv.indexOf('--allowed-tools') + 1]).toBe('Read');
    expect(argv).not.toContain('--disallowed-tools');
    expect(argv.filter((item) => item === '--add-dir')).toHaveLength(1);
    expect(argv[argv.indexOf('--add-dir') + 1]).toBe('/repo/ok');
  });

  test('parses explicit Claude model efforts and default effort from initialize frame', () => {
    const line = JSON.stringify({
      type: 'control_response',
      response: {
        request_id: 'models-1',
        response: {
          models: [
            {
              value: 'opus',
              resolvedModel: 'claude-opus',
              displayName: 'Opus',
              efforts: ['low', 'high'],
              defaultEffort: 'high',
            },
          ],
        },
      },
    });
    expect(parseClaudeModelsFrame(line, 'models-1')).toEqual([
      {
        id: 'opus',
        label: 'Opus',
        model: 'claude-opus',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
      },
    ]);
  });

  test('streams partial deltas once, maps tools, pauses at permission and resumes via control_response', async () => {
    const dir = tempDir();
    const script = join(dir, 'claude');
    writeFileSync(script, fakeClaudeScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const driver = new ClaudeDriver();
    const session = await driver.createSession(input);
    try {
      const first: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({ input: { text: 'hi' } })) {
        first.push(event);
      }
      const textDeltas = first.filter((event) => event.type === 'text-delta');
      expect(textDeltas.map((event) => event.text)).toEqual(['Hel', 'lo']);
      const tools = first.filter((event) => event.type === 'tool');
      expect(
        tools.some((event) => event.phase === 'streaming' && event.toolCallId === 'tool-1'),
      ).toBe(true);
      expect(
        tools.some((event) => event.phase === 'requested' && event.toolCallId === 'tool-1'),
      ).toBe(true);
      expect(
        tools.some((event) => event.phase === 'requested' && event.toolCallId === 'tool-2'),
      ).toBe(true);
      expect(
        tools.some(
          (event) =>
            event.phase === 'completed' &&
            event.toolCallId === 'tool-1' &&
            event.output === 'ls-ok',
        ),
      ).toBe(true);
      expect(first.at(-1)).toEqual({
        type: 'ask',
        askId: 'perm-1',
        schema: {},
        source: 'permission',
        prompt: 'Needs write',
        tool: { name: 'Write', input: { file: 'a' }, toolCallId: 'tool-2' },
      });
      expect(session.nativeSessionId).toBe('sess-1');

      const second: HarnessStreamEvent[] = [];
      for await (const event of session.runTurn({
        input: null,
        resume: { askId: 'perm-1', payload: { approved: true } },
      })) {
        second.push(event);
      }
      expect(second.some((event) => event.type === 'text-delta' && event.text === ' Done')).toBe(
        true,
      );
      const usage = second.find((event) => event.type === 'model.usage');
      expect(usage?.type === 'model.usage' ? usage.usage : null).toMatchObject({
        model: 'claude-sonnet',
        promptTokens: 10,
        generatedTokens: 5,
        cacheReadTokens: 2,
        providerCostUsd: 0.01,
      });
      const completed = second.find((event) => event.type === 'run.completed');
      expect(completed?.type === 'run.completed' ? completed.text : null).toBe('Hello Done');

      const entries = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const argv = entries[0]?.argv as string[];
      expect(argv).toContain('--permission-prompts');
      expect(argv).toContain('--no-session-persistence');
      expect(argv).toContain('--model');
      const responses = entries
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        )
        .filter(
          (value) =>
            value.type === 'control_response' &&
            (value.response as Record<string, unknown>)?.request_id === 'perm-1',
        );
      expect(responses).toHaveLength(1);
      expect((responses[0]?.response as Record<string, unknown>)?.response).toMatchObject({
        behavior: 'allow',
        updatedInput: { file: 'a' },
        toolUseID: 'tool-2',
      });
    } finally {
      await session.close();
    }
  });

  test('maps native AskUserQuestion to an ask card and returns updatedInput answers', async () => {
    const dir = tempDir();
    const script = join(dir, 'claude');
    writeFileSync(script, fakeClaudeScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const session = await new ClaudeDriver().createSession(input);
    try {
      const first = await collect(session.runTurn({ input: { text: 'native-question' } }));
      expect(first.at(-1)).toEqual({
        type: 'ask',
        askId: 'q-1',
        schema: {
          type: 'object',
          options: [
            { id: 'Red', label: 'Red' },
            { id: 'Blue', label: 'Blue' },
          ],
        },
        source: 'ask_user',
        prompt: 'Pick a color?',
      });
      await collect(
        session.runTurn({
          input: null,
          resume: { askId: 'q-1', payload: { optionIds: ['Blue'] } },
        }),
      );
      const entries = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const response = entries
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        )
        .find(
          (value) =>
            value.type === 'control_response' &&
            (value.response as Record<string, unknown>)?.request_id === 'q-1',
        );
      expect((response?.response as Record<string, unknown>)?.response).toMatchObject({
        behavior: 'allow',
        updatedInput: { answers: { 'Pick a color?': 'Blue' } },
        toolUseID: 'tool-q',
      });
    } finally {
      await session.close();
    }
  });

  test('relays MCP elicitation requests as questions and returns accepted content', async () => {
    const dir = tempDir();
    const script = join(dir, 'claude');
    writeFileSync(script, fakeClaudeScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const session = await new ClaudeDriver().createSession(input);
    try {
      const first = await collect(session.runTurn({ input: { text: 'elicit' } }));
      expect(first.at(-1)).toEqual({
        type: 'ask',
        askId: 'e-1',
        schema: {
          type: 'object',
          options: [
            { id: 'red', label: 'Red' },
            { id: 'blue', label: 'Blue' },
          ],
        },
        source: 'ask_user',
        prompt: 'Choose a color',
      });
      await collect(
        session.runTurn({
          input: null,
          resume: { askId: 'e-1', payload: { optionIds: ['blue'] } },
        }),
      );
      const entries = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const response = entries
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        )
        .find(
          (value) =>
            value.type === 'control_response' &&
            (value.response as Record<string, unknown>)?.request_id === 'e-1',
        );
      expect((response?.response as Record<string, unknown>)?.response).toEqual({
        action: 'accept',
        content: { answer: 'blue' },
      });
    } finally {
      await session.close();
    }
  });

  test('rejects a permission request and resumes the same native session', async () => {
    const dir = tempDir();
    const script = join(dir, 'claude');
    writeFileSync(script, fakeClaudeScript(), { mode: 0o755 });
    const { input, log } = baseInput(dir, script);
    const driver = new ClaudeDriver();
    const session = await driver.createSession(input);
    try {
      const first = await collect(session.runTurn({ input: { text: 'hi' } }));
      expect(first.at(-1)).toEqual({
        type: 'ask',
        askId: 'perm-1',
        schema: {},
        source: 'permission',
        prompt: 'Needs write',
        tool: { name: 'Write', input: { file: 'a' }, toolCallId: 'tool-2' },
      });
      const second = await collect(
        session.runTurn({
          input: null,
          resume: { askId: 'perm-1', payload: { approved: false }, rejected: true, note: 'no' },
        }),
      );
      expect(second.some((event) => event.type === 'run.completed')).toBe(true);
      const entries = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const response = entries
        .map((entry) => entry.input)
        .filter(
          (value): value is Record<string, unknown> => typeof value === 'object' && value !== null,
        )
        .find(
          (value) =>
            value.type === 'control_response' &&
            (value.response as Record<string, unknown>)?.request_id === 'perm-1',
        );
      expect((response?.response as Record<string, unknown>)?.response).toMatchObject({
        behavior: 'deny',
        message: 'no',
      });
    } finally {
      await session.close();
    }
  });

  test('rejects an unknown permission ask after restart instead of hanging', async () => {
    const dir = tempDir();
    const script = join(dir, 'claude');
    writeFileSync(script, fakeClaudeScript(), { mode: 0o755 });
    const { input } = baseInput(dir, script);
    const driver = new ClaudeDriver();
    const session = await driver.createSession(input);
    try {
      await expect(
        collect(
          session.runTurn({
            input: null,
            resume: { askId: 'missing-ask', payload: { approved: true } },
          }),
        ),
      ).rejects.toThrow(/No pending Claude permission request: missing-ask/);
    } finally {
      await session.close();
    }
  });

  test('probes version/auth and lists models via initialize handshake', async () => {
    const dir = tempDir();
    const script = join(dir, 'claude');
    writeFileSync(script, fakeClaudeScript(), { mode: 0o755 });
    const driver = new ClaudeDriver();
    const environment = { pathEnv: `${dir}:${process.env.PATH ?? ''}`, binaryPath: script };
    expect(await driver.probe(environment)).toEqual({
      available: true,
      installedVersion: '2.1.304',
    });
    expect(await driver.listModels(environment)).toEqual([
      {
        id: 'sonnet',
        label: 'Sonnet',
        model: 'claude-sonnet',
        efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      },
    ]);
  });
});
