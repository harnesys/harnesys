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
import type {
  BoardRuleInput,
  IssueBoardRecord,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { projectBoardFlow } from './board-flow.ts';
import { BOARD_RULE_GUARDS_SCHEMA } from './board-rule-guards-schema.ts';
import { BOARD_RULE_SCRIPT_ACTION_PROPERTIES } from './board-rule-script-schema.ts';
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
  "flow is the board's settle graph after the change: { mode, warnings }. In flow mode the pipeline is ready only when warnings is empty; each warning names the column or rule at fault and the fix. Manual boards carry no graph warnings but still report script-dead-ref, script-duplicate-step and script-missing-branch because scripts run independently of settle edges; a gate step without script_settled branches warns via script-missing-branch (completion re-reconciles, failure/timeout/cancellation blocks the card). Workflows add workflow-dead-ref, workflow-duplicate-step and workflow-missing-branch only for run_workflow/workflow_settled constructs. Read flow.warnings after every change; board_flow_get returns the same audit with nodes, edges, the script steps (scripts) and the workflow steps (workflows).";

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
        'Create or update a board automation rule (trigger → conditions → actions). Without ruleId a new rule is appended last (trigger and actions required); with ruleId the existing rule is updated and omitted fields keep their values. Triggers: status_entered (statusKey), issue_created, run_settled with required outcomes (completed, failed, budget-exhausted, cancelled), optional statusKey source column, and optional verdicts or noVerdict filter (mutually exclusive); script_settled with required step (matching a run_script action step) and outcomes (completed, failed, timeout, cancelled), optional statusKey (the column where the card waits for the script), and the same optional verdicts or noVerdict filter (mutually exclusive); workflow_settled with required step (matching a run_workflow action step) and outcomes (completed, failed, timeout, cancelled), optional statusKey, verdicts/noVerdict (mutually exclusive). Actions: assign, redispatch, set_status, add_label, remove_label, unassign, notify, wake_agent (deprecated), stop, run_script, run_workflow. run_workflow { step, workflowId, workflowVersion?, args?, verdicts?, phase?, comment? } starts a published workflow with inputs { issue, args } and settles a workflow_settled branch by outcome/verdict (phase=gate blocks dispatch until it settles; phase=effect is detached). run_script { step, script: { command, args?, shell?, timeoutS?, env? }, verdicts?, phase?, comment? } runs the command in the card workspace: stdin receives the board-script JSON document (kind, step, phase, org/board/issue context, workspace, firedAt and the issue snapshot; it does not repeat the script command or args). With declared verdicts, stdout must be a single JSON object whose verdict matches one of them (invalid or missing output settles failed); exit 0 settles completed, non-zero failed, and a timeout settles timeout (separately from failed); a stopped script settles cancelled. phase=gate (default) runs before the next dispatch and suppresses it until the script settles; phase=effect runs detached as a side effect and never gates dispatch. comment defaults to always (always|on_failure|never; on_failure posts unless the outcome is completed). A running gate or unhandled settlement blocks every dispatch path; moving the card out cancels an active gate, archiving/deleting cancels active scripts, and restart recovery replays interrupted settlements through script_settled. Declare verdicts on the action and give script_settled rules explicit branches for reject, error and timeout outcomes like run_settled; pin script_settled statusKey to the column where the card waits, and bound repair loops with attempts conditions. conditions are ANDed. preview=true with issueId evaluates the payload with the real fire engine and writes nothing (matchedRuleIds, skippedRules, finalStatusKey, assignee, labels/unassign, notifications, dispatch fire|waiting|blocked|none, and scripts when present; an active script gate reports blocked, and an unsaved rule uses the stable preview-only ruleId 00000000-0000-4000-8000-000000000000 in matchedRuleIds/scripts[].ruleId while top-level ruleId stays null). A save returns { board, flow }, where ' +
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
              step: {
                type: 'string',
                pattern: '^[a-z0-9][a-z0-9_-]{0,48}$',
                description:
                  'Required for script_settled: the lowercase slug of the run_script action step that settled.',
              },
              statusKey: {
                type: 'string',
                description:
                  'Required for status_entered; optional for run_settled: the run source column; optional for script_settled: the column where the card waits for the script (pinned rules fire only while the card still sits there; omit for a global legacy rule).',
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
                  'Required for run_settled (completed, failed, budget-exhausted, cancelled) and script_settled (completed, failed, timeout, cancelled): settled outcomes to react to (cancelled matches only when listed).',
              },
              verdicts: {
                type: 'array',
                minItems: 1,
                maxItems: 20,
                uniqueItems: true,
                items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,38}$' },
                description:
                  'run_settled and script_settled: fire only when the settled run issue_verdict token or script verdict is listed; a settle without one never matches. Excludes noVerdict.',
              },
              noVerdict: {
                type: 'boolean',
                description:
                  'run_settled and script_settled: fire only when the settled run or script recorded no verdict. Excludes verdicts.',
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
                  description:
                    'Required for assign. actor target uses an actor id from org_directory (not agentId; includeDelegates:true lists helper agents).',
                  properties: {
                    kind: {
                      type: 'string',
                      enum: ['actor', 'department-lead', 'assignee-department-lead'],
                    },
                    actorId: {
                      type: 'string',
                      description:
                        'Actor id from org_directory for kind=actor (people and agents share one id space).',
                    },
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
