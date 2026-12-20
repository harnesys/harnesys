import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { projectBoardFlow } from './board-flow.ts';
import { runGuard } from './run-guard.ts';

export interface CreateIssueFlowToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}

export function createIssueFlowTools(deps: CreateIssueFlowToolsParams): ToolDefinition[] {
  return [
    tool('board_flow_get', {
      group: 'issues',
      description:
        'Read-only view of a board\'s declared flow, derived from its automation rules; nothing is stored or written. Returns boardId, maxConcurrentRuns, mode, nodes, edges, scripts, workflows and warnings. mode is "flow" when at least one enabled run_settled rule carries set_status, otherwise "manual" (cards move only by issue_move; no graph warnings, but script warnings still apply). nodes are columns with statusKey, label, category, entry, maxRunsPerStatus, maxConcurrentRuns, assignTarget (first status_entered assign rule or null) and outcomes (per-outcome branch coverage: ruleIds, unfiltered, noVerdict, verdicts). edges are run_settled rules that move or re-run a card: fromStatusKey (null for a global legacy rule), outcomes, verdicts|null, noVerdict, toStatusKey (null on a retry edge), assignTarget, conditions, ruleId, enabled, retry. scripts lists every run_script action: step, ruleId, enabled, phase (gate|effect), command, verdicts, statusKey (the column where the card waits, null when unpinned) and branches (script_settled rules matching the step: ruleId, enabled, outcomes, verdicts|null, noVerdict, fromStatusKey, toStatusKey, assignTarget). warnings are graph checks on flow boards (dead-ref, global-edge, ambiguous-edge, dead-end, missing-executor, missing-outcome, conflicting-assign, unbounded-cycle) plus script checks on every board (script-dead-ref, script-duplicate-step, script-missing-branch), workflow checks only for run_workflow/workflow_settled constructs (workflow-dead-ref, workflow-duplicate-step, workflow-missing-branch), each with an actionable message and the statusKey/ruleIds/step it concerns; script-dead-ref names a script_settled step no enabled run_script action declares; script-duplicate-step names a step declared by two or more rules; script-missing-branch names an enabled gate step with no enabled script_settled rule (completion re-reconciles the card while failure, timeout or cancellation blocks it). A clear warning list does not prove branch coverage: read outcomes per column, scripts[].branches and workflows (step, ruleId, enabled, phase, workflowId, workflowVersion, verdicts, statusKey, branches from workflow_settled rules). Warning meanings and fixes: load the issue-ops skill.',
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: { boardId: { type: 'string' } },
        required: ['boardId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { boardId: string };
          const board = (await deps.issues.listBoards(scope)).find(
            (entry) => entry.id === input.boardId,
          );
          if (board === undefined) {
            throw new Error(
              `board ${input.boardId} is not in this organization; call issue_board_list for the board ids`,
            );
          }
          if (board.status === 'archived' || board.archivedAt !== null) {
            throw new Error(
              `board ${input.boardId} is archived; restore it with board_archive (archived=false) before reading its flow`,
            );
          }
          return projectBoardFlow(board);
        }),
    }),
  ];
}
