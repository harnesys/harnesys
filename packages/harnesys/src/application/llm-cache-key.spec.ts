import { describe, expect, test } from 'bun:test';
import type { ToolDefinition } from '../ports/tools.ts';
import { promptCacheKeyOf } from './llm-cache-key.ts';

function tool(name: string, description = `${name} tool`): ToolDefinition {
  return {
    name,
    description,
    input: { type: 'object', properties: { q: { type: 'string' } } },
    execute: () => 'ok',
  };
}

describe('prompt cache key', () => {
  const registry = new Map<string, ToolDefinition>([
    ['zeta', tool('zeta')],
    ['alpha', tool('alpha')],
  ]);

  test('is stable across tool ordering and registry insertion order', () => {
    const a = promptCacheKeyOf({
      agentId: 'agent-1',
      provider: 'openai',
      model: 'gpt',
      systemPrompt: 'system',
      toolNames: ['zeta', 'alpha'],
      toolRegistry: registry,
    });
    const b = promptCacheKeyOf({
      agentId: 'agent-1',
      provider: 'openai',
      model: 'gpt',
      systemPrompt: 'system',
      toolNames: ['alpha', 'zeta'],
      toolRegistry: new Map([...registry].reverse()),
    });
    expect(a).toEqual(b);
  });

  test('changes when system prompt, tool schema or output schema changes', () => {
    const base = {
      agentId: 'agent-1',
      provider: 'openai',
      model: 'gpt',
      systemPrompt: 'system',
      toolNames: ['alpha'],
      toolRegistry: new Map([['alpha', tool('alpha')]]),
    };
    const key = promptCacheKeyOf(base);
    expect(promptCacheKeyOf({ ...base, systemPrompt: 'other' }).promptCacheKey).not.toBe(
      key.promptCacheKey,
    );
    expect(
      promptCacheKeyOf({
        ...base,
        toolRegistry: new Map([['alpha', tool('alpha', 'changed')]]),
      }).toolSetDigest,
    ).not.toBe(key.toolSetDigest);
    expect(promptCacheKeyOf({ ...base, outputSchema: { type: 'object' } }).promptCacheKey).not.toBe(
      key.promptCacheKey,
    );
  });
});
