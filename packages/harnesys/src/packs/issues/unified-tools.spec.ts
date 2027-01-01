import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../../application/permissions.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import { toolActionNames } from '../../domain/tool-actions.ts';
import { type ToolDefinition, toolSideEffectFor } from '../../ports/tools.ts';
import { issuesCapability } from './index.ts';
import { ctx, mustTool, toolsOf } from './unified-tools.test-fixtures.ts';

describe('unified issue tools', () => {
  test('pack exposes issue and issue_board with a flat action schema and strips descriptions', () => {
    const tools = toolsOf();
    const issue = mustTool(tools, 'issue');
    const board = mustTool(tools, 'issue_board');
    expect(issue.input.required).toEqual(['action']);
    expect(issue.input.additionalProperties).toBe(false);
    expect(issue.input.oneOf).toBeUndefined();
    expect(board.input.required).toEqual(['action']);
    expect(board.input.additionalProperties).toBe(false);
    expect(toolActionNames(issue.input)).toEqual([
      'get',
      'list',
      'create',
      'update',
      'move',
      'assign',
      'escalate',
      'archive',
      'unarchive',
      'nudge',
      'redispatch',
      'comment',
      'verdict',
      'dependency_add',
      'dependency_remove',
      'attachment_add',
    ]);
    expect(toolActionNames(board.input)).toEqual([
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
      'rule_save',
      'rule_delete',
      'flow_get',
      'watchdog_set',
      'label_list',
      'label_create',
      'label_delete',
    ]);
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) {
        for (const item of value) {
          walk(item);
        }
        return;
      }
      if (value === null || typeof value !== 'object') {
        return;
      }
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        expect(key).not.toBe('description');
        walk(entry);
      }
    };
    walk(issue.input);
    walk(board.input);
    expect(issue.description).toContain('issue-ops skill');
    expect(issue.description).toContain('references/tools.md');
    expect(issue.description.length).toBeLessThan(1200);
    expect(board.description).toContain('issue-ops skill');
    expect(board.description).toContain('references/tools.md');
    expect(board.description.length).toBeLessThan(1200);
    expect(validateToolInput(issue.input, { action: 'get', issueId: 'i-1' }).ok).toBe(true);
    expect(
      validateToolInput(issue.input, {
        action: 'dependency_add',
        issueId: 'i-1',
        dependsOnIssueId: 'i-2',
        dependencyType: 'blocks',
      }).ok,
    ).toBe(true);
    expect(validateToolInput(issue.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(issue.input, { action: 'get', unknown: true }).ok).toBe(false);
    expect(validateToolInput(board.input, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(board.input, { action: 'bogus' }).ok).toBe(false);
    expect(validateToolInput(board.input, { action: 'list', unknown: true }).ok).toBe(false);
  });

  test('legacy issue tools stay available and point at the unified tools', () => {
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
      expect(tool.description).toMatch(/use issue(_board)? action/);
    }
    for (const meta of issuesCapability.meta.tools) {
      if (meta.name === 'issue' || meta.name === 'issue_board') {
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

  test('read actions allow; writes ask; issue escalate preview is read', () => {
    const tools = toolsOf();
    const issue = mustTool(tools, 'issue');
    const board = mustTool(tools, 'issue_board');
    expect(toolSideEffectFor(issue, { action: 'get' })).toBe('read');
    expect(toolSideEffectFor(issue, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(issue, { action: 'escalate', issueId: 'i-1' })).toBe('read');
    expect(toolSideEffectFor(issue, { action: 'escalate', issueId: 'i-1', confirm: true })).toBe(
      'write',
    );
    expect(toolSideEffectFor(issue, { action: 'move' })).toBe('write');
    expect(defaultGateForTool(issue, { action: 'get' })).toBe('allow');
    expect(defaultGateForTool(issue, { action: 'escalate', issueId: 'i-1' })).toBe('allow');
    expect(defaultGateForTool(issue, { action: 'move' })).toBe('ask');
    expect(defaultGateForTool(issue, { action: 'verdict' })).toBe('ask');
    expect(toolSideEffectFor(board, { action: 'list' })).toBe('read');
    expect(toolSideEffectFor(board, { action: 'flow_get' })).toBe('read');
    expect(toolSideEffectFor(board, { action: 'rule_save' })).toBe('write');
    expect(toolSideEffectFor(board, { action: 'delete' })).toBe('destructive');
    expect(defaultGateForTool(board, { action: 'list' })).toBe('allow');
    expect(defaultGateForTool(board, { action: 'flow_get' })).toBe('allow');
    expect(defaultGateForTool(board, { action: 'rule_save' })).toBe('ask');
    expect(defaultGateForTool(board, { action: 'delete' })).toBe('ask');
  });

  test('rejects unknown actions, missing required fields and extra per-action fields', async () => {
    const tools = toolsOf();
    const issue = mustTool(tools, 'issue');
    const board = mustTool(tools, 'issue_board');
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
      (await run(issue, { action: 'dependency_add', issueId: 'i-1', type: 'blocks' })).error,
    ).toContain('does not accept type');
    expect((await run(issue, { action: 'get', issueId: 'i-1', archived: true })).error).toContain(
      'does not accept archived',
    );
    expect((await run(board, { action: 'bogus' })).error).toContain('unknown action: "bogus"');
    expect((await run(board, { action: 'rule_save' })).error).toContain('requires boardId');
    expect((await run(board, { action: 'rule_delete', boardId: 'b-1' })).error).toContain(
      'requires ruleId',
    );
    expect((await run(board, { action: 'list', title: 'x' })).error).toContain(
      'does not accept title',
    );
  });
});
