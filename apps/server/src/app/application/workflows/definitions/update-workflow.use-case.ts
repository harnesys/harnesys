import { Inject, Injectable } from '@harnesys/brix';
import type { UpdateWorkflowBody, WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import type { UpdateWorkflowDefinitionRecord } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { buildWorkflowVersionContent } from '../../../domain/workflow/definition/workflow-definition.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { normalizeWorkflowSpec } from '../../../domain/workflow/definition/workflow-validation.ts';
import {
  appendWorkflowAudit,
  assertValidWorkflowSpec,
  draftVersionOf,
  latestVersionOf,
  requireWorkflowDefinition,
  withWorkflowSpecName,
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
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(request: UpdateWorkflowRequest): Promise<WorkflowDefinition> {
    const current = await requireWorkflowDefinition(
      this.repository,
      request.orgId,
      request.workflowId,
    );
    const now = new Date().toISOString();
    const requestedName = request.body.name?.trim();
    let versionId: string | undefined;
    let specName: string | undefined;
    if (request.body.spec !== undefined) {
      const saved = await this.saveSpec(
        request.orgId,
        request.workflowId,
        request.body.spec,
        requestedName,
        now,
      );
      versionId = saved.versionId;
      specName = saved.name;
    } else if (requestedName !== undefined) {
      versionId = await this.syncDraftName(request.orgId, request.workflowId, requestedName, now);
    }
    const canonicalName = requestedName ?? specName;
    const patch = metadataPatch(request.body, canonicalName, current.name, now);
    if (patch === null) {
      const updated = await requireWorkflowDefinition(
        this.repository,
        request.orgId,
        request.workflowId,
      );
      await this.auditUpdate(request, now);
      if (versionId !== undefined) {
        this.emitUpdated(request.orgId, request.workflowId, updated, versionId, now);
      }
      return updated;
    }
    const updated = await this.repository.updateDefinition(
      request.orgId,
      request.workflowId,
      patch,
    );
    await this.auditUpdate(request, now);
    this.emitUpdated(request.orgId, request.workflowId, updated, versionId, now);
    return updated;
  }

  private emitUpdated(
    orgId: string,
    workflowId: string,
    definition: WorkflowDefinition,
    versionId: string | undefined,
    at: string,
  ): void {
    const version =
      versionId === undefined
        ? undefined
        : ((definition.draft?.id === versionId ? definition.draft : undefined) ??
          (definition.activeVersion?.id === versionId ? definition.activeVersion : undefined));
    this.events?.emit({
      type: 'definition',
      action: 'updated',
      orgId,
      workflowId,
      definition,
      ...(version === undefined ? {} : { version }),
      ...(versionId === undefined ? {} : { versionId }),
      at,
    });
  }

  private async saveSpec(
    orgId: string,
    workflowId: string,
    spec: unknown,
    overrideName: string | undefined,
    now: string,
  ): Promise<{ versionId: string; name: string }> {
    const specToSave = overrideName === undefined ? spec : withWorkflowSpecName(spec, overrideName);
    const parsed = await assertValidWorkflowSpec(this.validator, specToSave, {
      orgId,
      repository: this.repository,
      currentWorkflowId: workflowId,
    });
    const content = buildWorkflowVersionContent(parsed);
    const versions = await this.repository.listVersions(orgId, workflowId);
    const draft = draftVersionOf(versions);
    if (draft !== null) {
      await this.repository.updateDraftVersion(orgId, workflowId, draft.id, {
        ...content,
        ...(draft.changeNote === undefined ? {} : { changeNote: draft.changeNote }),
        updatedAt: now,
      });
      return { versionId: draft.id, name: parsed.meta.name };
    }
    const versionId = await this.createNextDraft(
      orgId,
      workflowId,
      content,
      latestVersionOf(versions),
      now,
    );
    return { versionId, name: parsed.meta.name };
  }

  private async syncDraftName(
    orgId: string,
    workflowId: string,
    name: string,
    now: string,
  ): Promise<string | undefined> {
    const versions = await this.repository.listVersions(orgId, workflowId);
    const draft = draftVersionOf(versions);
    if (draft === null) {
      return undefined;
    }
    const parsed = normalizeWorkflowSpec(withWorkflowSpecName(draft.spec, name));
    const content = buildWorkflowVersionContent(parsed);
    await this.repository.updateDraftVersion(orgId, workflowId, draft.id, {
      ...content,
      ...(draft.changeNote === undefined ? {} : { changeNote: draft.changeNote }),
      updatedAt: now,
    });
    return draft.id;
  }

  private async createNextDraft(
    orgId: string,
    workflowId: string,
    content: ReturnType<typeof buildWorkflowVersionContent>,
    latest: WorkflowVersion | null,
    now: string,
  ): Promise<string> {
    const created = await this.repository.createVersion(orgId, workflowId, {
      id: crypto.randomUUID(),
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      status: 'draft',
      ...content,
      publishedAt: null,
      publishedBy: null,
      createdAt: now,
    });
    return created.id;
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
  canonicalName: string | undefined,
  currentName: string,
  updatedAt: string,
): UpdateWorkflowDefinitionRecord | null {
  const patch: UpdateWorkflowDefinitionRecord = { updatedAt };
  let changed = false;
  if (canonicalName !== undefined && (body.name !== undefined || canonicalName !== currentName)) {
    patch.name = canonicalName;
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
