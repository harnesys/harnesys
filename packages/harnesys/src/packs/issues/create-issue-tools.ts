import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AssigneeKind,
  IssueDependencyType,
  IssueTrackerPort,
  IssueTransitionResult,
  IssueType,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { createIssueAssignTools } from './create-issue-assign-tools.ts';
import { createIssueEscalationTools } from './create-issue-escalation-tools.ts';
import { createIssueFlowTools } from './create-issue-flow-tools.ts';
import { createIssueVerdictTools } from './create-issue-verdict-tools.ts';
import { type IssueToolNudgeResponse, toIssueToolNudgeResponse } from './issue-tool-rows.ts';
import { runGuard } from './run-guard.ts';
export const ISSUE_TYPES: IssueType[] = [
  'initiative',
  'epic',
  'story',
  'task',
  'bug',
  'research',
  'feature',
  'improvement',
  'review',
];
export const DEPENDENCY_TYPES: IssueDependencyType[] = ['blocks', 'relates', 'duplicate'];
export const ASSIGNEE_KINDS: AssigneeKind[] = ['user', 'agent', 'none'];
export interface CreateIssueToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}
interface IssueMoveEntry {
  issueId: string;
  to: string;
  assigneeActorId?: string;
  assigneeAgentId?: string;
  comment?: string;
}
interface IssueMoveToolInput extends Partial<IssueMoveEntry> {
  moves?: IssueMoveEntry[];
  preview?: boolean;
}
interface IssueCommentEntry {
  issueId: string;
  body: string;
}
function suppressedMoves(items: IssueTransitionResult[]) {
  return items.flatMap((moved) =>
    moved.fireSuppressed === undefined
      ? []
      : [{ issueId: moved.id, fireSuppressed: moved.fireSuppressed }],
  );
}
function nudgeBatchSummary(
  results: IssueToolNudgeResponse[],
  errors: Array<{ issueId: string; error: string }>,
) {
  return {
    fired: results.filter((result) => result.outcome === 'fired').length,
    deferred: results.filter(
      (result) =>
        result.outcome === 'thread-busy' ||
        result.outcome === 'waiting' ||
        result.outcome === 'queued',
    ).length,
    failed: errors.length + results.filter((result) => result.outcome === 'failed').length,
    results,
    errors,
  };
}
const issueMoveProperties = {
  issueId: { type: 'string' },
  to: { type: 'string', description: 'Target board status key (free transition)' },
  assigneeActorId: {
    type: 'string',
    description: 'Canonical actor id from org_directory (person or agent).',
  },
  assigneeAgentId: {
    type: 'string',
    description: 'Deprecated alias for an agent assignee; mapped to the agent actor.',
  },
  comment: { type: 'string' },
};
const issueCommentProperties = {
  issueId: { type: 'string' },
  body: { type: 'string' },
};
export function createIssueTools(deps: CreateIssueToolsParams): ToolDefinition[] {
  const moveInput = (
    entry: Pick<IssueMoveEntry, 'to' | 'assigneeActorId' | 'assigneeAgentId'>,
  ) => ({
    to: entry.to,
    ...(entry.assigneeActorId !== undefined ? { assigneeActorId: entry.assigneeActorId } : {}),
    ...(entry.assigneeAgentId !== undefined ? { assigneeAgentId: entry.assigneeAgentId } : {}),
  });
  const moveEntry = (scope: CapabilityScope, entry: IssueMoveEntry) =>
    deps.issues.move(scope, entry.issueId, { ...moveInput(entry), comment: entry.comment });
  const previewEntry = (scope: CapabilityScope, input: IssueMoveToolInput) => {
    if (input.moves !== undefined) {
      throw new Error('preview supports one issueId/to, not moves');
    }
    if (input.issueId === undefined || input.to === undefined) {
      throw new Error('preview requires issueId and to');
    }
    return deps.issues.previewMove(scope, input.issueId, moveInput({ ...input, to: input.to }));
  };
  return [
    ...createIssueAssignTools(deps),
    ...createIssueEscalationTools(deps),
    ...createIssueFlowTools(deps),
    ...createIssueVerdictTools(deps),
    tool('issue_move', {
      group: 'issues',
      description: `Move issues to another column by status key (transitions are free within the board): one issueId/to or a moves batch. On a board with a declared edge for the card's current column (a run_settled rule pinned with statusKey that carries a set_status action, visible in issue_board_list and issue_get.next.onSettle), the platform performs that transition when the run settles — do not move the card yourself; issue_move is the manual exception when no edge covers the outcome (or an explicit override). An edge may also filter on the run's verdict recorded with issue_verdict, so a review column can branch on approved versus rejected without a card move. A move while the card's own agent run is active is a self-handoff: accepted, the target column's rules resolve the next owner, the active execution is marked handoff, and the next run starts only after that run settles; the response then reports dispatch.state="handoff" (dispatch.runId is null). Do not retry or wait after it, and issue_move has no stopActiveRun parameter — stop a run with issue_assign (stopActiveRun=true) when that is the intent; a move that would dispatch another agent while a run is active returns the active-execution conflict. Moving into a finished or cancelled column stops the active run and posts a Run stopped comment; a run moving its own card into a finished column is exempt, a cancelled column stops it too. Optional assigneeActorId per entry (canonical; people and agents) or the deprecated assigneeAgentId agent alias; omit to keep the assignee. An agent fires in a started column, a person never starts a run. With open blocks dependencies the move succeeds but fires no agent: fireSuppressed names the open blockers. ruleTrace: ruleId = rule that assigned this move (null when an explicit assignee decided it); matchedRuleIds = rules whose trigger and conditions matched; skippedRules = disabled, dead-ref (points at a missing label, agent or status), assignment-taken (a rule earlier by position already decided the assignee; its other actions still applied), unresolved-target, departed-target, unsupported-target (cannot take the assignment or notification). A rule missing from ruleTrace did not match the trigger or conditions. A batch applies entries one by one and reports { moved, failed, suppressed, moves }: moves carries each success's full result (ruleTrace, fireSuppressed), suppressed lists entries that fired no agent. preview (single issueId/to only) runs the same status/rule/guard/worktree preflight without writing: returns the board rule preview with targetStatusKey, finalStatusKey, resolved assignee/labels/notifications and dispatch fire|waiting|blocked|none (a self-handoff preview is waiting); no move or comment is written.`,
      input: {
        type: 'object',
        properties: {
          ...issueMoveProperties,
          preview: {
            type: 'boolean',
            description: 'Preview only: single issueId/to, rejects moves; writes nothing',
          },
          moves: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueMoveProperties,
              required: ['issueId', 'to'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueMoveToolInput;
          if (input.preview === true) {
            return await previewEntry(scope, input);
          }
          if (input.moves !== undefined) {
            if (input.issueId !== undefined || input.to !== undefined) {
              throw new Error('Provide either issueId/to or moves, not both');
            }
            const outcome = await runBatch(
              input.moves,
              'moves',
              (entry) => moveEntry(scope, entry),
              (entry, error) => ({ issueId: entry.issueId, to: entry.to, error }),
            );
            const suppressed = suppressedMoves(outcome.items);
            return {
              moved: outcome.done,
              failed: outcome.failed,
              suppressed,
              moves: outcome.items,
            };
          }
          if (input.issueId === undefined || input.to === undefined) {
            throw new Error('Provide issueId and to, or a moves array');
          }
          return await moveEntry(scope, { ...input, issueId: input.issueId, to: input.to });
        }),
    }),
    tool('issue_nudge', {
      group: 'issues',
      description: `Re-fire the assigned agent on an issue in a started status (falls back to the column rule agent): one issueId or an issueIds batch. Use after editing description/title so the agent sees fresh content. Returns { issue, outcome, retryAt, message }: fired = fresh run started; queued = the run was admitted to the run-concurrency queue because a limit was reached and starts when a slot frees (do not nudge again); thread-busy = the issue thread already runs a turn, auto-retries at retryAt (do not nudge again); waiting = a run already holds the card or is already queued or parked, nothing new assigned or dispatched — read message for the run id and state; failed = nothing started, read message. A guard-blocked card returns failed with the guard reason; use issue_redispatch only to force through a retryable block. A batch applies one by one and reports { fired, deferred, failed, results, errors }: thread-busy, waiting and queued count as deferred, never as fired; errors lists calls that threw.`,
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          issueIds: { type: 'array', items: { type: 'string' } },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { issueId?: string; issueIds?: string[] };
          if (input.issueIds !== undefined) {
            if (input.issueId !== undefined) {
              throw new Error('Provide either issueId or issueIds, not both');
            }
            const outcome = await runBatch(
              input.issueIds,
              'issueIds',
              (issueId) => deps.issues.nudge(scope, issueId),
              (issueId, error) => ({ issueId, error }),
            );
            return nudgeBatchSummary(outcome.items.map(toIssueToolNudgeResponse), outcome.failed);
          }
          if (input.issueId === undefined) {
            throw new Error('Provide issueId or an issueIds array');
          }
          return toIssueToolNudgeResponse(await deps.issues.nudge(scope, input.issueId));
        }),
    }),
    tool('issue_redispatch', {
      group: 'issues',
      description:
        'Force a fresh dispatch attempt on an issue in a started status (clears blockedReason/retryAt); defaults to the current assignee or the column rule agent, optional agentId override. As an explicit action it lifts the per-status run cap once. Errors if the status is not started or an execution is already active, including a run still waiting in the concurrency queue. Use to retry a suppressed/busy card without moving it.',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          agentId: { type: 'string' },
        },
        required: ['issueId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { issueId: string; agentId?: string };
          return await deps.issues.redispatch(scope, input.issueId, input.agentId);
        }),
    }),
    tool('issue_archive', {
      group: 'issues',
      description: `Hide issues from the active board without deleting them: one issueId or an issueIds batch. Archived issues leave issue_list by default but stay readable via issue_get or issue_list includeArchived=true; archived=false restores. Archiving is silent (no confirmation dialog); use it to keep boards clean after finished work, delete only when the record is truly unwanted. A batch applies one by one and reports { updated, failed }.`,
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          issueIds: { type: 'array', items: { type: 'string' } },
          archived: {
            type: 'boolean',
            description: 'true (default) archives, false restores the issue to the board',
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { issueId?: string; issueIds?: string[]; archived?: boolean };
          const archived = input.archived ?? true;
          if (input.issueIds !== undefined) {
            if (input.issueId !== undefined) {
              throw new Error('Provide either issueId or issueIds, not both');
            }
            const outcome = await runBatch(
              input.issueIds,
              'issueIds',
              (issueId) => deps.issues.archive(scope, issueId, archived),
              (issueId, error) => ({ issueId, error }),
            );
            return { updated: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined) {
            throw new Error('Provide issueId or an issueIds array');
          }
          return await deps.issues.archive(scope, input.issueId, archived);
        }),
    }),
    tool('issue_get', {
      group: 'issues',
      description:
        'Full issue view: comments, subtasks, dependencies/dependents, attachments and board automation rules (which teammate picks the issue up in a status). assignee is {id, kind, displayName}; assigneeAgentId is a derived compatibility field for agent assignees — use assignee.id and assignee.kind. dispatch is an explicit {kind:"agent"|"human"|"none"} state (a person never has a run); an agent dispatch carries state queued/running/needs_input/waiting/handoff/blocked/failed/idle and runId, and handoff means the active run moved the card and the next run waits for settle (runId is null). Also carries attemptsByStatus and attemptsByAssignee (terminal-run counts keyed by status key and assignee key), lastRun (the latest settled execution with outcome, stopReason and its verdict, null when the run recorded no verdict), inStatusSince (the status_entered_at anchor; null until the first transition), clientKey (the board idempotency key or null) and escalation (the applicable status_aged watchdog: policy, statuses, next step position and next step time, measured from the effective SLA anchor — inStatusSince is the status entry, or the last blocker close when that is later — and null while the card has open blockers since it is waiting, not stuck); lastEscalation is the most recent watchdog event recorded for the card (policyName, stepPosition, actionKind, detail, claimedAt, finishedAt), including a step that already moved the card out of the watched column, and null when no watchdog step ever fired for it. Rules run in ascending position (ties by creation time, then id); the first assign or unassign decides the assignee. fireTrail records dispatch attempts (fired, queued, thread-busy, failed, suppressed) as {agentId, statusKey, ruleId?, reason rule|override, outcome, reasonCode?, runId?, error?, retryAt?, at}; a queued entry means the run was admitted to the run-concurrency queue because a limit was reached (reasonCode capacity) and carries its runId, and a following fired entry for the same runId marks the real start. ruleId is present only for the rule that assigned the card (absent when an explicit assignee set it). launchPreview.ruleId names the rule that assigns the issue in its current status (null only when the assignee was set explicitly and no matching rule assigns the same actor). next is a projection of the current state, not a promise: onSettle lists the settle rules that match the current column per outcome, with the assignee each would set, targetStatusKey (the first set_status target of the rule, null when the rule only re-assigns and the card stays in place; a rule carrying set_status is the edge that moves the card, a pinned edge applies only to its source column, and a card moved mid-run fires no other column edge) and verdicts (null when the rule has no verdict filter; a verdict-filtered edge fires only for a run whose recorded verdict is listed and is listed here even before any verdict exists), noVerdict (true only for an edge that fires when the run recorded no verdict; mutually exclusive with verdicts), onStatusEntry (with onStatusEntryStatusKey naming the evaluated status) lists the rules that would fire on entering a status — pass statusKey to project a chosen status entry, otherwise the current status — watchdog the applicable status_aged policy with its next step and time, cap the effective per-status run limit and current attempts, reason the current inactivity code (capacity means the last dispatch was deferred by a run-concurrency limit; its detail names the blocking scope and queue position). Losing rules never appear in fireTrail — use the ruleTrace of issue_move for matched and suppressed rules.',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          statusKey: {
            type: 'string',
            description:
              'Optional: project next.onStatusEntry for entering this status instead of the current one (must exist on the board).',
          },
        },
        required: ['issueId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { issueId: string; statusKey?: string };
          return await deps.issues.get(
            scope,
            input.issueId,
            input.statusKey === undefined ? undefined : { statusKey: input.statusKey },
          );
        }),
    }),
    tool('issue_comment', {
      group: 'issues',
      description: `Add comments to issues on behalf of this agent: one issueId/body or a comments batch. A batch applies one by one and reports { commented, failed }.`,
      input: {
        type: 'object',
        properties: {
          ...issueCommentProperties,
          comments: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueCommentProperties,
              required: ['issueId', 'body'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as {
            issueId?: string;
            body?: string;
            comments?: IssueCommentEntry[];
          };
          if (input.comments !== undefined) {
            if (input.issueId !== undefined || input.body !== undefined) {
              throw new Error('Provide either issueId/body or comments, not both');
            }
            const outcome = await runBatch(
              input.comments,
              'comments',
              (entry) => deps.issues.comment(scope, entry.issueId, entry.body),
              (entry, error) => ({ issueId: entry.issueId, error }),
            );
            return { commented: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined || input.body === undefined) {
            throw new Error('Provide issueId and body, or a comments array');
          }
          return await deps.issues.comment(scope, input.issueId, input.body);
        }),
    }),
  ];
}
