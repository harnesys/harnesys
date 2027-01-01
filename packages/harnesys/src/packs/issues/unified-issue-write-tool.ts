import type { JsonSchema } from '../../domain/json-schema.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createDelegatedActionTool, fieldNames, mergedProperties } from './unified-tool-support.ts';

export const ISSUE_WRITE_ACTIONS = ['create'] as const;

function issueCreateSchema(tools: readonly ToolDefinition[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_WRITE_ACTIONS] },
      ...mergedProperties(tools, ['issue_create']),
    },
    required: ['action'],
    additionalProperties: false,
  };
}

export function createIssueWriteUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return createDelegatedActionTool(tools, {
    name: 'issue_write',
    description:
      'Create issues by action. Load the issue-ops skill; references/tools.md and references/issue-create.md map fields, batches and limits.\n' +
      'create(boardId,title,description?,statusKey?,priority?,type?,labels?,assigneeActorId?,parentIssueId?,startDate?,dueDate?,dependencies?,sourcePath?,workspaceSubpath?,branch?,worktreeOnStatus?,clientKey?,compact?,issues?)\n' +
      'Same results as standalone issue_create (deprecated).',
    input: issueCreateSchema(tools),
    actions: ISSUE_WRITE_ACTIONS,
    fields: { create: fieldNames(tools, 'issue_create') },
    required: { create: [] },
    sideEffect: 'write',
    sideEffectFor: () => 'write',
    delegate: (_action, fields) => ({ toolName: 'issue_create', input: fields }),
  });
}
