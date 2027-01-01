import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueBoardRulesUnifiedTool } from './unified-issue-board-rules-tool.ts';
import { createIssueBoardUnifiedTool } from './unified-issue-board-tool.ts';
import {
  createIssueDispatchUnifiedTool,
  createIssueEditUnifiedTool,
} from './unified-issue-edit-tools.ts';
import { createIssueLinkUnifiedTool } from './unified-issue-link-tool.ts';
import { createIssueUnifiedTool } from './unified-issue-tool.ts';
import { createIssueWriteUnifiedTool } from './unified-issue-write-tool.ts';

export { ISSUE_BOARD_RULES_TOOL_ACTIONS } from './unified-issue-board-rules-tool.ts';
export { ISSUE_BOARD_TOOL_ACTIONS } from './unified-issue-board-tool.ts';
export { ISSUE_DISPATCH_ACTIONS, ISSUE_EDIT_ACTIONS } from './unified-issue-edit-tools.ts';
export { ISSUE_LINK_ACTIONS } from './unified-issue-link-tool.ts';
export { ISSUE_TOOL_ACTIONS } from './unified-issue-tool.ts';
export { ISSUE_WRITE_ACTIONS } from './unified-issue-write-tool.ts';

export function createUnifiedIssueTools(tools: readonly ToolDefinition[]): ToolDefinition[] {
  return [
    createIssueUnifiedTool(tools),
    createIssueWriteUnifiedTool(tools),
    createIssueEditUnifiedTool(tools),
    createIssueDispatchUnifiedTool(tools),
    createIssueLinkUnifiedTool(tools),
    createIssueBoardUnifiedTool(tools),
    createIssueBoardRulesUnifiedTool(tools),
  ];
}
