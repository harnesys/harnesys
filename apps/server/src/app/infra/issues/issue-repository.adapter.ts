import { Injectable } from '@harnesys/brix';
import type { ActorKind, ActorStatus } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import {
  IssueClientKeyDuplicateException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import type {
  IssueBoardWindowPage,
  IssueBoardWindowQuery,
  IssueInsert,
  IssuePatch,
  IssueRecord,
} from '../../domain/issue/issue.ts';
import { statusEnteredAtForPatch } from '../../domain/issue/issue.ts';
import {
  type IssueListFilter,
  IssueRepositoryPort,
} from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { orgSessionDialect } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssuesTable, OrgDB } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';
import {
  selectFilteredIssues,
  selectIssuesByBoard,
  selectIssuesByIds,
} from './issue-repository.queries.ts';
import {
  type ActorIndexEntry,
  issuePatchUpdates,
  parseLabels,
  toIssue,
  toRow,
} from './issue-repository.rows.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type IssueRow = IssuesTable;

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
    const executor = this.readExecutor(orgId, session);
    const rows = await executor
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return await this.mapRows(orgId, rows, executor);
  }

  override async listByBoard(orgId: string, boardId: string): Promise<IssueRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    return await this.mapRows(orgId, await selectIssuesByBoard(executor, orgId, boardId), executor);
  }

  override async listByIds(orgId: string, ids: readonly string[]): Promise<IssueRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    return await this.mapRows(orgId, await selectIssuesByIds(executor, orgId, ids), executor);
  }

  override async listFiltered(orgId: string, filter: IssueListFilter): Promise<IssueRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    return await this.mapRows(
      orgId,
      await selectFilteredIssues(executor, orgId, filter, orgSessionDialect(session)),
      executor,
    );
  }

  async listByBoardWindow(
    orgId: string,
    input: IssueBoardWindowQuery,
  ): Promise<IssueBoardWindowPage> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    let rowsQuery = executor
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('board_id', '=', input.boardId)
      .where('created_at', '>=', input.from)
      .where('created_at', '<=', input.to);
    let countQuery = executor
      .selectFrom('issues')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('org_id', '=', orgId)
      .where('board_id', '=', input.boardId)
      .where('created_at', '>=', input.from)
      .where('created_at', '<=', input.to);
    if (input.statusKey !== undefined) {
      rowsQuery = rowsQuery.where('status_key', '=', input.statusKey);
      countQuery = countQuery.where('status_key', '=', input.statusKey);
    }
    const rows = await rowsQuery
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .limit(input.limit)
      .offset(input.offset)
      .execute();
    const count = await countQuery.executeTakeFirst();
    return {
      items: await this.mapRows(orgId, rows, executor),
      total: Number(count?.count ?? 0),
    };
  }

  async findById(orgId: string, id: string): Promise<IssueRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    const [issue] = await this.mapRows(orgId, [row], executor);
    if (issue === undefined) {
      throw new Error('issue was not read back');
    }
    return issue;
  }

  async listChildren(orgId: string, parentIssueId: string): Promise<IssueRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const rows = await executor
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('parent_issue_id', '=', parentIssueId)
      .execute();
    return await this.mapRows(orgId, rows, executor);
  }

  async findByBoardAndClientKey(
    orgId: string,
    boardId: string,
    clientKey: string,
  ): Promise<IssueRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('issues')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('board_id', '=', boardId)
      .where('client_key', '=', clientKey)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    const [issue] = await this.mapRows(orgId, [row], executor);
    if (issue === undefined) {
      throw new Error('issue was not read back');
    }
    return issue;
  }

  async insert(rec: IssueInsert): Promise<IssueRecord> {
    return await this.transactions.runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const executor = this.writeExecutor(rec.orgId);
        let row: IssueRow | undefined;
        try {
          row = await executor
            .insertInto('issues')
            .values(toRow(rec))
            .returningAll()
            .executeTakeFirst();
        } catch (error) {
          if (rec.clientKey != null && isUniqueViolation(error)) {
            throw new IssueClientKeyDuplicateException(rec.boardId, rec.clientKey);
          }
          throw error;
        }
        if (row === undefined) {
          throw new Error(`issue ${rec.id} was not stored`);
        }
        const [issue] = await this.mapRows(rec.orgId, [row], executor);
        if (issue === undefined) {
          throw new Error('issue was not read back');
        }
        return issue;
      },
      'issue insert',
    );
  }

  async update(orgId: string, id: string, patch: IssuePatch): Promise<IssueRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = this.writeExecutor(orgId);
        const current = await executor
          .selectFrom('issues')
          .select('status_key')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .executeTakeFirst();
        const updates = issuePatchUpdates(patch);
        const enteredAt =
          current === undefined
            ? undefined
            : statusEnteredAtForPatch(patch, current.status_key, patch.updatedAt ?? now());
        if (enteredAt !== undefined) {
          updates.status_entered_at = enteredAt;
        }
        const row = await executor
          .updateTable('issues')
          .set(updates)
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new IssueNotFoundException(id);
        }
        const [issue] = await this.mapRows(orgId, [row], executor);
        if (issue === undefined) {
          throw new Error('issue was not read back');
        }
        return issue;
      },
      'issue update',
    );
  }

  async delete(orgId: string, id: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await this.writeExecutor(orgId)
          .deleteFrom('issues')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'issue delete',
    );
  }

  async clearLabelFromAll(orgId: string, labelId: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      await this.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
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

  private writeExecutor(orgId: string): OrgExecutor {
    return writeExecutorFor(orgId);
  }

  private async mapRows(
    orgId: string,
    rows: readonly IssueRow[],
    executor: OrgExecutor,
  ): Promise<IssueRecord[]> {
    const actorIds = new Set<string>();
    for (const row of rows) {
      for (const id of [row.assignee_actor_id, row.assigned_by_actor_id, row.created_by_actor_id]) {
        if (id !== null) {
          actorIds.add(id);
        }
      }
    }
    const actors = new Map<string, ActorIndexEntry>();
    if (actorIds.size > 0) {
      for (const batch of chunkSqlValues([...actorIds])) {
        const actorRows = await executor
          .selectFrom('actors')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', 'in', batch)
          .execute();
        for (const actor of actorRows) {
          actors.set(actor.id, {
            ref: {
              id: actor.id,
              kind: actor.kind as ActorKind,
              displayName: actor.display_name,
              handle: actor.handle,
              avatar: actor.avatar,
              color: actor.color,
              status: actor.status as ActorStatus,
            },
            refId: actor.ref_id,
          });
        }
      }
    }
    return rows.map((row) => toIssue(row, actors));
  }
}

function now(): string {
  return new Date().toISOString();
}
