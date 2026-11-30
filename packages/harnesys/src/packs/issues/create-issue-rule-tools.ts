import { RULE_ACTION_TYPES, RULE_CONDITION_TYPES, RULE_TRIGGER_TYPES } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardRuleInput,
  IssueTrackerPort,
  RuleAction,
  RuleTrigger,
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
  trigger: RuleTrigger;
  actions: RuleAction[];
}

interface BoardRuleDeleteInput {
  boardId: string;
  ruleId: string;
  confirm: boolean;
}

export function createIssueRuleTools(deps: CreateIssueRuleToolsParams): ToolDefinition[] {
  return [
    tool('board_rule_save', {
      group: 'issues',
      description:
        'Create or update a board automation rule (trigger -> conditions -> actions). Omit ruleId to create a new rule (appended last); pass ruleId to update an existing rule of that board. Triggers: status_entered (statusKey), issue_created, run_settled (the issue execution settled; an agent cannot be assigned on run_settled — use wake_agent). Actions: assign_agent and wake_agent (agentId; wake_agent resumes runs of that agent parked on this issue via wait), set_status (statusKey), add_label and remove_label (labelId), unassign, stop, notify_owner (text). position orders rules; when several matching rules assign an agent, the first one by position wins (place a specific or guarded rule before a generic fallback). Conditions are ANDed: has_label / has_not_label (labelId), has_priority (priority), has_type (issueType), has_open_blockers (value: true matches an issue with open blocks dependencies, false one without). List labels with label_list; list agents and statuses with issue_board_list. A rule accepts an optional name, a human-readable title shown in the board rules list instead of the generated summary.',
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
        required: ['boardId', 'trigger', 'actions'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as BoardRuleSaveInput;
          if (input.trigger.type === 'status_entered' && !input.trigger.statusKey) {
            throw new Error('trigger.statusKey is required when trigger.type is status_entered');
          }
          const boards = await deps.issues.listBoards(scope);
          const board = boards.find((item) => item.id === input.boardId);
          const existing = input.ruleId
            ? board?.rules.find((rule) => rule.id === input.ruleId)
            : undefined;
          const rule: BoardRuleInput = {
            trigger: input.trigger,
            name: input.name ?? existing?.name,
            conditions: input.conditions ?? [],
            guards: input.guards ?? existing?.guards ?? [],
            actions: input.actions,
            position: input.position ?? existing?.position ?? board?.rules.length ?? 0,
            enabled: input.enabled ?? existing?.enabled ?? true,
          };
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
