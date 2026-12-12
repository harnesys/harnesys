import type { ActorRef, IssueFireTrailEntry, IssuePriority, IssueType } from '@harnesys/contracts';
import type { UpdateObject } from 'kysely';
import type { IssueInsert, IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import { resolveIssueBranch } from '../../domain/issue/issue-worktree-binding.ts';
import type { IssuesTable, OrgDB } from '../persistence/schema/org-db.ts';

type IssueRow = IssuesTable;
type IssueUpdate = UpdateObject<OrgDB, 'issues'>;

export interface ActorIndexEntry {
  ref: ActorRef;
  refId: string;
}

export function parseLabels(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function parseFireTrail(raw: string): IssueFireTrailEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is IssueFireTrailEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as IssueFireTrailEntry).agentId === 'string' &&
        typeof (item as IssueFireTrailEntry).statusKey === 'string' &&
        typeof (item as IssueFireTrailEntry).reason === 'string' &&
        typeof (item as IssueFireTrailEntry).at === 'string',
    );
  } catch {
    return [];
  }
}

export function toIssue(
  row: IssueRow,
  actors: ReadonlyMap<string, ActorIndexEntry> = new Map(),
): IssueRecord {
  const assignee =
    row.assignee_actor_id === null ? null : (actors.get(row.assignee_actor_id) ?? null);
  return {
    id: row.id,
    orgId: row.org_id,
    boardId: row.board_id,
    title: row.title,
    description: row.description,
    statusKey: row.status_key,
    priority: row.priority as IssuePriority,
    type: row.type as IssueType,
    assigneeActorId: row.assignee_actor_id,
    assignee: assignee?.ref ?? null,
    assigneeAgentId: assignee?.ref.kind === 'agent' ? assignee.refId : null,
    assignedByActorId: row.assigned_by_actor_id,
    assignedBy:
      row.assigned_by_actor_id === null
        ? null
        : (actors.get(row.assigned_by_actor_id)?.ref ?? null),
    assignedAt: row.assigned_at,
    createdByActorId: row.created_by_actor_id,
    createdBy:
      row.created_by_actor_id === null ? null : (actors.get(row.created_by_actor_id)?.ref ?? null),
    labels: parseLabels(row.labels),
    parentIssueId: row.parent_issue_id,
    startDate: row.start_date,
    dueDate: row.due_date,
    closedAt: row.closed_at,
    fireTrail: parseFireTrail(row.fire_trail),
    blockedReason: row.blocked_reason,
    retryAt: row.retry_at,
    sourceId: row.source_id ?? null,
    workspaceSubpath: row.workspace_subpath ?? null,
    branch: resolveIssueBranch({
      branch: row.branch,
      worktreeBaseBranch: row.worktree_base_branch,
    }),
    worktreeOnStatus: row.worktree_on_status ?? null,
    archivedAt: row.archived_at ?? null,
    statusEnteredAt: row.status_entered_at ?? null,
    clientKey: row.client_key ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toRow(rec: IssueInsert): IssueRow {
  return {
    id: rec.id,
    org_id: rec.orgId,
    board_id: rec.boardId,
    title: rec.title,
    description: rec.description,
    status_key: rec.statusKey,
    priority: rec.priority,
    type: rec.type,
    assignee_actor_id: null,
    assigned_by_actor_id: null,
    assigned_at: null,
    created_by_actor_id: rec.createdByActorId,
    labels: JSON.stringify(rec.labels),
    parent_issue_id: rec.parentIssueId,
    start_date: rec.startDate,
    due_date: rec.dueDate,
    closed_at: rec.closedAt,
    fire_trail: JSON.stringify(rec.fireTrail),
    blocked_reason: rec.blockedReason ?? null,
    retry_at: rec.retryAt ?? null,
    source_id: rec.sourceId,
    workspace_subpath: rec.workspaceSubpath,
    worktree_base_branch: null,
    branch: rec.branch,
    worktree_on_status: rec.worktreeOnStatus,
    archived_at: rec.archivedAt,
    status_entered_at: rec.createdAt,
    client_key: rec.clientKey ?? null,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

export function issuePatchUpdates(patch: IssuePatch): IssueUpdate {
  const updates: IssueUpdate = {};
  applyIssueContent(updates, patch);
  applyIssueLinks(updates, patch);
  applyIssueFlags(updates, patch);
  return updates;
}

function applyIssueContent(updates: IssueUpdate, patch: IssuePatch): void {
  if (patch.boardId !== undefined) {
    updates.board_id = patch.boardId;
  }
  if (patch.title !== undefined) {
    updates.title = patch.title;
  }
  if (patch.description !== undefined) {
    updates.description = patch.description;
  }
  if (patch.statusKey !== undefined) {
    updates.status_key = patch.statusKey;
  }
  if (patch.priority !== undefined) {
    updates.priority = patch.priority;
  }
  if (patch.type !== undefined) {
    updates.type = patch.type;
  }
  if (patch.labels !== undefined) {
    updates.labels = JSON.stringify(patch.labels);
  }
}

function applyIssueLinks(updates: IssueUpdate, patch: IssuePatch): void {
  if (patch.parentIssueId !== undefined) {
    updates.parent_issue_id = patch.parentIssueId;
  }
  if (patch.sourceId !== undefined) {
    updates.source_id = patch.sourceId;
  }
  if (patch.workspaceSubpath !== undefined) {
    updates.workspace_subpath = patch.workspaceSubpath;
  }
  if (patch.branch !== undefined) {
    updates.branch = patch.branch;
    if (patch.branch === null) {
      updates.worktree_base_branch = null;
    }
  }
  if (patch.worktreeOnStatus !== undefined) {
    updates.worktree_on_status = patch.worktreeOnStatus;
  }
}

function applyIssueFlags(updates: IssueUpdate, patch: IssuePatch): void {
  if (patch.startDate !== undefined) {
    updates.start_date = patch.startDate;
  }
  if (patch.dueDate !== undefined) {
    updates.due_date = patch.dueDate;
  }
  if (patch.closedAt !== undefined) {
    updates.closed_at = patch.closedAt;
  }
  if (patch.fireTrail !== undefined) {
    updates.fire_trail = JSON.stringify(patch.fireTrail);
  }
  if (patch.blockedReason !== undefined) {
    updates.blocked_reason = patch.blockedReason;
  }
  if (patch.retryAt !== undefined) {
    updates.retry_at = patch.retryAt;
  }
  if (patch.archivedAt !== undefined) {
    updates.archived_at = patch.archivedAt;
  }
  if (patch.updatedAt !== undefined) {
    updates.updated_at = patch.updatedAt;
  }
}
