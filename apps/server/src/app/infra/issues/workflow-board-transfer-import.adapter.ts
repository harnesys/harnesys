import { Inject, Injectable } from '@harnesys/brix';
import type { BoardTransferWorkflowSnapshot } from '@harnesys/contracts';
import { WorkflowBoardTransferImportPort } from '../../domain/issue/workflow-board.port.ts';
import { WorkflowActorRefPort } from '../../domain/workflow/definition/workflow-actor.port.ts';
import {
  WorkflowConflict,
  WorkflowValidation,
} from '../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../domain/workflow/definition/workflow-definition.repository.port.ts';
import {
  assertValidWorkflowSlug,
  buildWorkflowVersionContent,
  resolveUniqueWorkflowSlug,
} from '../../domain/workflow/definition/workflow-definition.ts';
import { WorkflowDefinitionEventsPort } from '../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { normalizeWorkflowSpec } from '../../domain/workflow/definition/workflow-validation.ts';

@Injectable()
export class WorkflowBoardTransferImportAdapter extends WorkflowBoardTransferImportPort {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly actors: WorkflowActorRefPort,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {
    super();
  }

  async importSnapshot(input: {
    orgId: string;
    snapshot: BoardTransferWorkflowSnapshot;
    slug?: string;
    name?: string;
    actorUserId?: string | null;
  }): Promise<{ workflowId: string; versionId: string; versionNumber: number }> {
    const spec = await this.validSpec(input.snapshot);
    const content = buildWorkflowVersionContent(spec);
    const now = new Date().toISOString();
    const actor =
      input.actorUserId === undefined || input.actorUserId === null
        ? null
        : await this.actors.resolveUserActorRef(input.orgId, input.actorUserId);
    const name = (input.name ?? input.snapshot.name).trim();
    if (name.length === 0 || name.length > 160) {
      throw new WorkflowValidation('spec_invalid', {
        issues: [
          {
            code: 'custom',
            path: ['name'],
            message: 'workflow name must be 1..160 characters',
            severity: 'error',
          },
        ],
      });
    }
    const baseSlug = assertValidWorkflowSlug(input.slug ?? input.snapshot.slug);
    const existing = await this.repository.findDefinitionBySlug(input.orgId, baseSlug);
    if (existing !== null) {
      const versions = await this.repository.listVersions(input.orgId, existing.id);
      const same = versions.find(
        (version) => version.status === 'published' && version.contentHash === content.contentHash,
      );
      if (same !== undefined) {
        return {
          workflowId: existing.id,
          versionId: same.id,
          versionNumber: same.versionNumber,
        };
      }
    }
    const slug = await resolveUniqueWorkflowSlug(baseSlug, async (candidate) => {
      return (await this.repository.findDefinitionBySlug(input.orgId, candidate)) !== null;
    });
    const definitionId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    try {
      const created = await this.repository.createDefinition(input.orgId, {
        id: definitionId,
        slug,
        name,
        description: input.snapshot.description ?? '',
        tags: [...input.snapshot.tags],
        status: 'active',
        activeVersionId: versionId,
        createdBy: actor,
        createdAt: now,
        updatedAt: now,
        version: {
          id: versionId,
          versionNumber: input.snapshot.versionNumber,
          status: 'published',
          spec,
          inputSchema: content.inputSchema,
          outputSchema: content.outputSchema,
          capabilities: content.capabilities,
          contentHash: content.contentHash,
          publishedAt: input.snapshot.publishedAt.length > 0 ? input.snapshot.publishedAt : now,
          publishedBy: actor,
          createdAt: now,
        },
      });
      const version = created.activeVersion;
      const resolvedVersionId = version?.id ?? versionId;
      const versions = await this.repository.listVersions(input.orgId, created.id);
      this.events?.emit({
        type: 'definition',
        action: 'imported',
        orgId: input.orgId,
        workflowId: created.id,
        definition: created,
        ...(version === undefined || version === null ? {} : { version }),
        versions,
        versionId: resolvedVersionId,
        at: now,
      });
      return {
        workflowId: created.id,
        versionId: resolvedVersionId,
        versionNumber: version?.versionNumber ?? input.snapshot.versionNumber,
      };
    } catch (error) {
      if (error instanceof WorkflowConflict) {
        throw error;
      }
      throw error;
    }
  }

  private async validSpec(snapshot: BoardTransferWorkflowSnapshot) {
    const result = await this.validator.validate(snapshot.spec);
    if (!result.valid || result.issues.some((issue) => issue.severity !== 'warning')) {
      throw new WorkflowValidation('spec_invalid', { issues: result.issues });
    }
    return normalizeWorkflowSpec(snapshot.spec);
  }
}
