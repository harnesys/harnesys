import { describe, expect, test } from 'bun:test';
import type { ToolDefinition } from '../ports/tools.ts';
import { buildRequestPlan } from './llm-request-plan.ts';

function registry(entries: Array<[name: string, group: string]>): Map<string, ToolDefinition> {
  return new Map(
    entries.map(([name, group]) => [
      name,
      {
        name,
        group,
        description: `desc ${name}`,
        input: { type: 'object', properties: {} },
        execute: () => 'done',
      } as ToolDefinition,
    ]),
  );
}

const base = {
  coreSection: '',
  prompt: 'You are a helpful agent.',
  packInstructions: '',
  contextNote: '',
  contextEntries: [],
  channelNote: '',
  skillsSection: 'Skills catalog here.',
  guidance: [],
  runtimeSection: '',
};

describe('buildRequestPlan', () => {
  test('core rules lead the plan and are accounted separately', () => {
    const plan = buildRequestPlan({
      ...base,
      coreSection: 'Core conduct rules.',
      instructions: ['Core conduct rules.', base.prompt, base.skillsSection].join('\n\n'),
      toolNames: [],
      toolRegistry: new Map(),
      notes: [],
      requestMessages: [],
    });
    expect(plan.sections.map((s) => s.id)).toEqual([
      'system.core',
      'system.prompt',
      'system.skills',
    ]);
    const core = plan.sections.find((s) => s.id === 'system.core');
    expect(core?.chars).toBe('Core conduct rules.'.length + 2);
  });

  test('accounts conditional guidance sections between skills and runtime', () => {
    const plan = buildRequestPlan({
      ...base,
      guidance: [{ id: 'delegation', text: 'Delegate in background.' }],
      instructions: [base.prompt, base.skillsSection, 'Delegate in background.'].join('\n\n'),
      toolNames: [],
      toolRegistry: new Map(),
      notes: [],
      requestMessages: [],
    });
    expect(plan.sections.map((s) => s.id)).toEqual([
      'system.prompt',
      'system.skills',
      'system.guidance.delegation',
    ]);
    const guidance = plan.sections.find((s) => s.id === 'system.guidance.delegation');
    expect(guidance?.chars).toBe('Delegate in background.'.length);
  });

  test('splits tool sections by group and partitions tool names', () => {
    const reg = registry([
      ['read_file', 'files'],
      ['list_issues', 'issues'],
      ['mcp_search', 'docs-server'],
      ['unknown_tool', 'other'],
    ]);
    const plan = buildRequestPlan({
      ...base,
      instructions: base.prompt,
      toolNames: ['read_file', 'list_issues', 'mcp_search', 'unknown_tool'],
      toolRegistry: reg,
      notes: [],
      requestMessages: [],
    });
    const ids = plan.sections.map((s) => s.id);
    expect(ids).toContain('tools.files');
    expect(ids).toContain('tools.issues');
    expect(ids).toContain('tools.docs-server');
    expect(ids).toContain('tools.other');
    expect(ids).toContain('tools');
    const toolGroups = plan.sections.filter(
      (s) => s.id.startsWith('tools.') && s.id !== 'tools.deferred',
    );
    expect(toolGroups).toHaveLength(4);
    for (const s of plan.sections) {
      expect(s.estTokens).toBe(Math.ceil(s.chars / 4));
    }
  });

  test('separates deferred catalog from plain notes', () => {
    const plan = buildRequestPlan({
      ...base,
      instructions: base.prompt,
      toolNames: [],
      toolRegistry: new Map(),
      notes: [
        { tag: 'memory', text: 'Some memory note.' },
        { tag: 'tools', text: 'Deferred tool catalog text.' },
      ],
      requestMessages: [],
    });
    const notes = plan.sections.find((s) => s.id === 'notes');
    const deferred = plan.sections.find((s) => s.id === 'tools.deferred');
    expect(notes?.chars).toBe('Some memory note.'.length);
    expect(deferred?.chars).toBe('Deferred tool catalog text.'.length);
  });

  test('history section sums message token estimates', () => {
    const messages = [
      { role: 'user', content: 'hello world' },
      { role: 'assistant', content: 'hi there' },
    ];
    const plan = buildRequestPlan({
      ...base,
      instructions: base.prompt,
      toolNames: [],
      toolRegistry: new Map(),
      notes: [],
      requestMessages: messages,
    });
    const history = plan.sections.find((s) => s.id === 'history');
    expect(history).toBeDefined();
    expect(history?.estTokens).toBeGreaterThan(0);
    expect(plan.totalEstTokens).toBe(plan.sections.reduce((sum, s) => sum + s.estTokens, 0));
    expect(plan.totalChars).toBe(plan.sections.reduce((sum, s) => sum + s.chars, 0));
  });

  test('empty parts are skipped and totals stay consistent', () => {
    const plan = buildRequestPlan({
      coreSection: '',
      prompt: 'Only prompt.',
      packInstructions: '',
      contextNote: '',
      contextEntries: [],
      channelNote: '',
      skillsSection: '',
      guidance: [],
      runtimeSection: '',
      instructions: 'Only prompt.',
      toolNames: [],
      toolRegistry: new Map(),
      notes: [],
      requestMessages: [],
    });
    expect(plan.sections.map((s) => s.id)).toEqual(['system.prompt']);
    expect(plan.totalChars).toBe('Only prompt.'.length);
  });

  test('adds a context section with per-file children and skip reasons', () => {
    const plan = buildRequestPlan({
      ...base,
      contextNote: 'The following project files are injected for this run.',
      contextEntries: [
        { path: 'AGENTS.md', chars: 40 },
        { path: 'docs/missing.md', chars: 0, skipped: 'missing' },
      ],
      instructions: base.prompt,
      toolNames: [],
      toolRegistry: new Map(),
      notes: [],
      requestMessages: [],
    });
    const context = plan.sections.find((s) => s.id === 'system.context');
    expect(context).toBeDefined();
    expect(context?.children?.map((child) => child.id)).toEqual([
      'system.context.AGENTS.md',
      'system.context.docs/missing.md',
      'system.context.docs/missing.md.skipped:missing',
    ]);
  });

  test('keeps the context section when every file was skipped', () => {
    const plan = buildRequestPlan({
      ...base,
      contextNote: '',
      contextEntries: [{ path: 'AGENTS.md', chars: 0, skipped: 'blocked' }],
      instructions: base.prompt,
      toolNames: [],
      toolRegistry: new Map(),
      notes: [],
      requestMessages: [],
    });
    const context = plan.sections.find((s) => s.id === 'system.context');
    expect(context?.children?.map((child) => child.id)).toEqual([
      'system.context.AGENTS.md',
      'system.context.AGENTS.md.skipped:blocked',
    ]);
  });
});
