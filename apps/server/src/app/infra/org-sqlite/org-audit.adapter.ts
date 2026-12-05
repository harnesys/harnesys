import { Injectable } from '@harnesys/brix';
import { type Expression, type SqlBool, sql } from 'kysely';
import {
  OrgAudit,
  type OrgAuditListQuery,
  type OrgAuditPage,
  type OrgAuditRow,
} from '../../domain/fleet/org-audit.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function auditFilters(query: OrgAuditListQuery): Expression<SqlBool>[] {
  const conditions: Expression<SqlBool>[] = [];
  if (query.from !== undefined) {
    conditions.push(sql<SqlBool>`at >= ${query.from}`);
  }
  if (query.to !== undefined) {
    conditions.push(sql<SqlBool>`at <= ${query.to}`);
  }
  if (query.action !== undefined) {
    conditions.push(sql<SqlBool>`action like ${`${escapeLike(query.action)}%`} escape '\\'`);
  }
  if (query.actorKind !== undefined) {
    conditions.push(sql<SqlBool>`actor_kind = ${query.actorKind}`);
  }
  if (query.result !== undefined) {
    conditions.push(sql<SqlBool>`result = ${query.result}`);
  }
  if (query.actorId !== undefined) {
    conditions.push(sql<SqlBool>`actor_id = ${query.actorId}`);
  }
  if (query.q !== undefined) {
    const pattern = `%${escapeLike(query.q.toLowerCase())}%`;
    conditions.push(sql<SqlBool>`(
      lower(resource) like ${pattern} escape '\\'
      or lower(actor_id) like ${pattern} escape '\\'
    )`);
  }
  return conditions;
}

@Injectable()
export class OrgAuditAdapter extends OrgAudit {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async append(orgId: string, row: OrgAuditRow): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('org_audit')
          .values({
            org_id: orgId,
            id: row.id,
            at: row.at,
            actor_kind: row.actorKind,
            actor_id: row.actorId,
            via_node_id: row.viaNodeId,
            action: row.action,
            resource: row.resource,
            result: row.result,
          })
          .execute();
      },
      'audit append',
    );
  }

  async list(orgId: string, query: OrgAuditListQuery): Promise<OrgAuditPage> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const filters = auditFilters(query);
    let rowsQuery = executor
      .selectFrom('org_audit')
      .select(['id', 'at', 'actor_kind', 'actor_id', 'via_node_id', 'action', 'resource', 'result'])
      .where('org_id', '=', orgId);
    let countQuery = executor
      .selectFrom('org_audit')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('org_id', '=', orgId);
    for (const filter of filters) {
      rowsQuery = rowsQuery.where(filter);
      countQuery = countQuery.where(filter);
    }
    const rows = await rowsQuery
      .orderBy('at', 'desc')
      .orderBy('id', 'desc')
      .limit(query.limit)
      .offset(query.offset)
      .execute();
    const count = await countQuery.executeTakeFirst();
    return {
      items: rows.map((row) => ({
        id: row.id,
        at: row.at,
        actorKind: row.actor_kind,
        actorId: row.actor_id,
        viaNodeId: row.via_node_id,
        action: row.action,
        resource: row.resource,
        result: row.result,
      })),
      total: Number(count?.count ?? 0),
    };
  }
}
