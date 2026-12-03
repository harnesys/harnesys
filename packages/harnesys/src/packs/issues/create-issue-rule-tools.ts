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
        'Create or update a board automation rule (trigger -> conditions -> actions). Omit ruleId to create a new rule (appended last; trigger and actions are required). Pass ruleId to update an existing rule of that board: omitted fields keep their current values. Triggers: status_entered (statusKey), issue_created, run_settled (the issue execution settled; an actor cannot be assigned on run_settled — use wake_agent). Actions: assign {target: {kind:"actor", actorId} | {kind:"department-lead", departmentId} | {kind:"assignee-department-lead"}}, wake_agent (agentId; resumes runs of that agent parked on this issue via wait), set_status (statusKey), add_label and remove_label (labelId), unassign, stop, notify {targets, text}. notify targets are {targetKind:"actor", actorId}, {targetKind:"department-lead", departmentId}, {targetKind:"department-members", departmentId}, {targetKind:"org-role", role:"owner"|"admin"}, {targetKind:"assignee"}, {targetKind:"assignee-department-lead"}, or {targetKind:"author"} (author resolves the rule creator). position orders rules: they are evaluated at fire time in ascending position, ties broken by creation time then id, never by the order rules were edited. Among rules that match, the first assign or unassign decides the assignee; later matching rules are reported as skipped with reason assignment-taken but their other actions (set_status, labels, notify, wake_agent) still run. A notify with no resolvable recipient is skipped with unresolved-target, departed-target or unsupported-target. Re-saving a rule with a new position changes the winner immediately. Conditions are ANDed: has_label / has_not_label (labelId), has_priority (priority), has_type (issueType), has_open_blockers (value: true matches an issue with open blocks dependencies, false one without), assignee_kind (value: user|agent|none). List labels with label_list; list agents, units, statuses and actor ids with org_directory and issue_board_list. A rule accepts an optional name, a human-readable title shown in the board rules list instead of the generated summary.',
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
                value: {
                  description:
                    'has_open_blockers takes true|false; assignee_kind takes user|agent|none.',
                },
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
                target: {
                  type: 'object',
                  description: 'Required for assign.',
                  properties: {
                    kind: {
                      type: 'string',
                      enum: ['actor', 'department-lead', 'assignee-department-lead'],
                    },
                    actorId: { type: 'string' },
                    departmentId: { type: 'string' },
                  },
                  required: ['kind'],
                },
                targets: {
                  type: 'array',
                  description: 'Required for notify.',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      targetKind: {
                        type: 'string',
                        enum: [
                          'actor',
                          'department-lead',
                          'department-members',
                          'org-role',
                          'assignee',
                          'assignee-department-lead',
                          'author',
                        ],
                      },
                      actorId: { type: 'string' },
                      departmentId: { type: 'string' },
                      role: { type: 'string', enum: ['owner', 'admin'] },
                    },
                    required: ['targetKind'],
                  },
                },
                agentId: { type: 'string', description: 'Required for wake_agent.' },
                executionProfileId: { type: 'string' },
                statusKey: { type: 'string', description: 'Required for set_status.' },
                labelId: {
                  type: 'string',
                  description: 'Required for add_label and remove_label.',
                },
                text: { type: 'string', description: 'Required for notify.' },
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
