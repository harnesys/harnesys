import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../../application/permissions.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import { toolActionNames } from '../../domain/tool-actions.ts';
import { type ToolDefinition, toolSideEffectFor } from '../../ports/tools.ts';
import { issuesCapability } from './index.ts';
import { ctx, mustTool, toolsOf } from './unified-tools.test-fixtures.ts';

const UNIFIED_NAMES = [
  'issue',
  'issue_write',
  'issue_edit',
  'issue_dispatch',
  'issue_links',
  'issue_board',
  'issue_board_rules',
] as const;

const EXPECTED_ACTIONS: Record<string, string[]> = {
  issue: ['get', 'list', 'comment', 'verdict'],
  issue_write: ['create'],
  issue_edit: ['update', 'move', 'archive', 'unarchive'],
  issue_dispatch: ['assign', 'escalate', 'nudge', 'redispatch'],
  issue_links: ['dependency_add', 'dependency_remove', 'attachment_add'],
  issue_board: [
    'list',
    'source_list',
    'create',
    'update',
    'archive',
    'delete',
    'unit_set',
    'status_add',
    'status_update',
    'status_remove',
    'status_reorder',
    'flow_get',
    'label_list',
    'label_create',
    'label_delete',
  ],
  issue_board_rules: ['rule_save', 'rule_delete', 'watchdog_set'],
};

interface SchemaWalkEntry {
  value: unknown;
  inPropertiesMap: boolean;
}

function pushSchemaChildren(stack: SchemaWalkEntry[], current: SchemaWalkEntry): void {
  if (Array.isArray(current.value)) {
    for (const item of current.value) {
      stack.push({ value: item, inPropertiesMap: false });
    }
    return;
  }
  if (current.value === null || typeof current.value !== 'object') {
    return;
  }
  for (const [key, entry] of Object.entries(current.value as Record<string, unknown>)) {
    if (!current.inPropertiesMap) {
      expect(key).not.toBe('description');
    }
    stack.push({
      value: entry,
      inPropertiesMap: !current.inPropertiesMap && key === 'properties',
    });
  }
}

function expectNoSchemaDescriptions(input: unknown): void {
  const stack: SchemaWalkEntry[] = [{ value: input, inPropertiesMap: false }];
  let current = stack.pop();
  while (current !== undefined) {
    pushSchemaChildren(stack, current);
    current = stack.pop();
  }
}

describe('unified issue tools', () => {
  test('exposes 7 flat action tools with stripped descriptions and bounded weight', () => {
    const tools = toolsOf();
    for (const name of UNIFIED_NAMES) {
      const tool = mustTool(tools, name);
      expect(tool.input.required).toEqual(['action']);
      expect(tool.input.additionalProperties).toBe(false);
      expect(tool.input.oneOf).toBeUndefined();
      expect(toolActionNames(tool.input)).toEqual(EXPECTED_ACTIONS[name] ?? []);
      expect(tool.description).toContain('issue-ops skill');
      expect(tool.description).toContain('references/tools.md');
      const payload = JSON.stringify({ name, description: tool.description, input: tool.input });
      expect(payload.length).toBeLessThanOrEqual(3200);
    }
    for (const name of UNIFIED_NAMES) {
      expectNoSchemaDescriptions(mustTool(tools, name).input);
    }
    expect(mustTool(tools, 'issue_write').input.properties?.description).toMatchObject({
      type: 'string',
    });
    expect(mustTool(tools, 'issue_edit').input.properties?.description).toMatchObject({
      type: 'string',
    });
    expect(mustTool(tools, 'issue_board').input.properties?.description).toMatchObject({
      type: 'string',
    });
  });

  test('validates flat action inputs and rejects unknown fields', () => {
    const tools = toolsOf();
    const issue = mustTool(tools, 'issue');
    const write = mustTool(tools, 'issue_write');
    const edit = mustTool(tools, 'issue_edit');
    const dispatch = mustTool(tools, 'issue_dispatch');
    const links = mustTool(tools, 'issue_links');
    const board = mustTool(tools, 'issue_board');
    const rules = mustTool(tools, 'issue_board_rules');
    expect(validateToolInput(issue.input, { action: 'get', issueId: 'i-1' }).ok).toBe(true);
    expect(validateToolInput(write.input, { action: 'create', boardId: 'b-1' }).ok).toBe(true);
    expect(validateToolInput(edit.input, { action: 'move', issueId: 'i-1', to: 'done' }).ok).toBe(
      true,
    );
    expect(validateToolInput(dispatch.input, { action: 'assign', issueId: 'i-1' }).ok).toBe(true);
    expect(
      validateToolInput(links.input, {
        action: 'dependency_add',
        issueId: 'i-1',
        dependsOnIssueId: 'i-2',
        dependencyType: 'blocks',
      }).ok,
    ).toBe(true);
    expect(validateToolInput(board.input, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(rules.input, { action: 'watchdog_set' }).ok).toBe(true);
    for (const tool of [issue, write, edit, dispatch, links, board, rules]) {
      expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
      expect(validateToolInput(tool.input, { action: 'get', unknown: true }).ok).toBe(false);
    }
  });

  test('legacy issue tools stay available and point at the matching unified tool', () => {
    const tools = toolsOf();
    for (const legacy of [
      'issue_get',
      'issue_list',
      'issue_create',
      'issue_update',
      'issue_move',
      'issue_assign',
      'issue_escalate',
      'issue_archive',
      'issue_nudge',
      'issue_redispatch',
      'issue_comment',
      'issue_verdict',
      'issue_dependency',
      'issue_attachment_add',
      'issue_board_list',
      'source_list',
      'board',
      'board_status',
      'board_rule_save',
      'board_rule_delete',
      'board_flow_get',
      'board_watchdog_set',
      'label',
    ]) {
      const tool = mustTool(tools, legacy);
      expect(tool.description).toContain('DEPRECATED');
      expect(tool.description).toMatch(
        /use (issue|issue_write|issue_edit|issue_dispatch|issue_links|issue_board|issue_board_rules) action/,
      );
    }
    for (const meta of issuesCapability.meta.tools) {
      if ((UNIFIED_NAMES as readonly string[]).includes(meta.name)) {
        continue;
      }
      if (
        meta.name.startsWith('issue_') ||
        meta.name.startsWith('board') ||
        meta.name === 'label' ||
        meta.name === 'source_list'
      ) {
        expect(meta.description).toContain('Deprecated');
      }
    }
  });

  test('read actions allow; writes ask; destructive board actions ask', () => {
    const tools = toolsOf();
    const issue = mustTool(tools, 'issue');
    const write = mustTool(tools, 'issue_write');
    const edit = mustTool(tools, 'issue_edit');
    const dispatch = mustTool(tools, 'issue_dispatch');
    const links = mustTool(tools, 'issue_links');
    const board = mustTool(tools, 'issue_board');
    const rules = mustTool(tools, 'issue_board_rules');
    expect(toolSideEffectFor(issue, { action: 'get' })).toBe('read');
    expect(toolSideEffectFor(issue, { action: 'list' })).toBe('read');
    expect(defaultGateForTool(issue, { action: 'get' })).toBe('allow');
    expect(defaultGateForTool(issue, { action: 'verdict' })).toBe('ask');
    expect(defaultGateForTool(write, { action: 'create' })).toBe('ask');
    expect(defaultGateForTool(edit, { action: 'move' })).toBe('ask');
    expect(toolSideEffectFor(dispatch, { action: 'escalate', issueId: 'i-1' })).toBe('read');
    expect(toolSideEffectFor(dispatch, { action: 'escalate', issueId: 'i-1', confirm: true })).toBe(
      'write',
    );
    expect(defaultGateForTool(dispatch, { action: 'escalate', issueId: 'i-1' })).toBe('allow');
    expect(defaultGateForTool(dispatch, { action: 'assign' })).toBe('ask');
    expect(defaultGateForTool(links, { action: 'dependency_add' })).toBe('ask');
    expect(toolSideEffectFor(board, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(board, { action: 'flow_get' })).toBe('read');
    expect(toolSideEffectFor(board, { action: 'delete' })).toBe('destructive');
    expect(defaultGateForTool(board, { action: 'list' })).toBe('allow');
    expect(defaultGateForTool(board, { action: 'status_add' })).toBe('ask');
    expect(defaultGateForTool(board, { action: 'delete' })).toBe('ask');
    expect(toolSideEffectFor(rules, { action: 'rule_save' })).toBe('write');
    expect(toolSideEffectFor(rules, { action: 'rule_delete' })).toBe('destructive');
    expect(defaultGateForTool(rules, { action: 'rule_save' })).toBe('ask');
    expect(defaultGateForTool(rules, { action: 'rule_delete' })).toBe('ask');
  });

  test('rejects unknown actions, missing required fields and extra per-action fields', async () => {
    const tools = toolsOf();
    const issue = mustTool(tools, 'issue');
    const edit = mustTool(tools, 'issue_edit');
    const links = mustTool(tools, 'issue_links');
    const board = mustTool(tools, 'issue_board');
    const rules = mustTool(tools, 'issue_board_rules');
    const run = async (tool: ToolDefinition, input: Record<string, unknown>) =>
      (await tool.execute(input, ctx)) as { error?: string };
    expect((await run(issue, { action: 'bogus' })).error).toContain('unknown action: "bogus"');
    expect((await run(issue, { action: 'get' })).error).toContain('requires issueId');
    expect((await run(issue, { action: 'verdict', issueId: 'i-1' })).error).toContain(
      'requires verdict',
    );
    expect((await run(issue, { action: 'get', issueId: 'i-1', body: 'x' })).error).toContain(
      'does not accept body',
    );
    expect(
      (await run(links, { action: 'dependency_add', issueId: 'i-1', type: 'blocks' })).error,
    ).toContain('does not accept type');
    expect((await run(edit, { action: 'get', issueId: 'i-1' })).error).toContain(
      'unknown action: "get"',
    );
    expect((await run(board, { action: 'rule_save' })).error).toContain(
      'unknown action: "rule_save"',
    );
    expect((await run(rules, { action: 'rule_save' })).error).toContain('requires boardId');
    expect((await run(rules, { action: 'rule_delete', boardId: 'b-1' })).error).toContain(
      'requires ruleId',
    );
    expect((await run(board, { action: 'list', title: 'x' })).error).toContain(
      'does not accept title',
    );
  });
});
