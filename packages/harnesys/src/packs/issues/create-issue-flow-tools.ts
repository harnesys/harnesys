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
      description: `Read-only view of a board's declared flow, derived from its automation rules; nothing is stored or written. The response carries boardId, maxConcurrentRuns (the board concurrency limit; null when the board sets none), mode, nodes, edges and warnings. nodes are the board columns with { statusKey, label, category, entry, maxRunsPerStatus (the per-column run-cap override, null when the board default applies), maxConcurrentRuns (the per-column concurrency limit; null when the column sets none), assignTarget (the first enabled status_entered assign rule, reported raw and unresolved; null when the column has no executor) }. edges are run_settled rules that move or re-run a card: { kind: "run_settled", fromStatusKey (null for a global legacy rule that applies in every column), outcomes, verdicts (null without a verdict filter, otherwise the edge branches after settle only for a run whose recorded verdict is listed; record it with issue_verdict), toStatusKey (the set_status target; null on a retry edge, which re-runs the card in place at fromStatusKey), assignTarget, conditions, ruleId, enabled, retry }. Disabled rules stay listed with enabled=false and never fire. mode="flow" means at least one enabled run_settled rule carries set_status, so the platform moves the card on settle; mode="manual" means no such transition is declared and cards move only by issue_move — a manual board is valid, and it carries no warnings. Warnings appear only on flow boards: global-edge (enabled settle rule without a source column), ambiguous-edge (one rule with several set_status targets, or rules mapping one source and outcome to different targets, including a global rule competing with a column-pinned rule for the same outcome), dead-ref (an edge whose source or target status no longer exists on the board, so the engine skips the rule when it fires), dead-end (started column with an executor but no settle edge, so its settled card strands), missing-executor (started column without a status_entered assign rule, so a card moved there starts no run), missing-outcome (started column whose settle edges do not cover all four outcomes), conflicting-assign (several unconditional status_entered assign rules in one column; only the first decides the column executor, or the owner outside a started column); each warning carries an actionable message plus the statusKey and rule ids it concerns. Loops are intended and never warned as cycles. Pass a boardId from issue_board_list.`,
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
