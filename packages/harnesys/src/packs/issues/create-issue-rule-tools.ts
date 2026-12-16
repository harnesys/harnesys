import {
  type BoardFlowMode,
  type BoardFlowWarning,
  RULE_ACTION_TYPES,
  RULE_CONDITION_TYPES,
  RULE_TRIGGER_TYPES,
  RUN_SETTLED_OUTCOMES,
  RuleAttemptsOpSchema,
  RuleAttemptsScopeSchema,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardRuleInput,
  IssueBoardRecord,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { projectBoardFlow } from './board-flow.ts';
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
  preview?: boolean;
  issueId?: string;
}

interface BoardRuleDeleteInput {
  boardId: string;
  ruleId: string;
  confirm: boolean;
}

interface BoardFlowSummary {
  mode: BoardFlowMode;
  warnings: BoardFlowWarning[];
}

const FLOW_DESCRIPTION =
  "flow is the board's settle graph after the change: { mode, warnings }. In flow mode the pipeline is ready only when warnings is empty; each warning names the column or rule at fault and the fix. Manual boards carry no warnings. Read flow.warnings after every change; board_flow_get returns the same audit with nodes and edges.";

function flowSummary(board: IssueBoardRecord): BoardFlowSummary {
  const { mode, warnings } = projectBoardFlow(board);
  return { mode, warnings };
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
        'Create or update a board automation rule (trigger → conditions → actions). Without ruleId a new rule is appended last (trigger and actions required); with ruleId the existing rule is updated and omitted fields keep their values. Triggers: status_entered (statusKey), issue_created, run_settled with required outcomes (completed, failed, budget-exhausted, cancelled), optional statusKey source column, and optional verdicts or noVerdict filter (mutually exclusive). Actions: assign, redispatch, set_status, add_label, remove_label, unassign, notify, wake_agent (deprecated), stop. conditions are ANDed. preview=true with issueId evaluates the payload with the real fire engine and writes nothing (matchedRuleIds, skippedRules, finalStatusKey, assignee, labels/unassign, notifications, dispatch fire|waiting|blocked|none). A save returns { board, flow }, where ' +
        FLOW_DESCRIPTION +
        ' Rule semantics, edge patterns, preview details and warning fixes: load the issue-ops skill.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          ruleId: { type: 'string', description: 'Pass to update an existing rule of this board.' },
          name: {
            type: 'string',
            description:
              'Optional human-readable rule title shown in the board rules list instead of the generated summary.',
          },
          trigger: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: [...RULE_TRIGGER_TYPES] },
              statusKey: {
                type: 'string',
                description:
                  'Required for status_entered; optional for run_settled: the run source column (omit for a global legacy rule).',
              },
              outcomes: {
                type: 'array',
                minItems: 1,
                items: { type: 'string', enum: [...RUN_SETTLED_OUTCOMES] },
                description:
                  'Required for run_settled: settled outcomes to react to (cancelled matches only when listed).',
              },
              verdicts: {
                type: 'array',
                minItems: 1,
                maxItems: 20,
                uniqueItems: true,
                items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,38}$' },
                description:
                  'run_settled only: fire only for a settled run whose issue_verdict token is listed; a run without one never matches. Excludes noVerdict.',
              },
              noVerdict: {
                type: 'boolean',
                description:
                  'run_settled only: fire only for a settled run that recorded no verdict. Excludes verdicts.',
              },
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
                scope: {
                  type: 'string',
                  enum: [...RuleAttemptsScopeSchema.options],
                  description:
                    'attempts only: status = terminal runs in the current status, assignee = runs under the current assignee, rule = runs attributed to this rule.',
                },
                op: {
                  type: 'string',
                  enum: [...RuleAttemptsOpSchema.options],
                  description: 'attempts only: compare the counter with value.',
                },
                value: {
                  description:
                    'has_open_blockers: boolean; assignee_kind: user|agent|none; attempts: counter value.',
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
                  description:
                    'Required for notify. Extra field: actor → actorId; department-lead|department-members → departmentId; org-role → role; assignee/assignee-department-lead/author need none.',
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
                agentId: {
                  type: 'string',
                  description:
                    'Required for wake_agent; optional for redispatch (defaults to the current assignee).',
                },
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
          preview: {
            type: 'boolean',
            description:
              'Preview only: run the rule against issueId with the real fire engine and return the projection; nothing is saved. Requires issueId.',
          },
          issueId: {
            type: 'string',
            description:
              'Required with preview=true: the card the rule payload is evaluated against. Ignored without preview.',
          },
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
          if (input.preview === true) {
            if (input.issueId === undefined) {
              throw new Error('board_rule_save preview requires issueId');
            }
            return {
              preview: await deps.issues.previewBoardRule(
                scope,
                input.boardId,
                input.issueId,
                rule,
                input.ruleId,
              ),
            };
          }
          const saved = await deps.issues.saveBoardRule(scope, input.boardId, rule, input.ruleId);
          return { board: saved, flow: flowSummary(saved) };
        }),
    }),
    tool('board_rule_delete', {
      group: 'issues',
      description:
        'Delete a board automation rule. This is irreversible: pass confirm=true. The response is { deleted: true, board, flow }, where ' +
        FLOW_DESCRIPTION,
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
          const board = (await deps.issues.listBoards(scope)).find(
            (item) => item.id === input.boardId,
          );
          if (board === undefined) {
            throw new Error(
              `board ${input.boardId} is not readable after deleting rule ${input.ruleId}; call issue_board_list for the board ids`,
            );
          }
          return { deleted: true, board, flow: flowSummary(board) };
        }),
    }),
  ];
}
