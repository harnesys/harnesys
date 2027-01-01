import type { JsonSchema } from '../../domain/json-schema.ts';
import { type SideEffect, type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import { DEPENDENCY_TYPES } from './create-issue-tools.ts';
import { runGuard } from './run-guard.ts';
import {
  assertKnownAction,
  fieldsWithoutAction,
  mergedProperties,
  mustTool,
  propertiesOf,
  rejectUnsupportedFields,
  requiredFields,
  requireFields,
  stripDescriptions,
} from './unified-tool-support.ts';

export const ISSUE_TOOL_ACTIONS = [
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
] as const;
export type IssueToolAction = (typeof ISSUE_TOOL_ACTIONS)[number];

const ISSUE_LEGACY_TOOLS = [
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
] as const;

const ISSUE_READ_ACTIONS: readonly IssueToolAction[] = ['get', 'list'];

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
  create: [
    'boardId',
    'title',
    'description',
    'statusKey',
    'priority',
    'type',
    'labels',
    'assigneeActorId',
    'assigneeAgentId',
    'parentIssueId',
    'startDate',
    'dueDate',
    'dependencies',
    'sourcePath',
    'workspaceSubpath',
    'branch',
    'worktreeOnStatus',
    'clientKey',
    'compact',
    'issues',
  ],
  update: [
    'issueId',
    'boardId',
    'title',
    'description',
    'priority',
    'type',
    'labels',
    'assigneeActorId',
    'assigneeAgentId',
    'parentIssueId',
    'startDate',
    'dueDate',
    'sourcePath',
    'workspaceSubpath',
    'branch',
    'worktreeOnStatus',
    'updates',
  ],
  move: ['issueId', 'to', 'assigneeActorId', 'assigneeAgentId', 'comment', 'preview', 'moves'],
  assign: ['issueId', 'target', 'note', 'stopActiveRun'],
  escalate: ['issueId', 'fire', 'confirm', 'advance', 'event'],
  archive: ['issueId', 'issueIds'],
  unarchive: ['issueId', 'issueIds'],
  nudge: ['issueId', 'issueIds'],
  redispatch: ['issueId', 'agentId'],
  comment: ['issueId', 'body', 'comments'],
  verdict: ['issueId', 'verdict', 'note'],
  dependency_add: ['issueId', 'dependsOnIssueId', 'dependencyType', 'links'],
  dependency_remove: ['issueId', 'dependsOnIssueId', 'dependencyType', 'links'],
  attachment_add: ['issueId', 'sourceRoot', 'filePath', 'name', 'attachments'],
};

function issueRequiredFields(tools: readonly ToolDefinition[]): Record<IssueToolAction, string[]> {
  return {
    get: requiredFields(tools, 'issue_get'),
    list: [],
    create: [],
    update: [],
    move: [],
    assign: requiredFields(tools, 'issue_assign'),
    escalate: requiredFields(tools, 'issue_escalate'),
    archive: [],
    unarchive: [],
    nudge: [],
    redispatch: requiredFields(tools, 'issue_redispatch'),
    comment: [],
    verdict: requiredFields(tools, 'issue_verdict'),
    dependency_add: [],
    dependency_remove: [],
    attachment_add: [],
  };
}

function dependencyInput(
  action: 'add' | 'remove',
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const { links, dependencyType, ...rest } = fields;
  const input: Record<string, unknown> = { ...rest, action };
  if (dependencyType !== undefined) {
    input.type = dependencyType;
  }
  if (links !== undefined && Array.isArray(links)) {
    input.links = links.map((entry) => {
      const record = (entry ?? {}) as Record<string, unknown>;
      const { dependencyType: entryType, ...entryRest } = record;
      return {
        ...entryRest,
        action,
        ...(entryType === undefined ? {} : { type: entryType }),
      };
    });
  }
  return input;
}

function issueDelegatedCall(
  action: IssueToolAction,
  fields: Record<string, unknown>,
): { toolName: string; input: Record<string, unknown> } {
  switch (action) {
    case 'get':
      return { toolName: 'issue_get', input: fields };
    case 'list':
      return { toolName: 'issue_list', input: fields };
    case 'create':
      return { toolName: 'issue_create', input: fields };
    case 'update':
      return { toolName: 'issue_update', input: fields };
    case 'move':
      return { toolName: 'issue_move', input: fields };
    case 'assign':
      return { toolName: 'issue_assign', input: fields };
    case 'escalate':
      return { toolName: 'issue_escalate', input: fields };
    case 'archive':
      return { toolName: 'issue_archive', input: { ...fields, archived: true } };
    case 'unarchive':
      return { toolName: 'issue_archive', input: { ...fields, archived: false } };
    case 'nudge':
      return { toolName: 'issue_nudge', input: fields };
    case 'redispatch':
      return { toolName: 'issue_redispatch', input: fields };
    case 'comment':
      return { toolName: 'issue_comment', input: fields };
    case 'verdict':
      return { toolName: 'issue_verdict', input: fields };
    case 'dependency_add':
      return { toolName: 'issue_dependency', input: dependencyInput('add', fields) };
    case 'dependency_remove':
      return { toolName: 'issue_dependency', input: dependencyInput('remove', fields) };
    case 'attachment_add':
      return { toolName: 'issue_attachment_add', input: fields };
  }
}

function issueSideEffect(action: unknown, input: Record<string, unknown>): SideEffect {
  if (typeof action === 'string' && (ISSUE_READ_ACTIONS as readonly string[]).includes(action)) {
    return 'read';
  }
  if (action === 'escalate') {
    return input.confirm === true ? 'write' : 'read';
  }
  return 'write';
}

function issueInputSchema(tools: readonly ToolDefinition[]): JsonSchema {
  const properties = mergedProperties(tools, ISSUE_LEGACY_TOOLS, ['archived', 'type']);
  const dependencyEntryProperties = {
    issueId: { type: 'string' },
    dependsOnIssueId: { type: 'string' },
    dependencyType: { type: 'string', enum: [...DEPENDENCY_TYPES] },
  };
  return stripDescriptions({
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: [...ISSUE_TOOL_ACTIONS],
      },
      ...properties,
      type: propertiesOf(tools, 'issue_create').type,
      dependencyType: {
        type: 'string',
        enum: [...DEPENDENCY_TYPES],
      },
      links: {
        type: 'array',
        items: {
          type: 'object',
          properties: dependencyEntryProperties,
          required: ['issueId', 'dependsOnIssueId'],
        },
      },
    },
    required: ['action'],
    additionalProperties: false,
  }) as JsonSchema;
}

export function createIssueUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  const issueRequired = issueRequiredFields(tools);
  return tool('issue', {
    group: 'issues',
    sideEffect: 'write',
    sideEffectFor: (input) => {
      const record = (input ?? {}) as Record<string, unknown>;
      return issueSideEffect(record.action, record);
    },
    description:
      'Manage issues by action. Load the issue-ops skill; references/tools.md maps fields, nested objects, enums and limits.\n' +
      'get(issueId,statusKey?,include?) list(filters,compact?,limit?,offset?) create(boardId,title|issues) update(issueId|updates) move(issueId,to|moves,preview?) assign(issueId,target,stopActiveRun?) escalate(issueId,fire?,confirm?,advance?,event?) archive/unarchive(issueId|issueIds) nudge(issueId|issueIds) redispatch(issueId,agentId?) comment(issueId,body|comments) verdict(issueId,verdict,note?) dependency_add/dependency_remove(issueId,dependsOnIssueId,dependencyType?|links) attachment_add(issueId,filePath|attachments)\n' +
      'Same operations/results as the standalone issue_* tools (deprecated, kept for compatibility).',
    input: issueInputSchema(tools),
    execute: (raw: unknown, ctx: ToolContext) =>
      runGuard(async () => {
        const input = (raw ?? {}) as Record<string, unknown>;
        assertKnownAction(input.action, ISSUE_TOOL_ACTIONS);
        const action = input.action;
        rejectUnsupportedFields('issue', action, input, ISSUE_ACTION_FIELDS[action]);
        requireFields('issue', action, input, issueRequired[action]);
        const call = issueDelegatedCall(action, fieldsWithoutAction(input));
        return await mustTool(tools, call.toolName).execute(call.input, ctx);
      }),
  });
}
