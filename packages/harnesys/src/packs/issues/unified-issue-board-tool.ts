import type { JsonSchema } from '../../domain/json-schema.ts';
import type { SideEffect, ToolDefinition } from '../../ports/tools.ts';
import { createDelegatedActionTool, mergedProperties } from './unified-tool-support.ts';

export const ISSUE_BOARD_TOOL_ACTIONS = [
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
] as const;
export type IssueBoardToolAction = (typeof ISSUE_BOARD_TOOL_ACTIONS)[number];

const ISSUE_BOARD_LEGACY_TOOLS = [
  'issue_board_list',
  'source_list',
  'board',
  'board_status',
  'board_flow_get',
  'label',
] as const;

const ISSUE_BOARD_READ_ACTIONS: readonly IssueBoardToolAction[] = [
  'list',
  'source_list',
  'flow_get',
  'label_list',
];
const ISSUE_BOARD_DESTRUCTIVE_ACTIONS: readonly IssueBoardToolAction[] = [
  'delete',
  'status_remove',
  'label_delete',
];

const ISSUE_BOARD_ACTION_FIELDS: Record<IssueBoardToolAction, readonly string[]> = {
  list: ['boardId', 'compact', 'limit', 'offset'],
  source_list: [],
  create: [
    'name',
    'description',
    'color',
    'icon',
    'template',
    'maxRunsPerStatus',
    'maxConcurrentRuns',
  ],
  update: [
    'boardId',
    'name',
    'description',
    'color',
    'icon',
    'maxRunsPerStatus',
    'maxConcurrentRuns',
  ],
  archive: ['boardId', 'archived'],
  delete: ['boardId', 'confirm'],
  unit_set: ['boardId', 'departmentId'],
  status_add: [
    'boardId',
    'key',
    'label',
    'category',
    'order',
    'color',
    'isEntry',
    'maxRunsPerStatus',
    'maxConcurrentRuns',
  ],
  status_update: [
    'boardId',
    'statusKey',
    'label',
    'category',
    'order',
    'color',
    'isEntry',
    'maxRunsPerStatus',
    'maxConcurrentRuns',
  ],
  status_remove: ['boardId', 'statusKey', 'confirm'],
  status_reorder: ['boardId', 'order'],
  flow_get: ['boardId', 'include'],
  label_list: [],
  label_create: ['title', 'color', 'labels'],
  label_delete: ['labelId', 'labelIds', 'confirm'],
};

const ISSUE_BOARD_REQUIRED_FIELDS: Record<IssueBoardToolAction, readonly string[]> = {
  list: [],
  source_list: [],
  create: [],
  update: ['boardId'],
  archive: ['boardId'],
  delete: ['boardId'],
  unit_set: ['boardId'],
  status_add: ['boardId'],
  status_update: ['boardId'],
  status_remove: ['boardId'],
  status_reorder: ['boardId'],
  flow_get: ['boardId'],
  label_list: [],
  label_create: [],
  label_delete: [],
};

function isIssueBoardAction(value: unknown): value is IssueBoardToolAction {
  return (
    typeof value === 'string' && (ISSUE_BOARD_TOOL_ACTIONS as readonly string[]).includes(value)
  );
}

function issueBoardDelegatedCall(
  action: IssueBoardToolAction,
  fields: Record<string, unknown>,
): { toolName: string; input: Record<string, unknown> } {
  switch (action) {
    case 'list':
      return {
        toolName: 'issue_board_list',
        input: { ...fields, compact: fields.compact ?? true },
      };
    case 'source_list':
      return { toolName: 'source_list', input: {} };
    case 'create':
    case 'update':
    case 'archive':
    case 'delete':
    case 'unit_set':
      return { toolName: 'board', input: { ...fields, action } };
    case 'status_add':
      return { toolName: 'board_status', input: { ...fields, action: 'add' } };
    case 'status_update':
      return { toolName: 'board_status', input: { ...fields, action: 'update' } };
    case 'status_remove':
      return { toolName: 'board_status', input: { ...fields, action: 'remove' } };
    case 'status_reorder':
      return { toolName: 'board_status', input: { ...fields, action: 'reorder' } };
    case 'flow_get':
      return { toolName: 'board_flow_get', input: fields };
    case 'label_list':
      return { toolName: 'label', input: { action: 'list' } };
    case 'label_create':
      return { toolName: 'label', input: { ...fields, action: 'create' } };
    case 'label_delete':
      return { toolName: 'label', input: { ...fields, action: 'delete' } };
  }
}

function issueBoardSideEffect(action: unknown): SideEffect {
  if (isIssueBoardAction(action) && ISSUE_BOARD_READ_ACTIONS.includes(action)) {
    return 'read';
  }
  if (isIssueBoardAction(action) && ISSUE_BOARD_DESTRUCTIVE_ACTIONS.includes(action)) {
    return 'destructive';
  }
  return 'write';
}

function issueBoardInputSchema(tools: readonly ToolDefinition[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_BOARD_TOOL_ACTIONS] },
      ...mergedProperties(tools, ISSUE_BOARD_LEGACY_TOOLS),
    },
    required: ['action'],
    additionalProperties: false,
  };
}

export function createIssueBoardUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return createDelegatedActionTool(tools, {
    name: 'issue_board',
    description:
      'Read and manage boards, columns, labels and sources by action. Load the issue-ops skill; references/tools.md maps fields and limits.\n' +
      'list(boardId?,compact?,limit?,offset?) source_list() flow_get(boardId,include?) label_list() create(name,template) update(boardId,fields) archive(boardId,archived?) delete(boardId,confirm) unit_set(boardId,departmentId)\n' +
      'status_add(boardId,key,label,category?) status_update(boardId,statusKey,fields) status_remove(boardId,statusKey,confirm) status_reorder(boardId,order) label_create(title|labels,color?) label_delete(labelId|labelIds,confirm)\n' +
      'Same results as standalone board/board_status/board_flow_get/issue_board_list/source_list/label tools (deprecated). For rules and watchdogs use issue_board_rules.',
    input: issueBoardInputSchema(tools),
    actions: ISSUE_BOARD_TOOL_ACTIONS,
    fields: ISSUE_BOARD_ACTION_FIELDS,
    required: ISSUE_BOARD_REQUIRED_FIELDS,
    sideEffect: 'destructive',
    sideEffectFor: (action) => issueBoardSideEffect(action),
    delegate: (action, fields) => issueBoardDelegatedCall(action as IssueBoardToolAction, fields),
  });
}
