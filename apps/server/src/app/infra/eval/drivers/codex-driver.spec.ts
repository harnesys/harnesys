import { describe, expect, test } from 'bun:test';
import { CodexDriver, codexArgv } from './codex-driver.ts';
import {
  codexExitFailure,
  createCodexParserState,
  parseCodexJsonl,
  parseCodexLine,
} from './codex-parser.ts';
import { parseCodexModels } from './codex-runtime.ts';

describe('CodexDriver', () => {
  test('pins argv, identity, and stderr exit classification', () => {
    expect(codexArgv('/pane')).toEqual([
      'codex',
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'workspace-write',
      '--ephemeral',
      '--ignore-user-config',
      '--color',
      'never',
      '-C',
      '/pane',
      '-',
    ]);
    expect(codexArgv('/pane', { model: 'gpt-5', effort: 'high' })).toEqual([
      'codex',
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'workspace-write',
      '--ephemeral',
      '--ignore-user-config',
      '--color',
      'never',
      '-m',
      'gpt-5',
      '-c',
      'model_reasoning_effort=high',
      '-C',
      '/pane',
      '-',
    ]);
    expect(codexArgv('/pane', { model: 'gpt-5' })).toEqual([
      'codex',
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'workspace-write',
      '--ephemeral',
      '--ignore-user-config',
      '--color',
      'never',
      '-m',
      'gpt-5',
      '-C',
      '/pane',
      '-',
    ]);
    const driver = new CodexDriver();
    expect(driver.id).toBe('codex');
    expect(driver.label).toBe('Codex');
    expect(codexExitFailure('Error: 401 Unauthorized')).toEqual({
      type: 'run.failed',
      code: 'runner_auth_required',
      message: 'Codex authentication required. Run `codex login` and retry.',
    });
    expect(codexExitFailure('unknown model "missing"')).toMatchObject({
      type: 'run.failed',
      code: 'runner_config_required',
    });
    const redacted = codexExitFailure('crash at /Users/alice/secret/state.json');
    expect(redacted).toMatchObject({ type: 'run.failed', code: 'runner_failed' });
    if (redacted.type === 'run.failed') {
      expect(redacted.message).not.toContain('/Users/alice/secret');
    }
  });

  test('maps golden codex exec JSONL items and notices', () => {
    const jsonl = [
      '{"type":"thread.started","thread_id":"t1"}',
      '{"type":"turn.started"}',
      '{"type":"item.started","item":{"id":"cmd1","type":"command_execution","command":"ls","status":"in_progress"}}',
      '{"type":"item.completed","item":{"id":"cmd1","type":"command_execution","command":"ls","aggregated_output":"ok\\n","exit_code":0,"status":"completed"}}',
      '{"type":"item.started","item":{"id":"cmd2","type":"command_execution","command":"false","status":"in_progress"}}',
      '{"type":"item.completed","item":{"id":"cmd2","type":"command_execution","command":"false","aggregated_output":"boom","exit_code":1,"status":"failed"}}',
      '{"type":"item.started","item":{"id":"fc1","type":"file_change","changes":["a.ts"],"status":"in_progress"}}',
      '{"type":"item.completed","item":{"id":"fc1","type":"file_change","changes":["a.ts"],"status":"completed"}}',
      '{"type":"item.started","item":{"id":"ws1","type":"web_search","call_id":"ws-search","query":"bun docs"}}',
      '{"type":"item.completed","item":{"id":"ws1","type":"web_search","call_id":"ws-search","query":"bun docs"}}',
      '{"type":"item.completed","item":{"id":"err1","type":"error","message":"retrying request"}}',
      '{"type":"error","message":"rate limited"}',
      '{"type":"item.started","item":{"id":"msg1","type":"agent_message","text":"partial"}}',
      '{"type":"item.completed","item":{"id":"msg1","type":"agent_message","text":"Hello"}}',
      '{"type":"item.completed","item":{"id":"r1","type":"reasoning","text":"Thinking"}}',
    ].join('\n');
    expect(parseCodexJsonl(jsonl)).toEqual([
      { type: 'tool.started', toolCallId: 'cmd1', name: 'shell', input: { command: 'ls' } },
      {
        type: 'tool.completed',
        toolCallId: 'cmd1',
        name: 'shell',
        ok: true,
        output: 'ok\n',
      },
      {
        type: 'tool.started',
        toolCallId: 'cmd2',
        name: 'shell',
        input: { command: 'false' },
      },
      {
        type: 'tool.completed',
        toolCallId: 'cmd2',
        name: 'shell',
        ok: false,
        output: 'boom',
        error: 'exit 1',
      },
      {
        type: 'tool.started',
        toolCallId: 'fc1',
        name: 'file_change',
        input: { changes: ['a.ts'] },
      },
      { type: 'tool.completed', toolCallId: 'fc1', name: 'file_change', ok: true },
      {
        type: 'tool.started',
        toolCallId: 'ws-search',
        name: 'web_search',
        input: { query: 'bun docs' },
      },
      { type: 'tool.completed', toolCallId: 'ws-search', name: 'web_search', ok: true },
      { type: 'run.notice', code: 'runner_warning', message: 'retrying request' },
      { type: 'run.notice', code: 'runner_retry', message: 'rate limited' },
      { type: 'text.delta', text: 'Hello' },
      { type: 'reasoning.delta', text: 'Thinking' },
    ]);
  });

  test('emits usage with last agent message and maps turn.failed', () => {
    const state = createCodexParserState();
    const completed = [
      {
        type: 'item.completed',
        item: { id: 'm1', type: 'agent_message', text: 'First answer' },
      },
      {
        type: 'turn.completed',
        usage: {
          input_tokens: 120,
          cached_input_tokens: 40,
          cache_write_input_tokens: 10,
          output_tokens: 30,
          reasoning_output_tokens: 7,
        },
      },
    ];
    const events: ReturnType<typeof parseCodexLine> = [];
    for (const line of completed) {
      events.push(...parseCodexLine(JSON.stringify(line), state));
    }
    expect(events).toEqual([
      { type: 'text.delta', text: 'First answer' },
      {
        type: 'usage',
        inputTokens: 120,
        outputTokens: 30,
        cacheReadTokens: 40,
        cacheWriteTokens: 10,
        reasoningTokens: 7,
        costUsd: null,
        costBasis: 'unavailable',
      },
      { type: 'run.completed', finalText: 'First answer' },
    ]);
    expect(
      parseCodexJsonl(
        '{"type":"turn.failed","error":{"message":"provider rejected request"}}',
        state,
      ),
    ).toEqual([
      {
        type: 'run.failed',
        code: 'runner_failed',
        message: 'provider rejected request',
      },
    ]);
  });

  test('emits null usage tokens when codex omits token counts', () => {
    expect(
      parseCodexLine(
        '{"type":"turn.completed","usage":{"cached_input_tokens":40}}',
        createCodexParserState(),
      ),
    ).toEqual([
      {
        type: 'usage',
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: 40,
        cacheWriteTokens: null,
        reasoningTokens: null,
        costUsd: null,
        costBasis: 'unavailable',
      },
      { type: 'run.completed', finalText: '' },
    ]);
  });
});

describe('parseCodexModels', () => {
  test('parses supported reasoning efforts and default effort', () => {
    const models = parseCodexModels(
      JSON.stringify({
        models: [
          {
            slug: 'gpt-5',
            display_name: 'GPT-5',
            visibility: 'list',
            priority: 1,
            supported_reasoning_levels: [
              { effort: 'low' },
              { effort: 'medium' },
              { effort: 'high' },
              { effort: 'xhigh' },
            ],
            default_reasoning_level: 'medium',
          },
          {
            slug: 'gpt-5-mini',
            display_name: 'GPT-5 mini',
            visibility: 'hide',
            priority: 0,
            default_reasoning_level: 'low',
          },
        ],
      }),
    );
    expect(models).toEqual([
      { id: 'gpt-5', label: 'GPT-5', efforts: ['low', 'medium', 'high', 'xhigh'] },
      { id: 'gpt-5-mini', label: 'GPT-5 mini', efforts: ['low'] },
    ]);
  });
});
