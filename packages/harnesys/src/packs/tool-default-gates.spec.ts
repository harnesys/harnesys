import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../application/permissions.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { createAutomationTools } from './automations/tools.ts';
import { myInboxTool } from './core/my-inbox.ts';
import { createBoardWatchdogTools } from './issues/board-watchdog-tools.ts';
import { createBoardStatusTools } from './issues/create-board-status-tools.ts';
import { createBoardTools } from './issues/create-board-tools.ts';
import { createIssueLinkTools } from './issues/create-issue-link-tools.ts';
import { createIssueListTool } from './issues/create-issue-list-tool.ts';
import { createIssueMetaTools } from './issues/create-issue-meta-tools.ts';
import { createIssueRuleTools } from './issues/create-issue-rule-tools.ts';
import { createIssueTools } from './issues/create-issue-tools.ts';
import { createIssueWorkspaceTools } from './issues/create-issue-workspace-tools.ts';
import { createManagerTools } from './manager/create-manager-tools.ts';

const scope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function gatesOf(tools: readonly ToolDefinition[], input: Record<string, unknown> = {}) {
  return Object.fromEntries(tools.map((tool) => [tool.name, defaultGateForTool(tool, input)]));
}

function toolNamed(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((tool) => tool.name === name);
  if (found === undefined) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

describe('built-in pack default gates', () => {
  test('read issue tools allow and mutating issue tools ask', () => {
    const deps = {
      issues: {} as never,
      watchdog: {} as never,
      resolveScope: () => scope,
    };
    const tools = [
      ...createIssueTools(deps),
      ...createIssueMetaTools(deps),
      ...createBoardTools(deps),
      ...createBoardStatusTools(deps),
      ...createIssueRuleTools(deps),
      ...createBoardWatchdogTools(deps),
      ...createIssueWorkspaceTools(deps),
      ...createIssueLinkTools(deps),
      createIssueListTool(deps),
    ];
    const gates = Object.fromEntries(
      tools.map((tool) => [tool.name, defaultGateForTool(tool, { action: 'create' })]),
    );
    for (const name of [
      'issue_board_list',
      'source_list',
      'board_flow_get',
      'issue_get',
      'issue_list',
    ]) {
      expect(gates[name]).toBe('allow');
    }
    for (const name of [
      'board',
      'board_status',
      'board_rule_save',
      'board_rule_delete',
      'board_watchdog_set',
      'issue_create',
      'issue_move',
      'issue_update',
      'issue_assign',
      'issue_archive',
      'issue_nudge',
      'issue_redispatch',
      'issue_comment',
      'issue_verdict',
      'issue_dependency',
      'issue_attachment_add',
    ]) {
      expect(gates[name]).toBe('ask');
    }
    const label = toolNamed(tools, 'label');
    expect(defaultGateForTool(label, { action: 'list' })).toBe('allow');
    expect(defaultGateForTool(label, { action: 'create' })).toBe('ask');
    expect(defaultGateForTool(label, { action: 'delete' })).toBe('ask');
    const escalate = toolNamed(tools, 'issue_escalate');
    expect(defaultGateForTool(escalate, { issueId: 'issue-1' })).toBe('allow');
    expect(defaultGateForTool(escalate, { issueId: 'issue-1', confirm: true })).toBe('ask');
  });

  test('read automation tools allow and mutating automation tools ask', () => {
    const tools = createAutomationTools({
      automations: {} as never,
      resolveScope: () => scope,
    });
    const gates = gatesOf(tools);
    for (const name of [
      'automation_kind_list',
      'automation_list',
      'automation_get',
      'automation_logs',
    ]) {
      expect(gates[name]).toBe('allow');
    }
    for (const name of [
      'automation_create',
      'automation_update',
      'automation_action',
      'automation_lifecycle',
      'automation_script_test',
    ]) {
      expect(gates[name]).toBe('ask');
    }
  });

  test('manager observation tools allow', () => {
    const tools = createManagerTools({
      observation: {} as never,
      resolveScope: () => scope,
    });
    expect(gatesOf(tools)).toEqual({
      manager_pulse: 'allow',
      usage_report: 'allow',
      issue_export: 'allow',
    });
  });

  test('core my_inbox allows list and acknowledge in non-interactive runs', () => {
    const inboxTool = myInboxTool({
      inbox: {} as never,
      resolveScope: () => scope,
    });
    expect(defaultGateForTool(inboxTool, { action: 'list' })).toBe('allow');
    expect(defaultGateForTool(inboxTool, { action: 'acknowledge' })).toBe('allow');
  });
});
