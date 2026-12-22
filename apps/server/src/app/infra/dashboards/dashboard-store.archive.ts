import type { Kysely, Transaction } from 'kysely';
import type { DashboardRecord } from '../../domain/dashboards/dashboard.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { toDashboardRecord } from './dashboard-store.mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function setDashboardArchived(
  executor: OrgExecutor,
  orgId: string,
  dashboardId: string,
  archived: boolean,
): Promise<DashboardRecord | undefined> {
  const existing = await executor
    .selectFrom('dashboards')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', dashboardId)
    .executeTakeFirst();
  if (!existing) {
    return undefined;
  }
  const now = new Date().toISOString();
  const row = await executor
    .updateTable('dashboards')
    .set({
      archived_at: archived ? (existing.archived_at ?? now) : null,
      updated_at: now,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', dashboardId)
    .returningAll()
    .executeTakeFirst();
  return row === undefined ? undefined : toDashboardRecord(row);
}
