import type { JsonSchema } from '../../domain/json-schema.ts';
import { type SideEffect, type ToolContext, type ToolDefinition, tool } from '../../ports/tools.ts';
import { runGuard } from './run-guard.ts';
import {
  assertKnownAction,
  fieldsWithoutAction,
  mergedProperties,
  mustTool,
  rejectUnsupportedFields,
  requireFields,
  stripDescriptions,
} from './unified-tool-support.ts';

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
  'rule_save',
  'rule_delete',
  'flow_get',
  'watchdog_set',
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
  'board_rule_save',
  'board_rule_delete',
  'board_flow_get',
  'board_watchdog_set',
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
  'rule_delete',
  'label_delete',
];

const ISSUE_BOARD_ACTION_FIELDS: Record<IssueBoardToolAction, readonly string[]> = {
  list: [],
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
  rule_save: [
    'boardId',
    'ruleId',
    'name',
    'trigger',
    'conditions',
    'guards',
    'actions',
    'position',
    'enabled',
    'preview',
    'issueId',
  ],
  rule_delete: ['boardId', 'ruleId', 'confirm'],
  flow_get: ['boardId', 'include'],
  watchdog_set: ['boardId', 'policyId', 'name', 'statuses', 'enabled', 'steps'],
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
  rule_save: ['boardId'],
  rule_delete: ['boardId', 'ruleId'],
  flow_get: ['boardId'],
  watchdog_set: ['boardId', 'statuses', 'steps'],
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
      return { toolName: 'issue_board_list', input: {} };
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
    case 'rule_save':
      return { toolName: 'board_rule_save', input: fields };
    case 'rule_delete':
      return { toolName: 'board_rule_delete', input: fields };
    case 'flow_get':
      return { toolName: 'board_flow_get', input: fields };
    case 'watchdog_set':
      return { toolName: 'board_watchdog_set', input: fields };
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
  return stripDescriptions({
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: [...ISSUE_BOARD_TOOL_ACTIONS],
      },
      ...mergedProperties(tools, ISSUE_BOARD_LEGACY_TOOLS),
    },
    required: ['action'],
    additionalProperties: false,
  }) as JsonSchema;
}

export function createIssueBoardUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  return tool('issue_board', {
    group: 'issues',
    sideEffect: 'destructive',
    sideEffectFor: (input) =>
      issueBoardSideEffect((input as Record<string, unknown> | undefined)?.action),
    description:
      'Manage issue boards, columns, rules, watchdogs, labels and sources by action. Load the issue-ops skill; references/tools.md maps fields, nested objects, enums and limits.\n' +
      'list() source_list() create(name,template) update(boardId,fields) archive(boardId,archived?) delete(boardId,confirm) unit_set(boardId,departmentId)\n' +
      'status_add(boardId,key,label,category?) status_update(boardId,statusKey,fields) status_remove(boardId,statusKey,confirm) status_reorder(boardId,order)\n' +
      'rule_save(boardId,ruleId?,trigger?,actions?,preview?) rule_delete(boardId,ruleId,confirm) flow_get(boardId,include?) watchdog_set(boardId,statuses,steps,policyId?)\n' +
      'label_list() label_create(title|labels,color?) label_delete(labelId|labelIds,confirm)\n' +
      'Same operations/results as the standalone board*, board_status, board_rule_*, board_flow_get, board_watchdog_set, issue_board_list, source_list and label tools (deprecated, kept for compatibility).',
    input: issueBoardInputSchema(tools),
    execute: (raw: unknown, ctx: ToolContext) =>
      runGuard(async () => {
        const input = (raw ?? {}) as Record<string, unknown>;
        assertKnownAction(input.action, ISSUE_BOARD_TOOL_ACTIONS);
        const action = input.action;
        rejectUnsupportedFields('issue_board', action, input, ISSUE_BOARD_ACTION_FIELDS[action]);
        requireFields('issue_board', action, input, ISSUE_BOARD_REQUIRED_FIELDS[action]);
        const call = issueBoardDelegatedCall(action, fieldsWithoutAction(input));
        return await mustTool(tools, call.toolName).execute(call.input, ctx);
      }),
  });
}
