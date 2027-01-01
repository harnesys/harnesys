import type { ToolDefinition } from '../../ports/tools.ts';

export const LEGACY_ISSUE_TOOL_REPLACEMENTS: Readonly<Record<string, string>> = {
  issue_board_list: 'issue_board action "list"',
  source_list: 'issue_board action "source_list"',
  board: 'issue_board action create/update/archive/delete/unit_set',
  board_status: 'issue_board action status_add/status_update/status_remove/status_reorder',
  board_rule_save: 'issue_board_rules action "rule_save"',
  board_rule_delete: 'issue_board_rules action "rule_delete"',
  board_flow_get: 'issue_board action "flow_get"',
  board_watchdog_set: 'issue_board_rules action "watchdog_set"',
  label: 'issue_board action label_list/label_create/label_delete',
  issue_create: 'issue_write action "create"',
  issue_move: 'issue_edit action "move"',
  issue_update: 'issue_edit action "update"',
  issue_assign: 'issue_dispatch action "assign"',
  issue_escalate: 'issue_dispatch action "escalate"',
  issue_archive: 'issue_edit action archive/unarchive',
  issue_nudge: 'issue_dispatch action "nudge"',
  issue_redispatch: 'issue_dispatch action "redispatch"',
  issue_get: 'issue action "get"',
  issue_list: 'issue action "list"',
  issue_comment: 'issue action "comment"',
  issue_verdict: 'issue action "verdict"',
  issue_dependency: 'issue_links action dependency_add/dependency_remove',
  issue_attachment_add: 'issue_links action "attachment_add"',
};

export function legacyIssueToolReplacement(toolName: string): string | undefined {
  return LEGACY_ISSUE_TOOL_REPLACEMENTS[toolName];
}

export function markLegacyIssueToolDeprecated(definition: ToolDefinition): ToolDefinition {
  const replacement = legacyIssueToolReplacement(definition.name);
  if (replacement === undefined) {
    return definition;
  }
  return {
    ...definition,
    description: `DEPRECATED — use ${replacement} instead. Kept for backward compatibility.\n${definition.description}`,
  };
}

export function markLegacyIssueToolMetaDeprecated<T extends { name: string; description: string }>(
  meta: T,
): T {
  const replacement = legacyIssueToolReplacement(meta.name);
  if (replacement === undefined) {
    return meta;
  }
  return {
    ...meta,
    description: `Deprecated — use ${replacement} instead. ${meta.description}`,
  };
}
