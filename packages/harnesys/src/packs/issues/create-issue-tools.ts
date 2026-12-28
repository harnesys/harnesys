import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueDetail,
  IssueTrackerPort,
  IssueTransitionResult,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { createIssueAssignTools } from './create-issue-assign-tools.ts';
import { createIssueEscalationTools } from './create-issue-escalation-tools.ts';
import { createIssueFlowTools } from './create-issue-flow-tools.ts';
import { createIssueVerdictTools } from './create-issue-verdict-tools.ts';
import {
  type IssueToolNudgeResponse,
  toIssueToolNudgeResponse,
  toIssueToolRedispatchResponse,
} from './issue-tool-rows.ts';
import { runGuard } from './run-guard.ts';

export { ASSIGNEE_KINDS, DEPENDENCY_TYPES, ISSUE_TYPES } from './issue-constants.ts';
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
    deferred: results.filter((result) =>
      ['thread-busy', 'waiting', 'queued'].includes(result.outcome),
    ).length,
    failed: errors.length + results.filter((result) => result.outcome === 'failed').length,
    results,
    errors,
  };
}
const issueMoveProperties = {
  issueId: { type: 'string' },
  to: { type: 'string', description: 'Target board status key (free transition)' },
  assigneeActorId: { type: 'string', description: 'Canonical actor id from org_directory.' },
  assigneeAgentId: { type: 'string', description: 'Deprecated agent assignee alias.' },
  comment: { type: 'string' },
};
const issueCommentProperties = { issueId: { type: 'string' }, body: { type: 'string' } };
const ISSUE_GET_INCLUDE_SOURCE =
  'comments subtasks dependencies dependents attachments rules escalation lastEscalation scriptRuns workflowRuns next dispatch';
export const ISSUE_GET_INCLUDE_TOKENS = ISSUE_GET_INCLUDE_SOURCE.split(' ');
function isIssueGetIncludeToken(value: unknown): value is string {
  return typeof value === 'string' && ISSUE_GET_INCLUDE_TOKENS.includes(value);
}
function projectIssueDetail(detail: IssueDetail, include: string[]) {
  const selected = new Set(include);
  const { next, dispatch, ...core } = detail.issue;
  const issue = {
    ...core,
    ...(selected.has('next') ? { next } : {}),
    ...(selected.has('dispatch') ? { dispatch } : {}),
  };
  return {
    issue,
    ...Object.fromEntries(
      include
        .filter((token) => !['next', 'dispatch'].includes(token) && token in detail)
        .map((token) => [token, detail[token as keyof IssueDetail]]),
    ),
  };
}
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
      sideEffect: 'write',
      group: 'issues',
      description:
        'Move issues to another column by status key (free transitions): one issueId/to or a moves batch. When a declared settle edge covers the card\'s column and outcome (issue_get.next.onSettle targetStatusKey non-null), the platform moves the card on settle — do not call issue_move. A move by the card\'s own active run is a self-handoff: accepted, dispatch.state="handoff" (runId null), the next run starts after settle; issue_move has no stopActiveRun, and a move that would dispatch another agent while a run is active returns the active-execution conflict. Moving into finished/cancelled stops the active run with a Run stopped comment (a run moving its own card into finished is exempt; cancelled stops it too). Optional assigneeActorId per entry (deprecated assigneeAgentId alias); an agent fires in a started column, a person never starts a run. Open blockers suppress agent firing; fireSuppressed names them. Result carries ruleTrace (ruleId, matchedRuleIds, skippedRules). Batch returns { moved, failed, suppressed, moves }: moves carries each full result. preview=true (single issueId/to) runs the rule/dispatch preflight and writes nothing; an active script gate in the current column reports blocked, a resolved gate script or self-move waiting. Moving out of a column waiting on a gate cancels that active gate. Workflow rules and ruleTrace reasons: load the issue-ops skill.',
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
      sideEffect: 'write',
      group: 'issues',
      description: `Re-fire the assigned agent on an issue in a started status (falls back to the column rule agent): one issueId or an issueIds batch. Use after editing description/title so the agent sees fresh content. Returns { issue, outcome, retryAt, message }: fired = fresh run started; queued = the run was admitted to the run-concurrency queue because a limit was reached and starts when a slot frees (do not nudge again); thread-busy = the issue thread already runs a turn, auto-retries at retryAt (do not nudge again); waiting = a run already holds the card or is already queued or parked, nothing new assigned or dispatched — read message for the run id and state; failed = nothing started, read message. A guard-blocked card returns failed with the guard reason; a running or unhandled script gate returns failed with its blockedReason, while a settled failed script gate can be bypassed by nudge; use issue_redispatch to force through a retryable block. A batch applies one by one and reports { fired, deferred, failed, results, errors }: thread-busy, waiting and queued count as deferred, never as fired; errors lists calls that threw.`,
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
      sideEffect: 'write',
      group: 'issues',
      description:
        'Force a fresh dispatch attempt on an issue in a started status (clears blockedReason/retryAt on success); defaults to the current assignee or the column rule agent, optional agentId override. As an explicit action it lifts the per-status run cap once and may bypass a settled failed script gate. Returns { issue, outcome, retryAt, message }: fired = fresh run started; queued = admitted to the run-concurrency queue and starts when a slot frees (do not redispatch again); thread-busy = the issue thread already runs a turn and the fire retries automatically at retryAt (do not redispatch again); waiting = a run holds the card or dispatch is pending/idempotent/handoff-pending, nothing new started — read message; failed = nothing started (guard, script/workflow gate, worktree, handoff-blocked, or launch error; a running or unhandled gate still returns the card blocked with blockedReason) — read message. Errors if the status is not started, the assignee is human, or an execution is already active, including a run still waiting in the concurrency queue. Use to retry a suppressed/busy card without moving it.',
      input: {
        type: 'object',
        properties: { issueId: { type: 'string' }, agentId: { type: 'string' } },
        required: ['issueId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { issueId: string; agentId?: string };
          return toIssueToolRedispatchResponse(
            await deps.issues.redispatch(scope, input.issueId, input.agentId),
          );
        }),
    }),
    tool('issue_archive', {
      sideEffect: 'write',
      group: 'issues',
      description: `Hide issues from the active board without deleting them: one issueId or an issueIds batch. Archived issues leave issue_list by default but stay readable via issue_get or issue_list includeArchived=true; archived=false restores. Archiving is silent (no confirmation dialog); use it to keep boards clean after finished work, delete only when the record is truly unwanted. Archiving cancels active scripts for the card with script cancelled: issue archived and returns the current snapshot after cancellation; restoring never replays an old script result. A batch applies one by one and reports { updated, failed }.`,
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          issueIds: { type: 'array', items: { type: 'string' } },
          archived: { type: 'boolean', description: 'true archives (default); false restores.' },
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
      sideEffect: 'read',
      group: 'issues',
      description:
        'Full issue view: comments, subtasks, dependencies/dependents, attachments, board rules and recent scriptRuns (script step runs with status, outcome, verdict, exitCode, durationMs, summary, diagnostics, output tails, cwd, matchedRuleId and handledAt) and, when present, workflowRuns (workflow steps or card runs with workflowId, workflowVersion, runId, phase, status, outcome, verdict, result, error, matchedRuleId and handledAt; limit 20). assignee is {id, kind, displayName}; assigneeAgentId is a derived compatibility alias. dispatch is {kind:"agent"|"human"|"none"}; an agent dispatch carries state queued/running/needs_input/waiting/handoff/blocked/failed/idle and runId (handoff: the active run moved the card, runId null). Also returns attemptsByStatus, attemptsByAssignee, lastRun (outcome, stopReason, verdict|null), inStatusSince, clientKey, escalation (applicable status_aged watchdog, null while open blockers), lastEscalation (most recent watchdog event or null), fireTrail (dispatch attempts), launchPreview.ruleId, reason (closed inactivity code) and next: onSettle (settle rules matching the current column with targetStatusKey, verdicts|null, noVerdict and assignee; non-null targetStatusKey means the platform moves the card on settle), onStatusEntry (rules for entering the current or chosen statusKey), watchdog and cap. Pass statusKey to project next.onStatusEntry for that status. Optional include (comments, subtasks, dependencies, dependents, attachments, rules, escalation, lastEscalation, scriptRuns, workflowRuns, next, dispatch) projects the response: only the selected top-level sections are returned, and next/dispatch are stripped from issue unless listed; empty include returns the core issue only; omitted include returns the full detail unchanged. Field meanings and the standing-card decision table: load the issue-ops skill.',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          statusKey: {
            type: 'string',
            description: 'Optional: project next.onStatusEntry for this status key.',
          },
          include: {
            type: 'array',
            items: { type: 'string', enum: ISSUE_GET_INCLUDE_TOKENS },
            description: 'Optional projection; omit for the full detail.',
          },
        },
        required: ['issueId'],
        additionalProperties: false,
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as { issueId: string; statusKey?: string; include?: unknown };
          const requested = input.include;
          if (
            requested !== undefined &&
            (!Array.isArray(requested) || !requested.every(isIssueGetIncludeToken))
          ) {
            return {
              error: `issue_get: invalid include; valid tokens: ${ISSUE_GET_INCLUDE_TOKENS.join(', ')}`,
            };
          }
          const detail = await deps.issues.get(
            scope,
            input.issueId,
            input.statusKey === undefined ? undefined : { statusKey: input.statusKey },
          );
          return requested === undefined
            ? detail
            : projectIssueDetail(detail, [...new Set(requested as string[])]);
        }),
    }),
    tool('issue_comment', {
      sideEffect: 'write',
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
