import {
  type IssuePublic,
  type RuleNotificationTarget,
  type WorkflowIssueOpContext,
  type WorkflowIssueWaitInput,
  type WorkflowIssueWaitMode,
  type WorkflowIssueWaitOutcome,
  type WorkflowIssueWaitPollResult,
  type WorkflowNotifyTarget,
  workflowIssueWaitIdsOf,
} from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  type RuleDirectorySnapshot,
  resolveRuleNotifyTargets,
} from '../../domain/issue/rule-targets.ts';

export const WAIT_POLL_MS = 250;

export interface ActingActor {
  principal?: Principal;
  agentId?: string | null;
  actorId: string | null;
}

export async function resolveActingActor(
  actors: ActorDirectoryPort,
  context: WorkflowIssueOpContext,
): Promise<ActingActor> {
  if (context.initiator === null) {
    return { actorId: null };
  }
  const actor = await actors.findById(context.orgId, context.initiator.id);
  const resolved: ActorRecord | null =
    actor ??
    (context.initiator.kind === 'agent'
      ? await actors.findByRef(context.orgId, 'agent', context.initiator.id)
      : await actors.findByRef(context.orgId, 'user', context.initiator.id));
  if (resolved === null) {
    return { actorId: null };
  }
  if (resolved.kind === 'agent') {
    return { agentId: resolved.refId, actorId: resolved.id };
  }
  return {
    principal: {
      kind: 'user',
      userId: resolved.refId,
      orgId: context.orgId,
      capabilities: ['desk.write'],
      isHostAdmin: false,
    },
    actorId: resolved.id,
  };
}

export function actingRequest(acting: ActingActor): {
  principal?: Principal;
  actorAgentId?: string | null;
} {
  return {
    ...(acting.principal === undefined ? {} : { principal: acting.principal }),
    ...(acting.agentId === undefined ? {} : { actorAgentId: acting.agentId }),
  };
}

export function idempotencyClientKey(context: WorkflowIssueOpContext, suffix: string): string {
  const raw = `${context.idempotencyKey}:${suffix}`;
  return raw.length <= 128 ? raw : raw.slice(raw.length - 128);
}

export function resolveNotifyTargets(input: {
  snapshot: RuleDirectorySnapshot;
  target: WorkflowNotifyTarget;
  context: WorkflowIssueOpContext;
  issue: { assigneeActorId: string | null; createdByActorId: string | null } | null;
}): string[] {
  const ruleTarget: RuleNotificationTarget = mapNotifyTarget(input.target);
  const resolved = resolveRuleNotifyTargets({
    snapshot: input.snapshot,
    target: ruleTarget,
    context: {
      assigneeActorId: input.issue?.assigneeActorId ?? null,
      authorActorId: input.issue?.createdByActorId ?? null,
    },
  });
  return resolved.actors.map((actor) => actor.id);
}

function mapNotifyTarget(target: WorkflowNotifyTarget): RuleNotificationTarget {
  switch (target.kind) {
    case 'actor':
      return { targetKind: 'actor', actorId: target.actorId };
    case 'org-role':
      return { targetKind: 'org-role', role: target.role };
    case 'issue-assignee':
      return { targetKind: 'assignee' };
    case 'issue-author':
      return { targetKind: 'author' };
    case 'initiator':
      return { targetKind: 'actor', actorId: 'initiator' };
  }
}

export interface WaitIssueEntry {
  row: IssueRecord;
  settled: boolean;
}

export async function loadWaitEntry(input: {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  orgId: string;
  issueId: string;
  until: 'closed' | 'finished';
}): Promise<WaitIssueEntry> {
  const row = await input.issues.findById(input.orgId, input.issueId);
  if (row === undefined) {
    throw new IssueNotFoundException(input.issueId);
  }
  const board = await input.boards.findById(input.orgId, row.boardId);
  const category = board?.statuses.find((status) => status.key === row.statusKey)?.category;
  const closed = row.closedAt !== null || row.archivedAt !== null;
  const finished = closed || category === 'finished' || category === 'cancelled';
  const settled = input.until === 'closed' ? closed : finished;
  return { row, settled };
}

export function waitOutcomeOf(
  settled: boolean,
  mode: WorkflowIssueWaitMode,
): WorkflowIssueWaitOutcome {
  if (!settled) {
    return 'timeout';
  }
  return mode === 'any' ? 'any-settled' : 'all-settled';
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollIssueWait(input: {
  context: WorkflowIssueOpContext;
  input: WorkflowIssueWaitInput;
  deadlineMs: number | null;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  one: (orgId: string, row: IssueRecord) => Promise<IssuePublic>;
}): Promise<WorkflowIssueWaitPollResult> {
  const issueIds = workflowIssueWaitIdsOf(input.input);
  const issues = await Promise.all(
    issueIds.map((issueId) =>
      loadWaitEntry({
        issues: input.issues,
        boards: input.boards,
        orgId: input.context.orgId,
        issueId,
        until: input.input.until,
      }),
    ),
  );
  const settledRows = issues.filter((entry) => entry.settled);
  const settled =
    input.input.mode === 'any' ? settledRows.length > 0 : settledRows.length === issues.length;
  if (settled || (input.deadlineMs !== null && Date.now() >= input.deadlineMs)) {
    return {
      status: 'ready',
      output: {
        settled,
        reason: waitOutcomeOf(settled, input.input.mode),
        issues: await Promise.all(issues.map((entry) => input.one(input.context.orgId, entry.row))),
      },
    };
  }
  return { status: 'pending' };
}
