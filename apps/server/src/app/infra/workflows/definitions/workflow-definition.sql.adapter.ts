import { Injectable } from '@harnesys/brix';
import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type {
  CreateWorkflowDefinitionRecord,
  CreateWorkflowVersionRecord,
  ImportWorkflowDefinitionRecord,
  PublishWorkflowVersionRecord,
  UpdateDraftWorkflowVersionRecord,
  UpdateWorkflowDefinitionRecord,
} from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../../persistence/db-constraint.ts';
import { advisoryLock } from '../../persistence/org-sql.ts';
import type { OrgSession } from '../../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import {
  definitionInsertValues,
  versionInsertValues,
  versionViewFromRow,
} from './workflow-definition.sql.mapping.ts';
import { WorkflowDefinitionSqlReads } from './workflow-definition.sql.reads.ts';
import type { OrgExecutor } from './workflow-definition.sql.rows.ts';
import {
  assertSlugAvailable,
  lockDefinitionRow,
  lockVersionRow,
  requireDefinitionView,
  writeImportedDefinition,
} from './workflow-definition.sql.write-helpers.ts';

@Injectable()
export class WorkflowDefinitionSqlAdapter extends WorkflowDefinitionSqlReads {
  constructor(
    provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    actors: WorkflowActorRefPort,
  ) {
    super(provider, actors);
  }

  private async write<T>(
    orgId: string,
    label: string,
    work: (executor: OrgExecutor, session: OrgSession) => Promise<T>,
  ): Promise<T> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        return await work(writeExecutorFor(orgId), session);
      },
      label,
    );
  }

  override async createDefinition(
    orgId: string,
    input: CreateWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition> {
    try {
      return await this.write(orgId, 'workflow definition create', async (executor, session) => {
        await advisoryLock(executor, session, 'workflow_definition_create', orgId);
        await assertSlugAvailable(executor, orgId, input.slug);
        const existingId = await executor
          .selectFrom('workflow_definitions')
          .select('id')
          .where('id', '=', input.id)
          .executeTakeFirst();
        if (existingId !== undefined) {
          throw new WorkflowConflict('workflow_id_conflict', { workflowId: input.id });
        }
        await executor
          .insertInto('workflow_definitions')
          .values(definitionInsertValues(orgId, input))
          .execute();
        await executor
          .insertInto('workflow_versions')
          .values(versionInsertValues(orgId, input.id, input.version))
          .execute();
        return await requireDefinitionView(executor, orgId, input.id, this.actorCache(orgId));
      });
    } catch (error) {
      if (error instanceof WorkflowConflict) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new WorkflowConflict('slug_conflict', { slug: input.slug });
      }
      throw error;
    }
  }

  override async updateDefinition(
    orgId: string,
    workflowId: string,
    input: UpdateWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition> {
    return await this.write(orgId, 'workflow definition update', async (executor, session) => {
      const row = await lockDefinitionRow(executor, session, orgId, workflowId);
      if (row === undefined) {
        throw new WorkflowConflict('workflow_not_found', { workflowId });
      }
      await executor
        .updateTable('workflow_definitions')
        .set({
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.tags === undefined ? {} : { tags_json: JSON.stringify(input.tags) }),
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.archivedAt === undefined ? {} : { archived_at: input.archivedAt }),
          updated_at: input.updatedAt,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', workflowId)
        .execute();
      return await requireDefinitionView(executor, orgId, workflowId, this.actorCache(orgId));
    });
  }

  override async createVersion(
    orgId: string,
    workflowId: string,
    input: CreateWorkflowVersionRecord,
  ): Promise<WorkflowVersion> {
    try {
      return await this.write(orgId, 'workflow version create', async (executor, session) => {
        await advisoryLock(executor, session, 'workflow_version_create', `${orgId}:${workflowId}`);
        const definition = await executor
          .selectFrom('workflow_definitions')
          .select('id')
          .where('org_id', '=', orgId)
          .where('id', '=', workflowId)
          .executeTakeFirst();
        if (definition === undefined) {
          throw new WorkflowConflict('workflow_not_found', { workflowId });
        }
        const duplicate = await executor
          .selectFrom('workflow_versions')
          .select('id')
          .where('org_id', '=', orgId)
          .where('definition_id', '=', workflowId)
          .where('version_number', '=', input.versionNumber)
          .executeTakeFirst();
        if (duplicate !== undefined) {
          throw new WorkflowConflict('version_conflict', {
            workflowId,
            versionNumber: input.versionNumber,
          });
        }
        const row = await executor
          .insertInto('workflow_versions')
          .values(versionInsertValues(orgId, workflowId, input))
          .returningAll()
          .executeTakeFirstOrThrow();
        await executor
          .updateTable('workflow_definitions')
          .set({ updated_at: input.createdAt })
          .where('org_id', '=', orgId)
          .where('id', '=', workflowId)
          .execute();
        return await versionViewFromRow(row, this.actorCache(orgId));
      });
    } catch (error) {
      if (error instanceof WorkflowConflict) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new WorkflowConflict('version_conflict', {
          workflowId,
          versionNumber: input.versionNumber,
        });
      }
      throw error;
    }
  }

  override async updateDraftVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
    input: UpdateDraftWorkflowVersionRecord,
  ): Promise<WorkflowVersion> {
    return await this.write(orgId, 'workflow draft version update', async (executor, session) => {
      const row = await lockVersionRow(executor, session, orgId, workflowId, versionId);
      if (row.status !== 'draft') {
        throw new WorkflowConflict('published_version_immutable', { workflowId, versionId });
      }
      const updated = await executor
        .updateTable('workflow_versions')
        .set({
          spec_json: JSON.stringify(input.spec),
          input_schema_json: JSON.stringify(input.inputSchema),
          output_schema_json: JSON.stringify(input.outputSchema),
          capabilities_json: JSON.stringify(input.capabilities),
          content_hash: input.contentHash,
          ...(input.changeNote === undefined ? {} : { change_note: input.changeNote }),
        })
        .where('org_id', '=', orgId)
        .where('definition_id', '=', workflowId)
        .where('id', '=', versionId)
        .returningAll()
        .executeTakeFirstOrThrow();
      await executor
        .updateTable('workflow_definitions')
        .set({ updated_at: input.updatedAt })
        .where('org_id', '=', orgId)
        .where('id', '=', workflowId)
        .execute();
      return await versionViewFromRow(updated, this.actorCache(orgId));
    });
  }

  override async publishVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
    input: PublishWorkflowVersionRecord,
  ): Promise<{ definition: WorkflowDefinition; version: WorkflowVersion }> {
    return await this.write(orgId, 'workflow version publish', async (executor, session) => {
      const definition = await lockDefinitionRow(executor, session, orgId, workflowId);
      if (definition === undefined) {
        throw new WorkflowConflict('workflow_not_found', { workflowId });
      }
      const row = await lockVersionRow(executor, session, orgId, workflowId, versionId);
      if (row.status === 'published') {
        throw new WorkflowConflict('version_already_published', { workflowId, versionId });
      }
      const published = await executor
        .updateTable('workflow_versions')
        .set({
          status: 'published',
          published_at: input.publishedAt,
          published_by: input.publishedBy?.id ?? null,
        })
        .where('org_id', '=', orgId)
        .where('definition_id', '=', workflowId)
        .where('id', '=', versionId)
        .returningAll()
        .executeTakeFirstOrThrow();
      await executor
        .updateTable('workflow_definitions')
        .set({
          ...(input.name === undefined ? {} : { name: input.name }),
          active_version_id: versionId,
          status: 'active',
          updated_at: input.updatedAt,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', workflowId)
        .execute();
      const actors = this.actorCache(orgId);
      return {
        definition: await requireDefinitionView(executor, orgId, workflowId, actors),
        version: await versionViewFromRow(published, actors),
      };
    });
  }

  override async importDefinition(
    orgId: string,
    input: ImportWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition> {
    try {
      return await this.write(orgId, 'workflow definition import', async (executor, session) => {
        await advisoryLock(executor, session, 'workflow_definition_import', orgId);
        const overwriteId = input.overwriteDefinitionId;
        if (overwriteId !== undefined) {
          const existing = await lockDefinitionRow(executor, session, orgId, overwriteId);
          if (existing === undefined) {
            throw new WorkflowConflict('workflow_not_found', { workflowId: overwriteId });
          }
        }
        await assertSlugAvailable(executor, orgId, input.definition.slug, overwriteId);
        const idConflict = await executor
          .selectFrom('workflow_definitions')
          .select('id')
          .where('id', '=', input.definition.id)
          .executeTakeFirst();
        if (idConflict !== undefined && input.definition.id !== overwriteId) {
          throw new WorkflowConflict('workflow_id_conflict', {
            workflowId: input.definition.id,
          });
        }
        await writeImportedDefinition(executor, orgId, input, overwriteId);
        if (input.versions.length > 0) {
          await executor
            .insertInto('workflow_versions')
            .values(
              input.versions.map((version) =>
                versionInsertValues(orgId, input.definition.id, version),
              ),
            )
            .execute();
        }
        return await requireDefinitionView(
          executor,
          orgId,
          input.definition.id,
          this.actorCache(orgId),
        );
      });
    } catch (error) {
      if (error instanceof WorkflowConflict) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new WorkflowConflict('import_conflict', { slug: input.definition.slug });
      }
      throw error;
    }
  }
}
