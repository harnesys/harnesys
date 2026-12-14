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
  "flow is the board's settle graph after the change: mode plus warnings. In flow mode the pipeline is ready only when warnings is empty; each warning names the column or rule at fault and the fix. In manual mode no transition is declared and warnings is empty. Read flow.warnings after every change and fix every warning before relying on the pipeline; board_flow_get returns the same audit with nodes and edges at any time.";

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
        'Create or update a board automation rule (trigger → conditions → actions). Without ruleId a new rule is created, appended last (trigger and actions required); with ruleId the existing rule is updated and omitted fields keep their values. Triggers: status_entered (statusKey), issue_created, run_settled — fires when the issue execution settles; outcomes (required, at least one) lists the settled outcomes the rule reacts to: completed, failed, budget-exhausted, cancelled; a cancelled run matches only when cancelled is listed. run_settled also takes an optional statusKey (the source column): with it the rule applies only to runs that settled in that column; without it the rule is global and fires for any column where the card still sits (legacy form). A run_settled rule may also list verdicts (1–20 unique lowercase tokens): it then fires only when the settled run recorded one of them with issue_verdict, and a run without a verdict never matches it; combined with set_status this is a review/CRM branch (approved to done, rejected back); a verdict survives a budget-exhausted run, so a verdict branch lists both completed and budget-exhausted unless the reviewer is guaranteed to finish early. A run_settled rule may instead set noVerdict: true (mutually exclusive with verdicts): it then fires only when the settled run recorded no verdict at all, so an outcome branch can catch runs that finished without a business result. Actions: assign (target) — allowed on every trigger; on run_settled an assign in a started column starts a run immediately, also when it re-assigns the same actor (a retry in place; the per-status run cap still applies, so bound a repeating retry with an attempts condition), while a non-started column only changes the owner; wake_agent (agentId; resumes runs of that agent parked on this issue via the deprecated wait signal — prefer an automation event subscription on platform:issues:execution-settled); redispatch (agentId optional — omit to reuse the current assignee; run_settled triggers only) starts a run for that agent and, as an explicit action, lifts the per-status run cap once; it is recorded in fireTrail; set_status (statusKey), add_label|remove_label (labelId), unassign, stop, notify (targets, text). A board edge is one rule: trigger run_settled with statusKey, the outcomes, and a set_status action to the target column; the status_entered assign rule on the target column picks the next executor. A rule carrying set_status is the platform moving the card on settle, so the agent does not call issue_move for that transition. Automatic dispatch is suppressed once the current column reached its run cap (board maxRunsPerStatus, default 10, per-column override via board_status_add/update): the status does not change, blockedReason reads "run cap reached: <n> runs in <status>" and a suppressed fireTrail entry is written; an explicit action lifts it once, a rule assign never bypasses the cap. conditions are ANDed; attempts reads terminal-run counters from the execution journal (in-flight runs never count): scope status counts runs whose requested status is the current status (cancelled counts), assignee the same runs under the current assignee, rule the terminal runs attributed to that rule. position orders rules: evaluated at fire time in ascending position, ties by creation time then id, never by edit order. Among matching rules the first assign or unassign decides the assignee; later matching rules are skipped with reason assignment-taken but their other actions (set_status, labels, notify, wake_agent, redispatch) still run. A notify with no resolvable recipient is skipped with unresolved-target, departed-target or unsupported-target. Re-saving a rule with a new position changes the winner immediately. List labels with label_list; agents, units, statuses and actor ids with org_directory and issue_board_list. preview=true with issueId (required for preview) checks the rule against that card instead of saving: it runs the same engine as the real fire (rule matching, cascade, guards and the dispatch preflight) on the rule payload as it would be saved (merged with the existing rule when ruleId is passed) and returns the projection without writing anything — matchedRuleIds lists the rules whose trigger and conditions matched (empty when this rule did not match), skippedRules names disabled/dead-ref/assignment-taken rules with reasons, finalStatusKey is the status after the cascade, assignee the actor the winning assign would set (null when none or unresolved), addLabelIds/removeLabelIds/unassign the label and ownership effects, notifications the resolved recipients and text, dispatch the post-fire run outlook fire|waiting|blocked|none; when this rule lost the assignment to an earlier rule it appears in skippedRules as assignment-taken. A multi-verdict preview evaluates every outcome × verdict in one projection and may combine branches that cannot co-occur at runtime; matchedRuleIds for the previewed rule is exact. A save without preview returns { board, flow }, where ' +
        FLOW_DESCRIPTION,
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
                  'Required when type is status_entered; optional for run_settled, where it names the source column (the rule applies only to runs that settled in that column; omit it for a global legacy rule that fires for any column where the card still sits).',
              },
              outcomes: {
                type: 'array',
                minItems: 1,
                items: { type: 'string', enum: [...RUN_SETTLED_OUTCOMES] },
                description:
                  'Required when type is run_settled: the settled outcomes the rule reacts to (completed, failed, budget-exhausted, cancelled). cancelled matches only when listed.',
              },
              verdicts: {
                type: 'array',
                minItems: 1,
                maxItems: 20,
                uniqueItems: true,
                items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,38}$' },
                description:
                  'run_settled only, optional: fire only for a settled run whose recorded verdict is one of these values (recorded with issue_verdict); a run without a verdict never matches. Mutually exclusive with noVerdict.',
              },
              noVerdict: {
                type: 'boolean',
                description:
                  'run_settled only, optional: fire only for a settled run that recorded no verdict at all. Mutually exclusive with verdicts: match either a recorded verdict or the absence of one, not both.',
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
                    'attempts only: status counts terminal runs of this card whose requested status is the current status (cancelled counts, in-flight does not), assignee the same runs under the current assignee, rule the terminal runs attributed to this rule.',
                },
                op: {
                  type: 'string',
                  enum: [...RuleAttemptsOpSchema.options],
                  description: 'attempts only: compares the counter with value.',
                },
                value: {
                  description:
                    'has_open_blockers: true matches an issue with open blocks dependencies, false one without; assignee_kind: user|agent|none; attempts: counter compared with op.',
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
                    'Required for notify. Extra field per targetKind: actor → actorId; department-lead|department-members → departmentId; org-role → role; assignee, assignee-department-lead and author (the rule creator) need none.',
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
                    'Required for wake_agent; optional for redispatch (omit to reuse the current assignee).',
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
