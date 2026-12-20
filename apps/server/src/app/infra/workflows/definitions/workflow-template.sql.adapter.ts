import { Injectable } from '@harnesys/brix';
import type { WorkflowTemplate } from '@harnesys/contracts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { CreateWorkflowTemplateRecord } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import { WorkflowTemplateRepositoryPort } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import { readExecutorFor, writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { isUniqueViolation } from '../../persistence/db-constraint.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import {
  templateFromRow,
  templateInsertValues,
  WorkflowActorRefCache,
} from './workflow-definition.sql.mapping.ts';
import type { OrgExecutor } from './workflow-definition.sql.rows.ts';

@Injectable()
export class WorkflowTemplateSqlAdapter extends WorkflowTemplateRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly actors: WorkflowActorRefPort,
  ) {
    super();
  }

  override async listTemplates(orgId: string): Promise<WorkflowTemplate[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = readExecutorFor(orgId, session);
    const rows = await executor
      .selectFrom('workflow_templates')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    const actors = new WorkflowActorRefCache(this.actors, orgId);
    return await Promise.all(
      rows.map(async (row) => templateFromRow(row, await actors.resolve(row.created_by))),
    );
  }

  override async getTemplate(orgId: string, templateId: string): Promise<WorkflowTemplate | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await readExecutorFor(orgId, session)
      .selectFrom('workflow_templates')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', templateId)
      .executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    const actors = new WorkflowActorRefCache(this.actors, orgId);
    return templateFromRow(row, await actors.resolve(row.created_by));
  }

  override async createTemplate(
    orgId: string,
    input: CreateWorkflowTemplateRecord,
  ): Promise<WorkflowTemplate> {
    try {
      return await this.transactions.runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const executor = writeExecutorFor(orgId);
          const row = await insertTemplate(executor, orgId, input);
          const actors = new WorkflowActorRefCache(this.actors, orgId);
          return templateFromRow(row, await actors.resolve(row.created_by));
        },
        'workflow template create',
      );
    } catch (error) {
      if (error instanceof WorkflowConflict) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new WorkflowConflict('template_id_conflict', { templateId: input.id });
      }
      throw error;
    }
  }
}

async function insertTemplate(
  executor: OrgExecutor,
  orgId: string,
  input: CreateWorkflowTemplateRecord,
) {
  return await executor
    .insertInto('workflow_templates')
    .values(templateInsertValues(orgId, input))
    .returningAll()
    .executeTakeFirstOrThrow();
}
