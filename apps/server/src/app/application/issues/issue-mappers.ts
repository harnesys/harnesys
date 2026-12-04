import type {
  BoardRule,
  IssueAttachmentPublic,
  IssueBoardPublic,
  IssueCommentPublic,
  IssueDependencyPublic,
  IssueDispatchState,
  IssueLabelPublic,
  IssuePublic,
  IssueWorktreeRef,
} from '@harnesys/contracts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type {
  IssueAttachmentRecord,
  IssueCommentRecord,
  IssueDependencyRecord,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import type { IssueLabelRecord } from '../../domain/issue/label.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { gitWorktreePath } from '../../domain/source/git-repository-layout.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';

export interface IssuePublicDeps {
  worktrees: RepositoryWorktreePort;
  layout: HostFsLayoutPort;
  hostId: string;
  dispatch: (issue: IssueRecord) => Promise<IssueDispatchState>;
}

export async function toIssuePublic(
  record: IssueRecord,
  deps: IssuePublicDeps,
): Promise<IssuePublic> {
  return {
    id: record.id,
    boardId: record.boardId,
    title: record.title,
    description: record.description,
    statusKey: record.statusKey,
    priority: record.priority,
    type: record.type,
    assigneeActorId: record.assigneeActorId,
    assigneeKind: record.assignee?.kind ?? 'none',
    assignee: record.assignee,
    assignedBy: record.assignedBy,
    assignedAt: record.assignedAt,
    createdBy: record.createdBy,
    dispatch: await deps.dispatch(record),
    labels: record.labels,
    parentIssueId: record.parentIssueId,
    dueDate: record.dueDate,
    closedAt: record.closedAt,
    fireTrail: record.fireTrail,
    blockedReason: record.blockedReason,
    retryAt: record.retryAt,
    sourceId: record.sourceId,
    workspaceSubpath: record.workspaceSubpath,
    branch: record.branch,
    worktreeOnStatus: record.worktreeOnStatus,
    archivedAt: record.archivedAt,
    worktree: await issueWorktreeRef(record, deps),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

async function issueWorktreeRef(
  record: IssueRecord,
  deps: Pick<IssuePublicDeps, 'worktrees' | 'layout' | 'hostId'>,
): Promise<IssueWorktreeRef | null> {
  const branch = record.branch?.trim();
  if (!record.sourceId || !branch) {
    return null;
  }
  const row = await deps.worktrees.findActiveByBranch(
    record.orgId,
    record.sourceId,
    deps.hostId,
    branch,
  );
  if (!row || (row.state !== 'ready' && row.state !== 'creating')) {
    return null;
  }
  return {
    id: row.id,
    branch: row.branch,
    path: gitWorktreePath(
      {
        bareRepoPath: deps.layout.orgSourceDir(record.orgId, record.sourceId),
        worktreesRoot: deps.layout.sourceWorktreesDir(record.orgId, record.sourceId),
      },
      row.id,
    ),
  };
}

export function toBoardPublic(record: IssueBoardRecord): IssueBoardPublic {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    color: record.color,
    icon: record.icon,
    departmentId: record.departmentId ?? null,
    status: record.status,
    archivedAt: record.archivedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    statuses: record.statuses,
    rules: record.rules.map(toRulePublic),
  };
}

export function toRulePublic(record: BoardRuleRecord): BoardRule {
  return {
    id: record.id,
    ...(record.name ? { name: record.name } : {}),
    trigger: record.trigger,
    conditions: record.conditions,
    guards: record.guards,
    actions: record.actions,
    position: record.position,
    enabled: record.enabled,
  };
}

export function toCommentPublic(record: IssueCommentRecord): IssueCommentPublic {
  return {
    id: record.id,
    issueId: record.issueId,
    authorType: record.authorType,
    authorAgentId: record.authorAgentId,
    author: record.author,
    body: record.body,
    createdAt: record.createdAt,
  };
}

export function toDependencyPublic(record: IssueDependencyRecord): IssueDependencyPublic {
  return {
    issueId: record.issueId,
    dependsOnIssueId: record.dependsOnIssueId,
    type: record.type,
    createdAt: record.createdAt,
  };
}

export function toLabelPublic(record: IssueLabelRecord): IssueLabelPublic {
  return {
    id: record.id,
    title: record.title,
    color: record.color,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toAttachmentPublic(record: IssueAttachmentRecord): IssueAttachmentPublic {
  return {
    id: record.id,
    issueId: record.issueId,
    kind: record.kind,
    name: record.name,
    mediaType: record.mediaType,
    kindMedia: record.kindMedia,
    sizeBytes: record.sizeBytes,
    path: record.path,
    sourceId: record.sourceId,
    sourcePath: record.sourcePath,
    createdAt: record.createdAt,
  };
}
