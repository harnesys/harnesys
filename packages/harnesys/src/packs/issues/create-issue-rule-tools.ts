import {
  type BoardFlowMode,
  type BoardFlowWarning,
  RULE_ACTION_TYPES,
  RULE_CONDITION_TYPES,
  RULE_TRIGGER_TYPES,
  RUN_SETTLED_OUTCOMES,
  RuleAttemptsOpSchema,
  RuleAttemptsScopeSchema,
  SCRIPT_SETTLED_OUTCOMES,
  WORKFLOW_SETTLED_OUTCOMES,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueBoardRecord, IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { projectBoardFlow } from './board-flow.ts';
import { BOARD_RULE_GUARDS_SCHEMA } from './board-rule-guards-schema.ts';
import { type BoardRuleSaveInput, mergeRuleInput } from './board-rule-input-validation.ts';
import { BOARD_RULE_SCRIPT_ACTION_PROPERTIES } from './board-rule-script-schema.ts';
import { ISSUE_TYPES } from './create-issue-tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateIssueRuleToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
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
  "flow is the board's settle graph after the change: { mode, warnings }; in flow mode the pipeline is ready only when warnings is empty, each warning names the column/rule and fix. Manual boards still report script-dead-ref, script-duplicate-step and script-missing-branch; workflows add workflow-dead-ref, workflow-duplicate-step and workflow-missing-branch. board_flow_get returns the same audit with nodes, edges, scripts and workflows; read flow.warnings after every change.";

function flowSummary(board: IssueBoardRecord): BoardFlowSummary {
  const { mode, warnings } = projectBoardFlow(board);
  return { mode, warnings };
}

export function createIssueRuleTools(deps: CreateIssueRuleToolsParams): ToolDefinition[] {
  return [
    tool('board_rule_save', {
      sideEffect: 'write',
      group: 'issues',
      description:
        'Create or update a board automation rule (trigger → ANDed conditions → actions; guards, scripts, workflows). Omit ruleId to append (trigger and actions required); with ruleId omitted fields keep values. Field contract, verdict filters, run_script/script_settled/run_workflow/workflow_settled semantics, preview fields and warning fixes: issue-ops skill references/board-rule-save.md. preview=true with issueId evaluates the payload with the real fire engine and writes nothing. A save returns { board, flow }, where ' +
        FLOW_DESCRIPTION,
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          ruleId: { type: 'string' },
          name: { type: 'string' },
          trigger: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: [...RULE_TRIGGER_TYPES] },
              step: { type: 'string', description: 'Action step slug.' },
              statusKey: {
                type: 'string',
                description: 'status_entered required; else optional column pin.',
              },
              outcomes: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'string',
                  enum: Array.from(
                    new Set([
                      ...RUN_SETTLED_OUTCOMES,
                      ...SCRIPT_SETTLED_OUTCOMES,
                      ...WORKFLOW_SETTLED_OUTCOMES,
                    ]),
                  ),
                },
                description:
                  '*_settled required; run_settled uses completed/failed/budget-exhausted/cancelled, script/workflow use completed/failed/timeout/cancelled; cancelled only when listed.',
              },
              verdicts: {
                type: 'array',
                minItems: 1,
                items: { type: 'string' },
                description: '*_settled: listed verdict only; excludes noVerdict.',
              },
              noVerdict: { type: 'boolean' },
            },
            required: ['type'],
          },
          conditions: {
            type: 'array',
            description:
              'ANDed; labelId (has_label/has_not_label), priority 1..4, issueType, value (blockers/assignee_kind/attempts); attempts scope status|assignee|rule, op gte|eq|lt.',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: [...RULE_CONDITION_TYPES] },
                labelId: { type: 'string' },
                priority: { type: 'integer' },
                issueType: { type: 'string', enum: ISSUE_TYPES },
                scope: { type: 'string', enum: [...RuleAttemptsScopeSchema.options] },
                op: { type: 'string', enum: [...RuleAttemptsOpSchema.options] },
                value: {},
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
                  description: 'assign: actorId from org_directory (not agentId).',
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
                  description: 'wake_agent required; redispatch optional.',
                },
                executionProfileId: { type: 'string' },
                statusKey: { type: 'string' },
                labelId: { type: 'string' },
                text: { type: 'string' },
                ...BOARD_RULE_SCRIPT_ACTION_PROPERTIES,
              },
              required: ['type'],
            },
          },
          position: { type: 'number' },
          enabled: { type: 'boolean' },
          preview: {
            type: 'boolean',
            description:
              'Requires issueId; writes nothing. Returns matchedRuleIds, skippedRules, finalStatusKey, assignee, labels/unassign, notifications, stopped, dispatch (fire|waiting|blocked|none), scripts/workflows; active gate=blocked; unsaved id 00000000-0000-4000-8000-000000000000.',
          },
          issueId: { type: 'string' },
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
      sideEffect: 'destructive',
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
