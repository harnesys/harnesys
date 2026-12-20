import type { WorkflowDefinition } from '@harnesys/contracts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { ImportWorkflowDefinitionRecord } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { lockRow } from '../../persistence/org-sql.ts';
import type { OrgSession } from '../../persistence/persistence-provider.ts';
import {
  type DefinitionRow,
  definitionMetadataValues,
  importDefinitionInsertValues,
  type VersionRow,
  type WorkflowActorRefCache,
} from './workflow-definition.sql.mapping.ts';
import {
  loadDefinitionRow,
  loadDefinitionView,
  type OrgExecutor,
} from './workflow-definition.sql.rows.ts';

export async function assertSlugAvailable(
  executor: OrgExecutor,
  orgId: string,
  slug: string,
  excludeWorkflowId?: string,
): Promise<void> {
  const rows = await executor
    .selectFrom('workflow_definitions')
    .select(['id', 'slug'])
    .where('org_id', '=', orgId)
    .where('slug', '=', slug)
    .execute();
  const conflict = rows.find((row) => row.id !== excludeWorkflowId);
  if (conflict !== undefined) {
    throw new WorkflowConflict('slug_conflict', {
      slug,
      workflowId: conflict.id,
    });
  }
}

export async function lockDefinitionRow(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  workflowId: string,
): Promise<DefinitionRow | undefined> {
  return await lockRow(
    executor
      .selectFrom('workflow_definitions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', workflowId),
    session,
  ).executeTakeFirst();
}

export async function lockVersionRow(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  workflowId: string,
  versionId: string,
): Promise<VersionRow> {
  const row = await lockRow(
    executor
      .selectFrom('workflow_versions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('definition_id', '=', workflowId)
      .where('id', '=', versionId),
    session,
  ).executeTakeFirst();
  if (row === undefined) {
    throw new WorkflowConflict('version_not_found', { workflowId, versionId });
  }
  return row;
}

export async function requireDefinitionView(
  executor: OrgExecutor,
  orgId: string,
  workflowId: string,
  actors: WorkflowActorRefCache,
): Promise<WorkflowDefinition> {
  const row = await loadDefinitionRow(executor, orgId, { id: workflowId });
  if (row === undefined) {
    throw new WorkflowConflict('workflow_not_found', { workflowId });
  }
  return await loadDefinitionView(executor, orgId, row, actors);
}

export async function writeImportedDefinition(
  executor: OrgExecutor,
  orgId: string,
  input: ImportWorkflowDefinitionRecord,
  overwriteId: string | undefined,
): Promise<void> {
  if (overwriteId === undefined) {
    await executor
      .insertInto('workflow_definitions')
      .values(importDefinitionInsertValues(orgId, input.definition))
      .execute();
    return;
  }
  await executor
    .deleteFrom('workflow_versions')
    .where('org_id', '=', orgId)
    .where('definition_id', '=', overwriteId)
    .execute();
  if (input.definition.id === overwriteId) {
    await executor
      .updateTable('workflow_definitions')
      .set(definitionMetadataValues(input.definition))
      .where('org_id', '=', orgId)
      .where('id', '=', overwriteId)
      .execute();
    return;
  }
  await executor
    .deleteFrom('workflow_definitions')
    .where('org_id', '=', orgId)
    .where('id', '=', overwriteId)
    .execute();
  await executor
    .insertInto('workflow_definitions')
    .values(importDefinitionInsertValues(orgId, input.definition))
    .execute();
}
