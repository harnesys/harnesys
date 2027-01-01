import type { JsonSchema } from '../../domain/json-schema.ts';
import type { SideEffect, ToolDefinition } from '../../ports/tools.ts';
import {
  createDelegatedActionTool,
  fieldNames,
  mergedProperties,
  requiredFields,
} from './unified-tool-support.ts';

export const ISSUE_BOARD_RULES_TOOL_ACTIONS = ['rule_save', 'rule_delete', 'watchdog_set'] as const;
export type IssueBoardRulesToolAction = (typeof ISSUE_BOARD_RULES_TOOL_ACTIONS)[number];

const ISSUE_BOARD_RULES_LEGACY_TOOLS = [
  'board_rule_save',
  'board_rule_delete',
  'board_watchdog_set',
] as const;

const ISSUE_BOARD_RULES_ACTION_FIELDS: Record<IssueBoardRulesToolAction, readonly string[]> = {
  rule_save: [],
  rule_delete: [],
  watchdog_set: [],
};

function issueBoardRulesInputSchema(tools: readonly ToolDefinition[]): JsonSchema {
  const properties = mergedProperties(tools, ISSUE_BOARD_RULES_LEGACY_TOOLS);
  return {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...ISSUE_BOARD_RULES_TOOL_ACTIONS] },
      ...properties,
      trigger: { type: 'object' },
      conditions: { type: 'array', items: { type: 'object' } },
      guards: { type: 'array', items: { type: 'object' } },
      actions: { type: 'array', minItems: 1, items: { type: 'object' } },
    },
    required: ['action'],
    additionalProperties: false,
  };
}

function issueBoardRulesSideEffect(action: unknown): SideEffect {
  return action === 'rule_delete' ? 'destructive' : 'write';
}

export function createIssueBoardRulesUnifiedTool(tools: readonly ToolDefinition[]): ToolDefinition {
  const fields: Record<IssueBoardRulesToolAction, readonly string[]> = {
    ...ISSUE_BOARD_RULES_ACTION_FIELDS,
    rule_save: fieldNames(tools, 'board_rule_save'),
    rule_delete: fieldNames(tools, 'board_rule_delete'),
    watchdog_set: fieldNames(tools, 'board_watchdog_set'),
  };
  return createDelegatedActionTool(tools, {
    name: 'issue_board_rules',
    description:
      'Manage board automation rules and the board watchdog by action. Load the issue-ops skill; references/tools.md and references/board-rule-save.md map fields and validation.\n' +
      'rule_save(boardId,ruleId?,name?,trigger?,conditions?,guards?,actions?,position?,enabled?,preview?,issueId?) rule_delete(boardId,ruleId,confirm) watchdog_set(boardId,statuses,steps,policyId?,name?,enabled?)\n' +
      'Same results as standalone board_rule_save/board_rule_delete/board_watchdog_set (deprecated).',
    input: issueBoardRulesInputSchema(tools),
    actions: ISSUE_BOARD_RULES_TOOL_ACTIONS,
    fields,
    required: {
      rule_save: requiredFields(tools, 'board_rule_save'),
      rule_delete: requiredFields(tools, 'board_rule_delete'),
      watchdog_set: requiredFields(tools, 'board_watchdog_set'),
    },
    sideEffect: 'destructive',
    sideEffectFor: (action) => issueBoardRulesSideEffect(action),
    delegate: (action, callFields) => {
      switch (action) {
        case 'rule_save':
          return { toolName: 'board_rule_save', input: callFields };
        case 'rule_delete':
          return { toolName: 'board_rule_delete', input: callFields };
        default:
          return { toolName: 'board_watchdog_set', input: callFields };
      }
    },
  });
}
