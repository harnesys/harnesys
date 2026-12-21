import { describe, expect, test } from 'bun:test';
import type { WorkflowAgentLlmCall, WorkflowAgentToolCall } from '@harnesys/contracts';
import {
  agentInitial,
  formatAgentModel,
  formatAgentUsage,
  formatLlmCallSummary,
  formatTimelineLlmCall,
  formatToolCallSummary,
  toolCallStatusClass,
  toolListDiffers,
} from './agent-execution-format';

function makeLlmCall(overrides: Partial<WorkflowAgentLlmCall> = {}): WorkflowAgentLlmCall {
  return {
    index: 0,
    model: 'gpt-5',
    promptTokens: 1200,
    outputTokens: 800,
    cacheReadTokens: 100,
    cacheWriteTokens: 20,
    reasoningTokens: 0,
    durationMs: 1500,
    costUsd: 0.125,
    finishReason: 'stop',
    text: 'hello',
    startedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeToolCall(overrides: Partial<WorkflowAgentToolCall> = {}): WorkflowAgentToolCall {
  return {
    toolCallId: 'tool-1',
    name: 'read_file',
    status: 'completed',
    input: { path: 'README.md' },
    output: 'ok',
    error: null,
    sideEffect: null,
    durationMs: 250,
    at: '2026-01-01T00:00:01.000Z',
    ...overrides,
  };
}

describe('agent execution formatting', () => {
  test('formats effective model and effort with default fallback', () => {
    expect(formatAgentModel(null)).toBe('default');
    expect(formatAgentModel({ provider: null, model: null, effort: null })).toBe('default');
    expect(formatAgentModel({ provider: 'openai', model: 'gpt-5', effort: null })).toBe(
      'openai/gpt-5',
    );
    expect(formatAgentModel({ provider: 'openai', model: 'gpt-5', effort: 'high' })).toBe(
      'openai/gpt-5 · effort high',
    );
    expect(formatAgentModel({ provider: 'anthropic', model: null, effort: null })).toBe(
      'anthropic',
    );
    expect(formatAgentModel({ provider: null, model: 'local-model', effort: 'low' })).toBe(
      'local-model · effort low',
    );
  });

  test('formats usage and LLM call summaries', () => {
    expect(
      formatAgentUsage({
        modelCalls: 2,
        inputTokens: 1200,
        outputTokens: 800,
        cacheReadTokens: 100,
        cacheWriteTokens: 20,
        costUsd: 0.125,
      }),
    ).toBe('2 LLM calls · 2.0K tokens · $0.125');
    expect(formatLlmCallSummary(makeLlmCall())).toBe(
      'LLM #1 · gpt-5 · 1.2K→800 tok · cache 100 read / 20 write · 1.5s · $0.125 · stop',
    );
    expect(
      formatLlmCallSummary(
        makeLlmCall({
          index: 1,
          model: null,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          durationMs: null,
          costUsd: null,
          finishReason: null,
        }),
      ),
    ).toBe('LLM #2 · default · 1.2K→800 tok');
    expect(formatTimelineLlmCall(makeLlmCall())).toBe(
      'LLM #1 · gpt-5 · 1.2K→800 tok · 1.5s · $0.125',
    );
  });

  test('formats tool calls, statuses and list diffs', () => {
    expect(formatToolCallSummary(makeToolCall())).toBe('read_file · completed · 250ms');
    expect(formatToolCallSummary(makeToolCall({ status: 'failed', durationMs: null }))).toBe(
      'read_file · failed',
    );
    expect(toolCallStatusClass('failed')).toBe('text-destructive');
    expect(toolCallStatusClass('completed')).toBe('text-status-ok');
    expect(toolCallStatusClass('running')).toBe('text-live');
    expect(toolCallStatusClass('requested')).toBe('text-muted-foreground');
    expect(toolCallStatusClass('skipped')).toBe('text-muted-foreground');
    expect(agentInitial('Auditor')).toBe('A');
    expect(agentInitial('  verifier')).toBe('V');
    expect(agentInitial(null)).toBe('?');
    expect(toolListDiffers(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(toolListDiffers(['a'], ['a', 'b'])).toBe(true);
    expect(toolListDiffers(['a', 'c'], ['a', 'b'])).toBe(true);
  });
});
