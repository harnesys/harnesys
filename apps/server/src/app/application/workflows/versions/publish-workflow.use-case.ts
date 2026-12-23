import { Inject, Injectable } from '@harnesys/brix';
import type { PublishWorkflowBody, WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { buildWorkflowVersionContent } from '../../../domain/workflow/definition/workflow-definition.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import {
  appendWorkflowAudit,
  assertValidWorkflowSpec,
  draftVersionOf,
  latestVersionOf,
  requireWorkflowDefinition,
} from '../definitions/workflow.helpers.ts';

export interface PublishWorkflowRequest {
  orgId: string;
  workflowId: string;
  principal: UserPrincipal;
  body: PublishWorkflowBody;
}

function noteFor(
  requested: string | undefined,
  existing: string | undefined,
): { changeNote?: string } {
  const value = requested ?? existing;
  return value === undefined ? {} : { changeNote: value };
}

@Injectable()
export class PublishWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly actors: WorkflowActorRefPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(
    request: PublishWorkflowRequest,
  ): Promise<{ definition: WorkflowDefinition; version: WorkflowVersion }> {
    const current = await requireWorkflowDefinition(
      this.repository,
      request.orgId,
      request.workflowId,
    );
    const versions = await this.repository.listVersions(request.orgId, request.workflowId);
    const draft = draftVersionOf(versions);
    const prepared = await this.prepareDraft(request, draft, latestVersionOf(versions));
    const actor = await this.actors.resolveUserActorRef(request.orgId, request.principal.userId);
    const now = new Date().toISOString();
    const rename =
      prepared.name !== undefined && prepared.name !== current.name ? { name: prepared.name } : {};
    const published = await this.repository.publishVersion(
      request.orgId,
      request.workflowId,
      prepared.versionId,
      { publishedAt: now, publishedBy: actor, updatedAt: now, ...rename },
    );
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_published',
      resource: request.workflowId,
      at: now,
    });
    this.events?.emit({
      type: 'definition',
      action: 'published',
      orgId: request.orgId,
      workflowId: request.workflowId,
      definition: published.definition,
      version: published.version,
      versionId: published.version.id,
      at: now,
    });
    return published;
  }

  private async prepareDraft(
    request: PublishWorkflowRequest,
    draft: WorkflowVersion | null,
    latest: WorkflowVersion | null,
  ): Promise<{ versionId: string; name?: string }> {
    if (request.body.spec !== undefined) {
      return await this.saveAndPickDraft(request, draft, latest);
    }
    if (draft === null) {
      throw new WorkflowConflict('no_draft_version', { workflowId: request.workflowId });
    }
    await assertValidWorkflowSpec(this.validator, draft.spec, {
      orgId: request.orgId,
      repository: this.repository,
      currentWorkflowId: request.workflowId,
    });
    if (request.body.changeNote !== undefined) {
      await this.repository.updateDraftVersion(request.orgId, request.workflowId, draft.id, {
        spec: draft.spec,
        inputSchema: draft.inputSchema,
        outputSchema: draft.outputSchema,
        capabilities: draft.capabilities,
        contentHash: draft.contentHash,
        changeNote: request.body.changeNote,
        updatedAt: new Date().toISOString(),
      });
    }
    return { versionId: draft.id };
  }

  private async saveAndPickDraft(
    request: PublishWorkflowRequest,
    draft: WorkflowVersion | null,
    latest: WorkflowVersion | null,
  ): Promise<{ versionId: string; name: string }> {
    const parsed = await assertValidWorkflowSpec(this.validator, request.body.spec, {
      orgId: request.orgId,
      repository: this.repository,
      currentWorkflowId: request.workflowId,
    });
    const content = buildWorkflowVersionContent(parsed);
    const now = new Date().toISOString();
    if (draft !== null) {
      await this.repository.updateDraftVersion(request.orgId, request.workflowId, draft.id, {
        ...content,
        ...noteFor(request.body.changeNote, draft.changeNote),
        updatedAt: now,
      });
      return { versionId: draft.id, name: parsed.meta.name };
    }
    const created = await this.repository.createVersion(request.orgId, request.workflowId, {
      id: crypto.randomUUID(),
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      status: 'draft',
      ...content,
      ...noteFor(request.body.changeNote, undefined),
      publishedAt: null,
      publishedBy: null,
      createdAt: now,
    });
    return { versionId: created.id, name: parsed.meta.name };
  }
}
