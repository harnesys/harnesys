import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import type { WorkflowDefinitionListFilter } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { readExecutorFor } from '../../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { versionViewFromRow, WorkflowActorRefCache } from './workflow-definition.sql.mapping.ts';
import {
  loadDefinitionRow,
  loadDefinitionView,
  loadDefinitionViews,
  loadVersions,
  matchesDefinitionFilter,
  type OrgExecutor,
} from './workflow-definition.sql.rows.ts';

export abstract class WorkflowDefinitionSqlReads extends WorkflowDefinitionRepositoryPort {
  protected constructor(
    protected readonly provider: PersistenceProvider,
    protected readonly actors: WorkflowActorRefPort,
  ) {
    super();
  }

  protected actorCache(orgId: string): WorkflowActorRefCache {
    return new WorkflowActorRefCache(this.actors, orgId);
  }

  protected async read<T>(orgId: string, work: (executor: OrgExecutor) => Promise<T>): Promise<T> {
    const session = await this.provider.openOrg(orgId);
    return await work(readExecutorFor(orgId, session));
  }

  override async listDefinitions(
    orgId: string,
    filter: WorkflowDefinitionListFilter,
  ): Promise<WorkflowDefinition[]> {
    return await this.read(orgId, async (executor) => {
      const rows = await executor
        .selectFrom('workflow_definitions')
        .selectAll()
        .where('org_id', '=', orgId)
        .orderBy('updated_at', 'desc')
        .orderBy('id', 'desc')
        .execute();
      const filtered = rows.filter((row) => matchesDefinitionFilter(row, filter));
      return await loadDefinitionViews(executor, orgId, filtered, this.actorCache(orgId));
    });
  }

  override async getDefinition(
    orgId: string,
    workflowId: string,
  ): Promise<WorkflowDefinition | null> {
    return await this.read(orgId, async (executor) => {
      const row = await loadDefinitionRow(executor, orgId, { id: workflowId });
      return row === undefined
        ? null
        : await loadDefinitionView(executor, orgId, row, this.actorCache(orgId));
    });
  }

  override async findDefinitionBySlug(
    orgId: string,
    slug: string,
  ): Promise<WorkflowDefinition | null> {
    return await this.read(orgId, async (executor) => {
      const row = await loadDefinitionRow(executor, orgId, { slug });
      return row === undefined
        ? null
        : await loadDefinitionView(executor, orgId, row, this.actorCache(orgId));
    });
  }

  override async listVersions(orgId: string, workflowId: string): Promise<WorkflowVersion[]> {
    return await this.read(orgId, async (executor) => {
      return await loadVersions(executor, orgId, workflowId, this.actorCache(orgId));
    });
  }

  override async getVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowVersion | null> {
    return await this.read(orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_versions')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('definition_id', '=', workflowId)
        .where('id', '=', versionId)
        .executeTakeFirst();
      return row === undefined ? null : await versionViewFromRow(row, this.actorCache(orgId));
    });
  }

  override async getVersionById(orgId: string, versionId: string): Promise<WorkflowVersion | null> {
    return await this.read(orgId, async (executor) => {
      const row = await executor
        .selectFrom('workflow_versions')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', versionId)
        .executeTakeFirst();
      return row === undefined ? null : await versionViewFromRow(row, this.actorCache(orgId));
    });
  }
}
