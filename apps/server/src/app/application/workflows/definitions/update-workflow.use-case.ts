import { Injectable } from '@harnesys/brix';
import type { UpdateWorkflowBody, WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import type { UpdateWorkflowDefinitionRecord } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { buildWorkflowVersionContent } from '../../../domain/workflow/definition/workflow-definition.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import {
  appendWorkflowAudit,
  assertValidWorkflowSpec,
  draftVersionOf,
  latestVersionOf,
  requireWorkflowDefinition,
} from './workflow.helpers.ts';

export interface UpdateWorkflowRequest {
  orgId: string;
  workflowId: string;
  principal: UserPrincipal;
  body: UpdateWorkflowBody;
}

@Injectable()
export class UpdateWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(request: UpdateWorkflowRequest): Promise<WorkflowDefinition> {
    await requireWorkflowDefinition(this.repository, request.orgId, request.workflowId);
    const now = new Date().toISOString();
    if (request.body.spec !== undefined) {
      await this.saveSpec(request.orgId, request.workflowId, request.body.spec, now);
    }
    const patch = metadataPatch(request.body, now);
    if (patch === null) {
      const updated = await requireWorkflowDefinition(
        this.repository,
        request.orgId,
        request.workflowId,
      );
      await this.auditUpdate(request, now);
      return updated;
    }
    const updated = await this.repository.updateDefinition(
      request.orgId,
      request.workflowId,
      patch,
    );
    await this.auditUpdate(request, now);
    return updated;
  }

  private async saveSpec(
    orgId: string,
    workflowId: string,
    spec: unknown,
    now: string,
  ): Promise<void> {
    const parsed = await assertValidWorkflowSpec(this.validator, spec);
    const content = buildWorkflowVersionContent(parsed);
    const versions = await this.repository.listVersions(orgId, workflowId);
    const draft = draftVersionOf(versions);
    if (draft !== null) {
      await this.repository.updateDraftVersion(orgId, workflowId, draft.id, {
        ...content,
        ...(draft.changeNote === undefined ? {} : { changeNote: draft.changeNote }),
        updatedAt: now,
      });
      return;
    }
    await this.createNextDraft(orgId, workflowId, content, latestVersionOf(versions), now);
  }

  private async createNextDraft(
    orgId: string,
    workflowId: string,
    content: ReturnType<typeof buildWorkflowVersionContent>,
    latest: WorkflowVersion | null,
    now: string,
  ): Promise<void> {
    await this.repository.createVersion(orgId, workflowId, {
      id: crypto.randomUUID(),
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      status: 'draft',
      ...content,
      publishedAt: null,
      publishedBy: null,
      createdAt: now,
    });
  }

  private async auditUpdate(request: UpdateWorkflowRequest, at: string): Promise<void> {
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_updated',
      resource: request.workflowId,
      at,
    });
  }
}

function metadataPatch(
  body: UpdateWorkflowBody,
  updatedAt: string,
): UpdateWorkflowDefinitionRecord | null {
  const patch: UpdateWorkflowDefinitionRecord = { updatedAt };
  let changed = false;
  if (body.name !== undefined) {
    patch.name = body.name.trim();
    changed = true;
  }
  if (body.description !== undefined) {
    patch.description = body.description;
    changed = true;
  }
  if (body.tags !== undefined) {
    patch.tags = body.tags;
    changed = true;
  }
  return changed ? patch : null;
}
