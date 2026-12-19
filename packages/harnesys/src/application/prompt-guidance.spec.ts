import { describe, expect, test } from 'bun:test';
import type { PromptGuidanceId } from '../domain/prompt-guidance.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { resolvePromptGuidance } from './prompt-guidance.ts';

function def(name: string, guidance?: readonly PromptGuidanceId[]): ToolDefinition {
  return {
    name,
    description: `desc ${name}`,
    input: { type: 'object', properties: {} },
    execute: () => 'done',
    ...(guidance === undefined ? {} : { guidance }),
  };
}

describe('resolvePromptGuidance', () => {
  test('injects the section only when a tool carrying its id is visible', () => {
    const registry = new Map<string, ToolDefinition>([
      ['agents_spawn', def('agents_spawn', ['delegation'])],
      ['agents_list', def('agents_list')],
    ]);
    const withSpawn = resolvePromptGuidance(['agents_spawn', 'agents_list'], registry);
    expect(withSpawn.map((entry) => entry.id)).toEqual(['delegation']);
    expect(withSpawn[0]?.text).toContain('settle report');
    expect(resolvePromptGuidance(['agents_list'], registry)).toEqual([]);
  });

  test('a denied or still-deferred tool contributes nothing', () => {
    const registry = new Map<string, ToolDefinition>([
      ['agents_spawn', def('agents_spawn', ['delegation'])],
    ]);
    // Registry still knows the tool (deferred / filtered out elsewhere), but the
    // effective call has no such name.
    expect(resolvePromptGuidance([], registry)).toEqual([]);
    expect(resolvePromptGuidance(['load_tools'], registry)).toEqual([]);
  });

  test('several tools sharing one id produce a single section', () => {
    const registry = new Map<string, ToolDefinition>([
      ['agents_spawn', def('agents_spawn', ['delegation'])],
      ['agents_status', def('agents_status', ['delegation'])],
      ['shell', def('shell', ['delegation'])],
    ]);
    const entries = resolvePromptGuidance(['shell', 'agents_status', 'agents_spawn'], registry);
    expect(entries.map((entry) => entry.id)).toEqual(['delegation']);
  });

  test('the visible tool set controls the output, independent of tool order', () => {
    const registry = new Map<string, ToolDefinition>([
      ['a', def('a', ['delegation'])],
      ['b', def('b', ['delegation'])],
    ]);
    const first = resolvePromptGuidance(['a', 'b'], registry);
    const second = resolvePromptGuidance(['b', 'a'], registry);
    expect(first).toEqual(second);
  });
});
