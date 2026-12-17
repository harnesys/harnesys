import { describe, expect, test } from 'bun:test';
import { parseOpencodeModelsCacheMetadata } from './opencode-catalog.ts';
import { OpencodeDriver, opencodeArgv } from './opencode-driver.ts';
import {
  createOpencodeParserState,
  parseOpencodeJsonl,
  parseOpencodeLine,
  synthesizeOpencodeTerminal,
} from './opencode-parser.ts';
import { parseOpencodeModels } from './opencode-runtime.ts';

describe('OpencodeDriver', () => {
  test('pins argv after -- and identity', () => {
    expect(opencodeArgv('write "; rm -rf /"')).toEqual([
      'opencode',
      'run',
      '--standalone',
      '--format',
      'json',
      '--auto',
      '--thinking',
      '--archived',
      '--',
      'write "; rm -rf /"',
    ]);
    expect(opencodeArgv('prompt', { model: 'provider/model' })).toEqual([
      'opencode',
      'run',
      '--standalone',
      '--format',
      'json',
      '--auto',
      '--thinking',
      '--archived',
      '-m',
      'provider/model',
      '--',
      'prompt',
    ]);
    expect(opencodeArgv('prompt', { model: 'provider/model', variant: 'high' })).toEqual([
      'opencode',
      'run',
      '--standalone',
      '--format',
      'json',
      '--auto',
      '--thinking',
      '--archived',
      '-m',
      'provider/model#high',
      '--',
      'prompt',
    ]);
    expect(opencodeArgv('prompt', { model: 'provider/model#low', variant: 'high' })).toEqual([
      'opencode',
      'run',
      '--standalone',
      '--format',
      'json',
      '--auto',
      '--thinking',
      '--archived',
      '-m',
      'provider/model#high',
      '--',
      'prompt',
    ]);
    const driver = new OpencodeDriver();
    expect(driver.id).toBe('opencode');
    expect(driver.label).toBe('OpenCode');
  });

  test('maps golden v2.6.1 JSONL without duplicate tool start or completion', () => {
    const jsonl = [
      '{"type":"step_start","part":{"type":"step-start"}}',
      '{"type":"reasoning","part":{"type":"reasoning","text":"Think"}}',
      '{"type":"text","part":{"type":"text","text":"Hello "}}',
      '{"type":"tool_use","part":{"id":"call_1","tool":"bash","state":{"status":"running","input":{"command":"ls"}}}}',
      '{"type":"tool_use","part":{"id":"call_1","tool":"bash","state":{"status":"running","input":{"command":"ls"}}}}',
      '{"type":"tool_use","part":{"id":"call_1","tool":"bash","state":{"status":"completed","input":{"command":"ls"},"output":"ok"}}}',
      '{"type":"tool_use","part":{"id":"call_1","tool":"bash","state":{"status":"completed","input":{"command":"ls"},"output":"ok"}}}',
      '{"type":"tool_use","part":{"id":"call_2","tool":"read","state":{"status":"error","input":{"path":"x"},"error":"ENOENT"}}}',
      '{"type":"tool_use","part":{"id":"call_3","tool":"write","state":{"status":"in_progress","input":{"path":"y"}}}}',
      '{"type":"text","part":{"type":"text","text":"world"}}',
      '{"type":"step_finish","part":{"reason":"stop","cost":0.0123,"tokens":{"input":100,"output":20,"reasoning":5,"cache":{"read":10,"write":2}}}}',
    ].join('\n');
    const state = createOpencodeParserState();
    expect(parseOpencodeJsonl(jsonl, state)).toEqual([
      { type: 'reasoning.delta', text: 'Think' },
      { type: 'text.delta', text: 'Hello ' },
      {
        type: 'tool.started',
        toolCallId: 'call_1',
        name: 'bash',
        input: { command: 'ls' },
      },
      {
        type: 'tool.completed',
        toolCallId: 'call_1',
        name: 'bash',
        ok: true,
        output: 'ok',
      },
      {
        type: 'tool.started',
        toolCallId: 'call_2',
        name: 'read',
        input: { path: 'x' },
      },
      {
        type: 'tool.completed',
        toolCallId: 'call_2',
        name: 'read',
        ok: false,
        error: 'ENOENT',
      },
      {
        type: 'tool.started',
        toolCallId: 'call_3',
        name: 'write',
        input: { path: 'y' },
      },
      { type: 'text.delta', text: 'world' },
      {
        type: 'usage',
        inputTokens: 100,
        outputTokens: 20,
        cacheReadTokens: 10,
        cacheWriteTokens: 2,
        reasoningTokens: 5,
        costUsd: 0.0123,
        costBasis: 'notional',
      },
    ]);
    expect(state.finalText).toBe('Hello world');
    expect(state.lastStepReason).toBe('stop');
  });

  test('reports missing step_finish cost as unavailable', () => {
    const state = createOpencodeParserState();
    const events = parseOpencodeLine(
      '{"type":"step_finish","part":{"reason":"length","tokens":{"input":5,"output":1}}}',
      state,
    );
    expect(events).toEqual([
      {
        type: 'usage',
        inputTokens: 5,
        outputTokens: 1,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        reasoningTokens: null,
        costUsd: null,
        costBasis: 'unavailable',
      },
    ]);
    expect(state.lastStepReason).toBe('length');
    const missingTokens = parseOpencodeLine(
      '{"type":"step_finish","part":{"reason":"length","tokens":{"input":5}}}',
      createOpencodeParserState(),
    );
    expect(missingTokens).toEqual([
      {
        type: 'usage',
        inputTokens: 5,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        reasoningTokens: null,
        costUsd: null,
        costBasis: 'unavailable',
      },
    ]);
  });

  test('synthesizes exactly one terminal event from exit, stop reason, and stderr', () => {
    expect(
      synthesizeOpencodeTerminal({
        exit: { code: 0, signal: null },
        reason: 'stop',
        finalText: 'Done',
        stderr: '',
      }),
    ).toEqual({ type: 'run.completed', finalText: 'Done' });
    expect(
      synthesizeOpencodeTerminal({
        exit: { code: 0, signal: null },
        reason: 'length',
        finalText: 'Partial',
        stderr: '',
      }),
    ).toEqual({
      type: 'run.failed',
      code: 'runner_no_terminal',
      message: 'process exited without a stop step_finish',
    });
    expect(
      synthesizeOpencodeTerminal({
        exit: { code: 1, signal: null },
        reason: null,
        finalText: '',
        stderr: 'Error: 401 Unauthorized',
      }),
    ).toEqual({
      type: 'run.failed',
      code: 'runner_auth_required',
      message: 'OpenCode authentication required. Run `opencode auth login` and retry.',
    });
    const configFailure = synthesizeOpencodeTerminal({
      exit: { code: 1, signal: null },
      reason: null,
      finalText: '',
      stderr: 'no default model configured at /Users/alice/opencode.json',
    });
    expect(configFailure).toMatchObject({ type: 'run.failed', code: 'runner_config_required' });
    if (configFailure.type === 'run.failed') {
      expect(configFailure.message).toContain(
        'Configure a default OpenCode model/provider in OpenCode first',
      );
      expect(configFailure.message).not.toContain('/Users/alice/opencode.json');
    }
    expect(
      synthesizeOpencodeTerminal({
        exit: { code: 2, signal: null },
        reason: null,
        finalText: '',
        stderr: 'boom',
      }),
    ).toEqual({ type: 'run.failed', code: 'runner_failed', message: 'OpenCode failed: boom' });
  });
});

describe('parseOpencodeModels', () => {
  test('accepts tilde and plus model ids from the OpenCode catalog', () => {
    const models = parseOpencodeModels(
      [
        'openrouter/~anthropic/claude-sonnet-4',
        'openrouter/anthropic/claude-sonnet-4',
        'custom/provider+model',
        '',
      ].join('\n'),
    );
    expect(models.map((model) => model.id)).toEqual([
      'openrouter/~anthropic/claude-sonnet-4',
      'openrouter/anthropic/claude-sonnet-4',
      'custom/provider+model',
    ]);
    expect(models.every((model) => model.variants === undefined)).toBe(true);
  });

  test('uses config metadata labels/providerLabel when available and exact id otherwise', () => {
    const models = parseOpencodeModels(
      ['tokenharbor/deepseek-v4.1-flash-1017', 'tokenharbor/unknown-slug', 'other/model~plus'].join(
        '\n',
      ),
      {
        providerLabels: new Map<string, string>([
          ['tokenharbor', 'Token Harbor'],
          ['other', 'Other Lab'],
        ]),
        modelLabels: new Map<string, string>([
          ['tokenharbor/deepseek-v4.1-flash-1017', 'DeepSeek V4.1 Flash (1017)'],
        ]),
        modelEfforts: new Map<string, readonly string[]>([
          ['tokenharbor/deepseek-v4.1-flash-1017', ['low', 'high', 'max']],
        ]),
      },
    );
    expect(models).toEqual([
      {
        id: 'tokenharbor/deepseek-v4.1-flash-1017',
        label: 'DeepSeek V4.1 Flash (1017)',
        provider: 'tokenharbor',
        providerLabel: 'Token Harbor',
        model: 'deepseek-v4.1-flash-1017',
        efforts: ['low', 'high', 'max'],
      },
      {
        id: 'tokenharbor/unknown-slug',
        label: 'Unknown Slug',
        provider: 'tokenharbor',
        providerLabel: 'Token Harbor',
        model: 'unknown-slug',
      },
      {
        id: 'other/model~plus',
        label: 'Model~plus',
        provider: 'other',
        providerLabel: 'Other Lab',
        model: 'model~plus',
      },
    ]);
  });
});

describe('parseOpencodeModelsCacheMetadata efforts', () => {
  test('extracts real reasoning effort values and model/provider names', () => {
    const metadata = parseOpencodeModelsCacheMetadata(
      JSON.stringify({
        openrouter: {
          name: 'OpenRouter',
          models: {
            'deepseek/deepseek-v4.1-flash-1214': {
              name: 'DeepSeek V4.1 Flash 1214',
              reasoning_options: [
                { type: 'toggle' },
                { type: 'effort', values: ['low', 'high', 'max'] },
              ],
            },
          },
        },
      }),
    );
    const models = parseOpencodeModels('openrouter/deepseek/deepseek-v4.1-flash-1214\n', metadata);
    expect(models).toEqual([
      {
        id: 'openrouter/deepseek/deepseek-v4.1-flash-1214',
        label: 'DeepSeek V4.1 Flash 1214',
        provider: 'openrouter',
        providerLabel: 'OpenRouter',
        model: 'deepseek/deepseek-v4.1-flash-1214',
        efforts: ['low', 'high', 'max'],
      },
    ]);
    expect(
      opencodeArgv('prompt', {
        model: 'openrouter/deepseek/deepseek-v4.1-flash-1214',
        effort: 'high',
      }),
    ).toEqual([
      'opencode',
      'run',
      '--standalone',
      '--format',
      'json',
      '--auto',
      '--thinking',
      '--archived',
      '-m',
      'openrouter/deepseek/deepseek-v4.1-flash-1214#high',
      '--',
      'prompt',
    ]);
  });
});
