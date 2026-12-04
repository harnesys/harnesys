import type { AssignmentTarget, IssueDispatchState } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import type { ActorPickerEntry } from '@/entities/actor';
import { useIssueStore } from '@/entities/issue';
import { ApiError, assignIssue, unassignIssue } from '@/shared/api';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import { errorMessage } from './issue-errors';

export function assignmentTargetForEntry(entry: ActorPickerEntry): AssignmentTarget {
  return entry.kind === 'unit'
    ? { kind: 'department-lead', departmentId: entry.id }
    : { kind: 'actor', actorId: entry.actor.id };
}

export async function assignIssueEntry(
  orgId: string,
  issueId: string,
  entry: ActorPickerEntry,
): Promise<boolean> {
  return runAssignment(orgId, issueId, assignmentTargetForEntry(entry));
}

export async function unassignIssueEntry(orgId: string, issueId: string): Promise<boolean> {
  try {
    const issue = await unassignIssue(orgId, issueId);
    useIssueStore.getState().upsert(issue);
    return true;
  } catch (error) {
    if (errorCodeOf(error) === 'IssueHasActiveRun' && (await confirmStopRun('unassign'))) {
      try {
        const issue = await unassignIssue(orgId, issueId, { stopActiveRun: true });
        useIssueStore.getState().upsert(issue);
        return true;
      } catch (retryError) {
        toast.add({
          title: 'Unassign failed',
          description: errorMessage(retryError),
          type: 'error',
        });
        return false;
      }
    }
    toast.add({ title: 'Unassign failed', description: errorMessage(error), type: 'error' });
    return false;
  }
}

async function runAssignment(
  orgId: string,
  issueId: string,
  target: AssignmentTarget,
): Promise<boolean> {
  try {
    const issue = await assignIssue(orgId, issueId, { target });
    useIssueStore.getState().upsert(issue);
    return true;
  } catch (error) {
    if (errorCodeOf(error) === 'IssueHasActiveRun' && (await confirmStopRun('assign'))) {
      try {
        const issue = await assignIssue(orgId, issueId, { target, stopActiveRun: true });
        useIssueStore.getState().upsert(issue);
        return true;
      } catch (retryError) {
        toast.add({
          title: 'Assign failed',
          description: errorMessage(retryError),
          type: 'error',
        });
        return false;
      }
    }
    toast.add({ title: 'Assign failed', description: errorMessage(error), type: 'error' });
    return false;
  }
}

function confirmStopRun(action: 'assign' | 'unassign'): Promise<boolean> {
  return alert.confirm({
    title: 'Stop the current run and assign?',
    description:
      action === 'assign'
        ? 'The assignee changed while a run is active. The run stops first, then the new assignee takes over.'
        : 'The issue has an active run. The run stops before the assignee is cleared.',
    confirmText: 'Stop run and continue',
    variant: 'destructive',
    testId: 'issue-assignment-stop-run-confirm',
  });
}

function errorCodeOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object') {
    return null;
  }
  const body = error.body as { errorCode?: unknown; details?: { code?: unknown } };
  if (typeof body.details?.code === 'string') {
    return body.details.code;
  }
  return typeof body.errorCode === 'string' ? body.errorCode : null;
}

export function issueWaitingForFreeRun(issue: IssueRecord): boolean {
  const dispatch = issue.dispatch;
  if (dispatch?.kind === 'agent') {
    if (dispatch.runId !== null) {
      return false;
    }
    if (dispatch.state === 'waiting') {
      return true;
    }
  }
  const last = issue.fireTrail?.at(-1);
  return (
    last?.outcome === 'thread-busy' &&
    issue.retryAt !== null &&
    issue.retryAt !== undefined &&
    Date.parse(issue.retryAt) > Date.now()
  );
}

export type DispatchTone = 'none' | 'human' | 'agent' | 'blocked';

export interface DispatchLine {
  text: string;
  tone: DispatchTone;
  retryAt?: string | null;
}

export function dispatchLine(issue: IssueRecord): DispatchLine {
  const dispatch = issue.dispatch;
  if (!dispatch) {
    return assigneeOnlyLine(issue);
  }
  if (dispatch.kind === 'none') {
    return { text: 'Unassigned', tone: 'none' };
  }
  if (dispatch.kind === 'human') {
    return { text: `Waiting on ${issue.assignee?.displayName ?? 'a team member'}`, tone: 'human' };
  }
  if (issue.assignee?.status === 'inactive') {
    return { text: 'Agent archived', tone: 'blocked' };
  }
  const name = issue.assignee?.displayName ?? 'Agent';
  if (issueWaitingForFreeRun(issue)) {
    return {
      text: `Waiting for a free run: ${name}`,
      tone: 'agent',
      retryAt: issue.retryAt ?? null,
    };
  }
  return {
    text: agentStateText(dispatch, name, issue.blockedReason ?? null),
    tone: agentTone(dispatch),
  };
}

function assigneeOnlyLine(issue: IssueRecord): DispatchLine {
  if (!issue.assignee) {
    return { text: 'Unassigned', tone: 'none' };
  }
  return issue.assignee.kind === 'user'
    ? { text: `Waiting on ${issue.assignee.displayName}`, tone: 'human' }
    : { text: `Assigned: ${issue.assignee.displayName}`, tone: 'agent' };
}

function agentStateText(
  dispatch: Extract<IssueDispatchState, { kind: 'agent' }>,
  name: string,
  blocked: string | null,
): string {
  switch (dispatch.state) {
    case 'running':
      return `Running: ${name}`;
    case 'queued':
      return `Queued: ${name}`;
    case 'needs_input':
      return `Needs input: ${name}`;
    case 'waiting':
      return `Waiting on ${name}`;
    case 'handoff':
      return `Handoff: ${name}`;
    case 'blocked':
      return `Blocked: ${blocked ?? 'waiting for a free run'}`;
    case 'failed':
      return `Failed: ${name}`;
    case 'idle':
      return `Idle: ${name}`;
  }
}

function agentTone(dispatch: Extract<IssueDispatchState, { kind: 'agent' }>): DispatchTone {
  return dispatch.state === 'blocked' || dispatch.state === 'failed' ? 'blocked' : 'agent';
}
