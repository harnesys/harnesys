import type { WorkflowRunRecord } from '../../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowSqlExecutor } from './workflow-sql.access.ts';
import type { WorkflowRunRow } from './workflow-sql.mapping.ts';

const CURSOR_SEPARATOR = '\u0000';

export function decodeRunCursor(cursor: string): { createdAt: string; id: string } | null {
  const parts = cursor.split(CURSOR_SEPARATOR);
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  return { createdAt: parts[0], id: parts[1] };
}

export function encodeRunCursor(row: WorkflowRunRow): string {
  return `${row.created_at}${CURSOR_SEPARATOR}${row.id}`;
}

export async function withRunNamesMany(
  executor: WorkflowSqlExecutor,
  orgId: string,
  records: WorkflowRunRecord[],
): Promise<WorkflowRunRecord[]> {
  if (records.length === 0) {
    return records;
  }
  const definitionIds = [...new Set(records.map((record) => record.definitionId))];
  const versionIds = [...new Set(records.map((record) => record.versionId))];
  const [definitions, versions] = await Promise.all([
    executor
      .selectFrom('workflow_definitions')
      .select(['id', 'name'])
      .where('org_id', '=', orgId)
      .where('id', 'in', definitionIds)
      .execute(),
    executor
      .selectFrom('workflow_versions')
      .select(['id', 'version_number'])
      .where('org_id', '=', orgId)
      .where('id', 'in', versionIds)
      .execute(),
  ]);
  const nameById = new Map(definitions.map((row) => [row.id, row.name]));
  const versionById = new Map(versions.map((row) => [row.id, row.version_number]));
  return records.map((record) => ({
    ...record,
    ...(nameById.has(record.definitionId) && record.definitionName === undefined
      ? { definitionName: nameById.get(record.definitionId) }
      : {}),
    ...(versionById.has(record.versionId) && record.versionNumber === undefined
      ? { versionNumber: versionById.get(record.versionId) }
      : {}),
  }));
}
