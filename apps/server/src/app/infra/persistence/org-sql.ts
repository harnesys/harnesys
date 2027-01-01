import { type Kysely, type RawBuilder, sql, type Transaction } from 'kysely';
import type { OrgSession } from './persistence-provider.ts';
import type { OrgDB } from './schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface OrgScopeable<Q> {
  where(column: 'org_id', op: '=', value: string): Q;
}

interface RowLockable<Q> {
  forUpdate(): Q;
}

export function orgSessionDialect(session: OrgSession): 'sqlite' | 'postgres' {
  return session.dialect;
}

export function scopeByOrg<Q>(query: Q, session: OrgSession, orgId: string): Q {
  if (session.dialect !== 'postgres') {
    return query;
  }
  return (query as Q & OrgScopeable<Q>).where('org_id', '=', orgId);
}

export function conflictColumns<T extends string>(
  session: OrgSession,
  columns: readonly T[],
): readonly (T | 'org_id')[] {
  return session.dialect === 'postgres' ? ['org_id', ...columns] : columns;
}

export function conflictTargetSql(
  session: OrgSession,
  columns: readonly string[],
): RawBuilder<unknown> {
  const target = columns.join(', ');
  return sql.raw(session.dialect === 'postgres' ? `org_id, ${target}` : target);
}

export function canLockRows(session: OrgSession): boolean {
  return session.dialect === 'postgres';
}

export function lockRow<Q>(query: Q, session: OrgSession): Q {
  if (session.dialect !== 'postgres') {
    return query;
  }
  return (query as Q & RowLockable<Q>).forUpdate();
}

export function lockRowSkipLocked<Q extends { forUpdate(): Q; skipLocked(): Q }>(
  query: Q,
  session: OrgSession,
): Q {
  if (!canLockRows(session)) {
    return query;
  }
  return query.forUpdate().skipLocked();
}

export async function advisoryLock(
  executor: OrgExecutor,
  session: OrgSession,
  namespace: string,
  key: string,
): Promise<void> {
  if (session.dialect !== 'postgres') {
    return;
  }
  await sql`SELECT pg_advisory_xact_lock(hashtext(${namespace}), hashtext(${key}))`.execute(
    executor,
  );
}
