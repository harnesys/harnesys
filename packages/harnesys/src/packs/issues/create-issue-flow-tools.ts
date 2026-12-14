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
      description: `Read-only view of a board's declared flow, derived from its automation rules; nothing is stored or written. The response carries boardId, maxConcurrentRuns (the board concurrency limit; null when the board sets none), mode, nodes, edges and warnings. nodes are the board columns with { statusKey, label, category, entry, maxRunsPerStatus (the per-column run-cap override, null when the board default applies), maxConcurrentRuns (the per-column concurrency limit; null when the column sets none), assignTarget (the first enabled status_entered assign rule, reported raw and unresolved; null when the column has no executor), outcomes (per-outcome branch coverage of the column, one entry for each of the four settled outcomes: { outcome, ruleIds (enabled settle edges that list the outcome and apply to this column, in rule order), unfiltered (true when at least one of them branches on any verdict), noVerdict (true when at least one branches on the absence of a verdict), verdicts (the union of verdict tokens those edges branch on, sorted) }; a column that cannot start a run carries all four entries with empty ruleIds and false/[] flags) }. edges are run_settled rules that move or re-run a card: { kind: "run_settled", fromStatusKey (null for a global legacy rule that applies in every column), outcomes, verdicts (null without a verdict filter, otherwise the edge branches after settle only for a run whose recorded verdict is listed; record it with issue_verdict), noVerdict (true only when the edge branches after settle for a run that recorded no verdict at all; a no-verdict branch is disjoint from every verdict branch and overlaps only an unfiltered edge or another no-verdict branch for the same source and outcome), toStatusKey (the set_status target; null on a retry edge, which re-runs the card in place at fromStatusKey), assignTarget, conditions, ruleId, enabled, retry }. Disabled rules stay listed with enabled=false and never fire. mode="flow" means at least one enabled run_settled rule carries set_status, so the platform moves the card on settle; mode="manual" means no such transition is declared and cards move only by issue_move — a manual board is valid, and it carries no warnings. Warnings appear only on flow boards: global-edge (enabled settle rule without a source column), ambiguous-edge (one rule with several set_status targets, or rules mapping one source and outcome to different targets, including a global rule competing with a column-pinned rule for the same outcome), dead-ref (an edge whose source or target status no longer exists on the board, so the engine skips the rule when it fires), dead-end (started column with an executor but no settle edge, so its settled card strands), missing-executor (started column without a status_entered assign rule, so a card moved there starts no run), missing-outcome (started column whose settle edges do not cover all four outcomes), conflicting-assign (several unconditional status_entered assign rules in one column; only the first decides the column executor, or the owner outside a started column), unbounded-cycle (settle edges of set_status transitions form a cycle and no edge leaving it carries an attempts condition, so a card repeats the loop until the column run cap stops it as blocked); each warning carries an actionable message plus the statusKey and rule ids it concerns. A clear missing-outcome warning does not prove branch coverage: an edge that lists an outcome with a verdict filter or noVerdict covers only its own branch, so read outcomes[].unfiltered, outcomes[].noVerdict and outcomes[].verdicts for every column before calling a pipeline ready. Loops are intended; two edges that map one source and outcome to different targets are disjoint only when their attempts conditions are complementary on the same scope (for example attempts lt N on the retry edge and attempts gte N on the escape edge), so a bounded loop is warning-free while an unbounded one is reported. Pass a boardId from issue_board_list.`,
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
