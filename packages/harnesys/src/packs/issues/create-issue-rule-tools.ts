import { RULE_ACTION_TYPES, RULE_CONDITION_TYPES, RULE_TRIGGER_TYPES } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardRuleInput,
  IssueBoardRecord,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { BOARD_RULE_GUARDS_SCHEMA } from './board-rule-guards-schema.ts';
import { ISSUE_TYPES } from './create-issue-tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateIssueRuleToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

interface BoardRuleSaveInput extends Partial<BoardRuleInput> {
  boardId: string;
  ruleId?: string;
}

interface BoardRuleDeleteInput {
  boardId: string;
  ruleId: string;
  confirm: boolean;
}

function mergeRuleInput(
  input: BoardRuleSaveInput,
  board: IssueBoardRecord | undefined,
): BoardRuleInput {
  const existing = input.ruleId ? board?.rules.find((rule) => rule.id === input.ruleId) : undefined;
  if (input.ruleId !== undefined && existing === undefined) {
    throw new Error(`unknown rule on this board: ${input.ruleId}`);
  }
  const trigger = input.trigger ?? existing?.trigger;
  const actions = input.actions ?? existing?.actions;
  if (trigger === undefined || actions === undefined) {
    throw new Error('board_rule_save requires trigger and actions when creating a rule');
  }
  if (trigger.type === 'status_entered' && !trigger.statusKey) {
    throw new Error('trigger.statusKey is required when trigger.type is status_entered');
  }
  return {
    trigger,
    name: input.name ?? existing?.name,
    conditions: input.conditions ?? existing?.conditions ?? [],
    guards: input.guards ?? existing?.guards ?? [],
    actions,
    position: input.position ?? existing?.position ?? board?.rules.length ?? 0,
    enabled: input.enabled ?? existing?.enabled ?? true,
  };
}

export function createIssueRuleTools(deps: CreateIssueRuleToolsParams): ToolDefinition[] {
  return [
    tool('board_rule_save', {
      group: 'issues',
      description:
        'Create or update a board automation rule (trigger -> conditions -> actions). Omit ruleId to create a new rule (appended last; trigger and actions are required). Pass ruleId to update an existing rule of that board: omitted fields keep their current values. Triggers: status_entered (statusKey), issue_created, run_settled (the issue execution settled; an agent cannot be assigned on run_settled — use wake_agent). Actions: assign_agent and wake_agent (agentId; wake_agent resumes runs of that agent parked on this issue via wait), set_status (statusKey), add_label and remove_label (labelId), unassign, stop, notify_owner (text). position orders rules: they are evaluated at fire time in ascending position, ties broken by creation time then id, never by the order rules were edited. Among rules that match, the first assign_agent or unassign decides the assignee; later matching rules are reported as skipped with reason assignment-taken but their other actions (set_status, labels, notify_owner, wake_agent) still run. Re-saving a rule with a new position changes the winner immediately. Conditions are ANDed: has_label / has_not_label (labelId), has_priority (priority), has_type (issueType), has_open_blockers (value: true matches an issue with open blocks dependencies, false one without). List labels with label_list; list agents and statuses with issue_board_list. A rule accepts an optional name, a human-readable title shown in the board rules list instead of the generated summary.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          ruleId: { type: 'string', description: 'Pass to update an existing rule of this board.' },
          name: {
            type: 'string',
            description: 'Optional human-readable rule title shown in the board rules list.',
          },
          trigger: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: [...RULE_TRIGGER_TYPES] },
              statusKey: { type: 'string', description: 'Required when type is status_entered.' },
            },
            required: ['type'],
          },
          conditions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: [...RULE_CONDITION_TYPES] },
                labelId: { type: 'string' },
                priority: { type: 'integer', minimum: 1, maximum: 4 },
                issueType: { type: 'string', enum: ISSUE_TYPES },
                value: { type: 'boolean' },
              },
              required: ['type'],
            },
          },
          guards: BOARD_RULE_GUARDS_SCHEMA,
          actions: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: [...RULE_ACTION_TYPES] },
                agentId: {
                  type: 'string',
                  description: 'Required for assign_agent and wake_agent.',
                },
                executionProfileId: { type: 'string' },
                statusKey: { type: 'string', description: 'Required for set_status.' },
                labelId: {
                  type: 'string',
                  description: 'Required for add_label and remove_label.',
                },
                text: { type: 'string', description: 'Required for notify_owner.' },
              },
              required: ['type'],
            },
          },
          position: { type: 'number' },
          enabled: { type: 'boolean' },
        },
        required: ['boardId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardRuleSaveInput;
          const boards = await deps.issues.listBoards(scope);
          const board = boards.find((item) => item.id === input.boardId);
          const rule = mergeRuleInput(input, board);
          return await deps.issues.saveBoardRule(scope, input.boardId, rule, input.ruleId);
        }),
    }),
    tool('board_rule_delete', {
      group: 'issues',
      description: 'Delete a board automation rule. This is irreversible: pass confirm=true.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          ruleId: { type: 'string' },
          confirm: { type: 'boolean' },
        },
        required: ['boardId', 'ruleId', 'confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardRuleDeleteInput;
          if (!input.confirm) {
            throw new Error('board_rule_delete requires confirm=true');
          }
          await deps.issues.deleteBoardRule(scope, input.boardId, input.ruleId);
          return { deleted: true };
        }),
    }),
  ];
}
