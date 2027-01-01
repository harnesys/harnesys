import type { JsonSchema } from '../../domain/json-schema.ts';
import type { SideEffect, ToolDefinition } from '../../ports/tools.ts';
import {
  createDelegatedActionTool,
  mergedProperties,
  requiredFields,
} from './unified-tool-support.ts';

export const ISSUE_TOOL_ACTIONS = ['get', 'list', 'comment', 'verdict'] as const;
export type IssueToolAction = (typeof ISSUE_TOOL_ACTIONS)[number];

const ISSUE_ACTION_FIELDS: Record<IssueToolAction, readonly string[]> = {
  get: ['issueId', 'statusKey', 'include'],
  list: [
    'boardId',
    'statusKey',
    'assigneeActorId',
    'assigneeKind',
    'assigneeAgentId',
    'labelId',
    'priority',
    'type',
    'query',
    'includeArchived',
    'compact',
    'sort',
    'dir',
    'offset',
    'limit',
  ],
  comment: ['issueId', 'body', 'comments'],
  verdict: ['issueId', 'verdict', 'note'],
};

function issueInputSchema(tools: readonly ToolDefinition[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_TOOL_ACTIONS] },
      ...mergedProperties(tools, ['issue_get', 'issue_list', 'issue_comment', 'issue_verdict']),
    },
    required: ['action'],
    additionalProperties: false,
  };
}

function issueSideEffect(action: unknown): SideEffect {
  return action === 'get' || action === 'list' ? 'read' : 'write';
}

export function createIssueUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return createDelegatedActionTool(tools, {
    name: 'issue',
    description:
      'Read and report on issues by action. Load the issue-ops skill; references/tools.md maps fields and limits.\n' +
      'get(issueId,statusKey?,include?) list(filters,compact?,limit?,offset?) comment(issueId,body|comments) verdict(issueId,verdict,note?)\n' +
      'Same results as standalone issue_get/issue_list/issue_comment/issue_verdict (deprecated).',
    input: issueInputSchema(tools),
    actions: ISSUE_TOOL_ACTIONS,
    fields: ISSUE_ACTION_FIELDS,
    required: {
      get: requiredFields(tools, 'issue_get'),
      list: [],
      comment: [],
      verdict: requiredFields(tools, 'issue_verdict'),
    },
    sideEffect: 'write',
    sideEffectFor: (action) => issueSideEffect(action),
    delegate: (action, fields) => {
      switch (action) {
        case 'get':
          return { toolName: 'issue_get', input: fields };
        case 'list':
          return { toolName: 'issue_list', input: fields };
        case 'comment':
          return { toolName: 'issue_comment', input: fields };
        default:
          return { toolName: 'issue_verdict', input: fields };
      }
    },
  });
}
