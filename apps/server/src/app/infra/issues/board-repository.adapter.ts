import { Injectable } from '@harnesys/brix';
import type { BoardStatus, BoardStatusInput } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import {
  BoardValidationException,
  RuleValidationException,
  StatusNotEmptyException,
} from '../../domain/issue/board.error.ts';
import type {
  BoardRuleWrite,
  IssueBoardInsert,
  IssueBoardPatch,
  IssueBoardRecord,
  SavedBoardRule,
} from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { validateStatuses } from '../../domain/issue/board-validation.ts';
import { IssueBoardNotFoundException } from '../../domain/issue/issue.error.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { lockRow } from '../persistence/org-sql.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { assertExactOrder } from './board-order.ts';
import {
  hydrateBoard,
  hydrateBoardRows,
  loadStatuses,
  persistEntrySwaps,
  toBoardRow,
} from './board-repository.rows.ts';
import { assertRuleStatusRefs } from './board-rule-mapper.ts';
import { boardPatchUpdates, insertRule, updateRule } from './board-rule-write.ts';
import {
  applyEntryExclusive,
  assertImmutableKey,
  buildStatus,
  entryKeyOf,
  mergeStatus,
  requireStatus,
  toStatusPatch,
  toStatusRow,
} from './board-status-mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class IssueBoardRepositoryAdapter extends IssueBoardRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async listByOrg(orgId: string): Promise<IssueBoardRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const rows = await executor
      .selectFrom('issue_boards')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('created_at', 'asc')
      .execute();
    return hydrateBoardRows(executor, orgId, rows);
  }

  async findById(orgId: string, id: string): Promise<IssueBoardRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const row = await executor
      .selectFrom('issue_boards')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    return hydrateBoard(executor, orgId, row);
  }

  async insert(rec: IssueBoardInsert): Promise<IssueBoardRecord> {
    return this.transactions.runInTransaction(rec.orgId, async () => {
      await this.provider.openOrg(rec.orgId);
      const executor = this.transactionExecutor(rec.orgId);
      const row = await executor
        .insertInto('issue_boards')
        .values(toBoardRow(rec))
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new BoardValidationException([{ field: 'statuses', code: 'too-few' }]);
      }
      for (const status of rec.statuses) {
        await executor
          .insertInto('board_statuses')
          .values(toStatusRow(rec.orgId, rec.id, status))
          .execute();
      }
      return hydrateBoard(executor, rec.orgId, row);
    });
  }

  async update(orgId: string, id: string, patch: IssueBoardPatch): Promise<IssueBoardRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = this.transactionExecutor(orgId);
        const row = await executor
          .updateTable('issue_boards')
          .set(boardPatchUpdates(patch))
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new BoardValidationException([{ field: 'statuses', code: 'too-few' }]);
        }
        return hydrateBoard(executor, orgId, row);
      },
      'board update',
    );
  }

  async delete(orgId: string, id: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await this.transactionExecutor(orgId)
          .deleteFrom('issue_boards')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'board delete',
    );
  }

  async addStatus(orgId: string, boardId: string, input: BoardStatusInput): Promise<BoardStatus> {
    return this.mutateBoard(orgId, boardId, async (executor) => {
      const current = await loadStatuses(executor, orgId, boardId);
      const status = buildStatus(current, input);
      const next = applyEntryExclusive([...current, status], entryKeyOf(status));
      assertValid(next);
      await executor
        .insertInto('board_statuses')
        .values(toStatusRow(orgId, boardId, status))
        .execute();
      await persistEntrySwaps(executor, orgId, boardId, next);
      return status;
    });
  }

  async updateStatus(
    orgId: string,
    boardId: string,
    key: string,
    input: BoardStatusInput,
  ): Promise<BoardStatus> {
    return this.mutateBoard(orgId, boardId, async (executor) => {
      const current = await loadStatuses(executor, orgId, boardId);
      const existing = requireStatus(current, key);
      assertImmutableKey(input, key);
      const merged = mergeStatus(existing, input);
      const next = applyEntryExclusive(
        current.map((status) => (status.key === key ? merged : status)),
        entryKeyOf(merged),
      );
      assertValid(next);
      await executor
        .updateTable('board_statuses')
        .set(toStatusPatch(merged))
        .where('org_id', '=', orgId)
        .where('board_id', '=', boardId)
        .where('key', '=', key)
        .execute();
      await persistEntrySwaps(executor, orgId, boardId, next);
      return merged;
    });
  }

  async removeStatus(orgId: string, boardId: string, key: string): Promise<void> {
    await this.mutateBoard(orgId, boardId, async (executor) => {
      const current = await loadStatuses(executor, orgId, boardId);
      requireStatus(current, key);
      const remaining = current.filter((status) => status.key !== key);
      const counted = await executor
        .selectFrom('issues')
        .select(sql<number | string>`count(*)`.as('count'))
        .where('org_id', '=', orgId)
        .where('board_id', '=', boardId)
        .where('status_key', '=', key)
        .executeTakeFirst();
      const issueCount = Number(counted?.count ?? 0);
      if (issueCount > 0) {
        throw new StatusNotEmptyException(key, issueCount);
      }
      assertValid(remaining);
      await executor
        .deleteFrom('board_statuses')
        .where('org_id', '=', orgId)
        .where('board_id', '=', boardId)
        .where('key', '=', key)
        .execute();
    });
  }

  async reorderStatuses(orgId: string, boardId: string, order: string[]): Promise<void> {
    await this.mutateBoard(orgId, boardId, async (executor) => {
      const current = (await loadStatuses(executor, orgId, boardId)).map((status) => status.key);
      assertExactOrder(current, order, 'statuses');
      for (const [index, key] of order.entries()) {
        await executor
          .updateTable('board_statuses')
          .set({ order: index })
          .where('org_id', '=', orgId)
          .where('board_id', '=', boardId)
          .where('key', '=', key)
          .execute();
      }
    });
  }

  async saveRule(orgId: string, boardId: string, input: BoardRuleWrite): Promise<SavedBoardRule> {
    return this.mutateBoard(orgId, boardId, async (executor) => {
      const statuses = await loadStatuses(executor, orgId, boardId);
      assertRuleStatusRefs(statuses, input);
      const rule =
        input.id === undefined
          ? await insertRule(executor, orgId, boardId, input)
          : await updateRule(executor, orgId, boardId, input);
      return { rule, board: await readBoard(executor, orgId, boardId) };
    });
  }

  async removeRule(orgId: string, boardId: string, ruleId: string): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = this.transactionExecutor(orgId);
        const existing = await executor
          .selectFrom('board_rules')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', ruleId)
          .executeTakeFirst();
        if (existing === undefined || existing.board_id !== boardId) {
          throw new RuleValidationException(`unknown rule: ${ruleId}`);
        }
        await executor
          .deleteFrom('board_rules')
          .where('org_id', '=', orgId)
          .where('id', '=', ruleId)
          .execute();
      },
      'board rule remove',
    );
  }

  async reorderRules(orgId: string, boardId: string, order: string[]): Promise<void> {
    await this.mutateBoard(orgId, boardId, async (executor) => {
      const rows = await executor
        .selectFrom('board_rules')
        .select('id')
        .where('org_id', '=', orgId)
        .where('board_id', '=', boardId)
        .execute();
      assertExactOrder(
        rows.map((row) => row.id),
        order,
        'rules',
      );
      for (const [index, id] of order.entries()) {
        await executor
          .updateTable('board_rules')
          .set({ position: index })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      }
    });
  }

  private async mutateBoard<T>(
    orgId: string,
    boardId: string,
    work: (executor: OrgExecutor) => Promise<T>,
  ): Promise<T> {
    return this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      const executor = this.transactionExecutor(orgId);
      await lockBoard(session, executor, orgId, boardId);
      return work(executor);
    });
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private transactionExecutor(orgId: string): OrgExecutor {
    return writeExecutorFor(orgId);
  }
}

async function lockBoard(
  session: OrgSession,
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
): Promise<void> {
  await lockRow(
    executor
      .selectFrom('issue_boards')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', boardId),
    session,
  ).executeTakeFirst();
}

async function readBoard(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
): Promise<IssueBoardRecord> {
  const row = await executor
    .selectFrom('issue_boards')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', boardId)
    .executeTakeFirst();
  if (row === undefined) {
    throw new IssueBoardNotFoundException(boardId);
  }
  return hydrateBoard(executor, orgId, row);
}

function assertValid(statuses: BoardStatus[]): void {
  const issues = validateStatuses(statuses);
  if (issues.length > 0) {
    throw new BoardValidationException(issues);
  }
}
