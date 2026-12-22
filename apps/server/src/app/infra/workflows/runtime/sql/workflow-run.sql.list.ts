import type { SelectQueryBuilder } from 'kysely';
import type { WorkflowRunListFilter } from '../../../../domain/workflow/run/workflow-run.ts';
import type { OrgDB } from '../../../persistence/schema/org-db.ts';
import { decodeRunCursor } from './workflow-run.sql.enrichment.ts';
import type { WorkflowRunRow } from './workflow-sql.mapping.ts';

export type WorkflowRunListQuery = SelectQueryBuilder<OrgDB, 'workflow_runs', WorkflowRunRow>;

export function applyRunListFilters(
  query: WorkflowRunListQuery,
  filter: WorkflowRunListFilter,
): WorkflowRunListQuery | null {
  let next = query;
  if (filter.workflowId !== undefined) {
    next = next.where('definition_id', '=', filter.workflowId);
  }
  if (filter.status !== undefined) {
    next = next.where('status', '=', filter.status);
  }
  if (filter.origin !== undefined) {
    next = next.where('origin', '=', filter.origin);
  }
  if (filter.rootOnly === true) {
    next = next.where('parent_run_id', 'is', null);
  }
  if (filter.includeArchived !== true) {
    next = next.where('archived_at', 'is', null);
  }
  if (filter.cursor === undefined) {
    return next;
  }
  const cursor = decodeRunCursor(filter.cursor);
  if (cursor === null) {
    return null;
  }
  return next.where((eb) =>
    eb.or([
      eb('created_at', '<', cursor.createdAt),
      eb.and([eb('created_at', '=', cursor.createdAt), eb('id', '<', cursor.id)]),
    ]),
  );
}
