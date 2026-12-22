import type { Kysely, Transaction } from 'kysely';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { findApprovalRow, rowToRecord } from './approval-row.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function setApprovalArchived(
  executor: OrgExecutor,
  orgId: string,
  approvalId: string,
  archived: boolean,
): Promise<ApprovalRecord | null> {
  const row = await findApprovalRow(executor, orgId, approvalId);
  if (row === null) {
    return null;
  }
  const archivedAt = archived ? (row.archived_at ?? new Date().toISOString()) : null;
  if (archivedAt === row.archived_at) {
    return rowToRecord(row);
  }
  const updated = await executor
    .updateTable('approvals')
    .set({ archived_at: archivedAt })
    .where('org_id', '=', orgId)
    .where('id', '=', approvalId)
    .returningAll()
    .executeTakeFirst();
  return updated === undefined ? null : rowToRecord(updated);
}
