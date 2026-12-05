import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction, UpdateObject } from 'kysely';
import type {
  IssueLabelInsert,
  IssueLabelPatch,
  IssueLabelRecord,
} from '../../domain/issue/label.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueLabelsTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type LabelRow = IssueLabelsTable;
type LabelUpdate = UpdateObject<OrgDB, 'issue_labels'>;

@Injectable()
export class IssueLabelRepositoryAdapter extends IssueLabelRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByOrg(orgId: string): Promise<IssueLabelRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_labels')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toLabel);
  }

  async findById(orgId: string, id: string): Promise<IssueLabelRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_labels')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toLabel(row);
  }

  async insert(rec: IssueLabelInsert): Promise<IssueLabelRecord> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const row = await writeExecutorFor(rec.orgId)
          .insertInto('issue_labels')
          .values(toLabelRow(rec))
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`issue label ${rec.id} was not stored`);
        }
        return toLabel(row);
      },
      'issue label insert',
    );
  }

  async update(orgId: string, id: string, patch: IssueLabelPatch): Promise<IssueLabelRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const updates: LabelUpdate = {};
        if (patch.title !== undefined) {
          updates.title = patch.title;
        }
        if (patch.color !== undefined) {
          updates.color = patch.color;
        }
        if (patch.updatedAt !== undefined) {
          updates.updated_at = patch.updatedAt;
        }
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_labels')
          .set(updates)
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`issue label ${id} was not found`);
        }
        return toLabel(row);
      },
      'issue label update',
    );
  }

  async delete(orgId: string, id: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('issue_labels')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'issue label delete',
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toLabel(row: LabelRow): IssueLabelRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    title: row.title,
    color: row.color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toLabelRow(rec: IssueLabelInsert): LabelRow {
  return {
    id: rec.id,
    org_id: rec.orgId,
    title: rec.title,
    color: rec.color,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}
