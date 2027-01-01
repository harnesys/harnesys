import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueBoardUnifiedTool } from './unified-issue-board-tool.ts';
import { createIssueUnifiedTool } from './unified-issue-tool.ts';

export { ISSUE_BOARD_TOOL_ACTIONS } from './unified-issue-board-tool.ts';
export { ISSUE_TOOL_ACTIONS } from './unified-issue-tool.ts';

export function createUnifiedIssueTools(tools: readonly ToolDefinition[]): ToolDefinition[] {
  return [createIssueUnifiedTool(tools), createIssueBoardUnifiedTool(tools)];
}
