import { Injectable } from '@harnesys/brix';
import type { IssueFireTrailEntry, IssuePriority, IssueType } from '@harnesys/contracts';
import type { Kysely, Transaction, UpdateObject } from 'kysely';
import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueInsert, IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { resolveIssueBranch } from '../../domain/issue/issue-worktree-binding.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssuesTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type IssueRow = IssuesTable;
type IssueUpdate = UpdateObject<OrgDB, 'issues'>;

@Injectable()
export class IssueRepositoryAdapter extends IssueRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async listByOrg(orgId: string): Promise<IssueRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toIssue);
  }

  async findById(orgId: string, id: string): Promise<IssueRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toIssue(row);
  }

  async listChildren(orgId: string, parentIssueId: string): Promise<IssueRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('parent_issue_id', '=', parentIssueId)
      .execute();
    return rows.map(toIssue);
  }

  async insert(rec: IssueInsert): Promise<IssueRecord> {
    const session = await this.provider.openOrg(rec.orgId);
    const row = await this.writeExecutor(rec.orgId, session)
      .insertInto('issues')
      .values(toRow(rec))
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new Error(`issue ${rec.id} was not stored`);
    }
    return toIssue(row);
  }

  async update(orgId: string, id: string, patch: IssuePatch): Promise<IssueRecord> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.writeExecutor(orgId, session)
      .updateTable('issues')
      .set(issuePatchUpdates(patch))
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new IssueNotFoundException(id);
    }
    return toIssue(row);
  }

  async delete(orgId: string, id: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('issues')
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
  }

  async clearLabelFromAll(orgId: string, labelId: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const rows = await executor
        .selectFrom('issues')
        .select(['id', 'labels'])
        .where('org_id', '=', orgId)
        .execute();
      for (const row of rows) {
        const labels = parseLabels(row.labels);
        if (!labels.includes(labelId)) {
          continue;
        }
        await executor
          .updateTable('issues')
          .set({ labels: JSON.stringify(labels.filter((item) => item !== labelId)) })
          .where('org_id', '=', orgId)
          .where('id', '=', row.id)
          .execute();
      }
    });
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }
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

export function toIssue(row: IssueRow): IssueRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    boardId: row.board_id,
    title: row.title,
    description: row.description,
    statusKey: row.status_key,
    priority: row.priority as IssuePriority,
    type: row.type as IssueType,
    assigneeAgentId: row.assignee_agent_id,
    labels: parseLabels(row.labels),
    parentIssueId: row.parent_issue_id,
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRow(rec: IssueInsert): IssueRow {
  return {
    id: rec.id,
    org_id: rec.orgId,
    board_id: rec.boardId,
    title: rec.title,
    description: rec.description,
    status_key: rec.statusKey,
    priority: rec.priority,
    type: rec.type,
    assignee_agent_id: rec.assigneeAgentId,
    labels: JSON.stringify(rec.labels),
    parent_issue_id: rec.parentIssueId,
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
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

function issuePatchUpdates(patch: IssuePatch): IssueUpdate {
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
  if (patch.assigneeAgentId !== undefined) {
    updates.assignee_agent_id = patch.assigneeAgentId;
  }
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
