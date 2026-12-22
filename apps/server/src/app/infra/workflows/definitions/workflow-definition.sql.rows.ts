import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { WorkflowDefinitionListFilter } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import type { OrgDB } from '../../persistence/schema/org-db.ts';
import {
  type DefinitionRow,
  definitionFromRow,
  parseTagsJson,
  type VersionRow,
  versionViewFromRow,
  type WorkflowActorRefCache,
} from './workflow-definition.sql.mapping.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export function matchesDefinitionFilter(
  row: DefinitionRow,
  filter: WorkflowDefinitionListFilter,
): boolean {
  const archived = row.status === 'archived' || row.archived_at !== null;
  if (!filter.includeArchived && filter.status !== 'archived' && archived) {
    return false;
  }
  if (filter.status !== undefined && row.status !== filter.status) {
    return false;
  }
  const tags = parseTagsJson(row.tags_json);
  if (filter.tag !== undefined && !tags.includes(filter.tag)) {
    return false;
  }
  if (filter.query !== undefined && filter.query.trim().length > 0) {
    const needle = filter.query.trim().toLowerCase();
    const haystack = [row.name, row.description, row.slug, ...tags].join(' ').toLowerCase();
    if (!haystack.includes(needle)) {
      return false;
    }
  }
  return true;
}

export async function loadDefinitionViews(
  executor: OrgExecutor,
  orgId: string,
  rows: readonly DefinitionRow[],
  actors: WorkflowActorRefCache,
): Promise<WorkflowDefinition[]> {
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map((row) => row.id);
  const versionRows = await executor
    .selectFrom('workflow_versions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('definition_id', 'in', ids)
    .orderBy('version_number', 'desc')
    .execute();
  const versions = await Promise.all(
    versionRows.map(async (row) => ({
      definitionId: row.definition_id,
      version: await versionViewFromRow(row, actors),
    })),
  );
  const byDefinition = new Map<string, WorkflowVersion[]>();
  for (const entry of versions) {
    const bucket = byDefinition.get(entry.definitionId) ?? [];
    bucket.push(entry.version);
    byDefinition.set(entry.definitionId, bucket);
  }
  const definitions: WorkflowDefinition[] = [];
  for (const row of rows) {
    definitions.push(await buildDefinitionView(row, byDefinition.get(row.id) ?? [], actors));
  }
  return definitions;
}

export async function loadDefinitionView(
  executor: OrgExecutor,
  orgId: string,
  row: DefinitionRow,
  actors: WorkflowActorRefCache,
): Promise<WorkflowDefinition> {
  const versionRows = await loadVersionRows(executor, orgId, row.id);
  const versions = await Promise.all(
    versionRows.map((versionRow) => versionViewFromRow(versionRow, actors)),
  );
  return await buildDefinitionView(row, versions, actors);
}

export async function loadDefinitionRow(
  executor: OrgExecutor,
  orgId: string,
  where: { id?: string; slug?: string },
): Promise<DefinitionRow | undefined> {
  let query = executor.selectFrom('workflow_definitions').selectAll().where('org_id', '=', orgId);
  if (where.id !== undefined) {
    query = query.where('id', '=', where.id);
  }
  if (where.slug !== undefined) {
    query = query.where('slug', '=', where.slug);
  }
  return await query.executeTakeFirst();
}

export async function loadVersionRows(
  executor: OrgExecutor,
  orgId: string,
  definitionId: string,
): Promise<VersionRow[]> {
  return await executor
    .selectFrom('workflow_versions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('definition_id', '=', definitionId)
    .orderBy('version_number', 'desc')
    .execute();
}

export async function loadVersions(
  executor: OrgExecutor,
  orgId: string,
  definitionId: string,
  actors: WorkflowActorRefCache,
): Promise<WorkflowVersion[]> {
  const rows = await loadVersionRows(executor, orgId, definitionId);
  return await Promise.all(rows.map((row) => versionViewFromRow(row, actors)));
}

async function buildDefinitionView(
  row: DefinitionRow,
  versions: readonly WorkflowVersion[],
  actors: WorkflowActorRefCache,
): Promise<WorkflowDefinition> {
  const sorted = [...versions].sort((left, right) => right.versionNumber - left.versionNumber);
  const latest = sorted[0] ?? null;
  const draft = sorted.find((version) => version.status === 'draft') ?? null;
  const active =
    row.active_version_id === null
      ? null
      : (sorted.find(
          (version) => version.id === row.active_version_id && version.status === 'published',
        ) ?? null);
  const createdBy = await actors.resolve(row.created_by);
  return definitionFromRow(row, createdBy, {
    draftVersionId: draft?.id ?? null,
    latestVersionNumber: latest?.versionNumber ?? null,
    versionCount: sorted.length,
    activeVersion: active,
    draft,
  });
}
