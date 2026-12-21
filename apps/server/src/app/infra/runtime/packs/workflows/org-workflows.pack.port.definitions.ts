import type {
  CreateWorkflowBody,
  CreateWorkflowResponse,
  GetWorkflowResponse,
  GetWorkflowVersionResponse,
  ImportWorkflowBody,
  ImportWorkflowResponse,
  InstantiateWorkflowTemplateBody,
  InstantiateWorkflowTemplateResponse,
  ListWorkflowsQuery,
  ListWorkflowsResponse,
  ListWorkflowTemplatesQuery,
  ListWorkflowTemplatesResponse,
  PublishWorkflowBody,
  PublishWorkflowResponse,
  UpdateWorkflowBody,
  UpdateWorkflowResponse,
  WorkflowDefinition,
  WorkflowDependencyRef,
  WorkflowExportDocument,
} from '@harnesys/contracts';
import { type CapabilityScope, WorkflowPackError } from 'harnesys';
import { appendWorkflowAudit } from '../../../../application/workflows/definitions/workflow.helpers.ts';
import { collectWorkflowSubflowRefs } from '../../../../domain/workflow/definition/workflow-export.ts';
import type { OrgWorkflowsPackPortDeps } from './org-workflows.pack.port.shared.ts';
import { assertNotArchived, principalFor } from './org-workflows.pack.port.shared.ts';
import { runWithWorkflowPackErrors } from './org-workflows-pack.errors.ts';

function restoredStatusOf(definition: WorkflowDefinition): 'draft' | 'active' {
  return definition.activeVersionId === null ? 'draft' : 'active';
}

export async function listWorkflowsOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  query: ListWorkflowsQuery,
): Promise<ListWorkflowsResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const items = await deps.definitions.list.execute({ orgId: scope.orgId, query });
    return {
      items:
        query.status === undefined
          ? items.filter((definition) => definition.status !== 'archived')
          : items,
    };
  });
}

export async function getWorkflowOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  workflowId: string,
): Promise<GetWorkflowResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const definition = await deps.definitions.get.execute({
      orgId: scope.orgId,
      workflowId,
    });
    return { definition };
  });
}

export async function getWorkflowVersionOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  workflowId: string,
  versionId: string,
): Promise<GetWorkflowVersionResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const version = await deps.definitions.getVersion.execute({
      orgId: scope.orgId,
      workflowId,
      versionId,
    });
    return { version };
  });
}

export async function createWorkflowOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  body: CreateWorkflowBody,
): Promise<CreateWorkflowResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const principal = await principalFor(deps, scope);
    const definition = await deps.definitions.create.execute({
      orgId: scope.orgId,
      principal,
      body,
    });
    return { definition };
  });
}

export async function updateWorkflowOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  workflowId: string,
  body: UpdateWorkflowBody,
): Promise<UpdateWorkflowResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const current = await deps.definitions.get.execute({
      orgId: scope.orgId,
      workflowId,
    });
    assertNotArchived(current);
    const principal = await principalFor(deps, scope);
    const definition = await deps.definitions.update.execute({
      orgId: scope.orgId,
      workflowId,
      principal,
      body,
    });
    return { definition };
  });
}

export async function publishWorkflowOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  workflowId: string,
  body: PublishWorkflowBody,
): Promise<PublishWorkflowResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const current = await deps.definitions.get.execute({
      orgId: scope.orgId,
      workflowId,
    });
    assertNotArchived(current);
    const principal = await principalFor(deps, scope);
    return await deps.definitions.publish.execute({
      orgId: scope.orgId,
      workflowId,
      principal,
      body,
    });
  });
}

export async function setWorkflowArchivedOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  workflowId: string,
  archived: boolean,
): Promise<GetWorkflowResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const definition = await deps.definitions.get.execute({
      orgId: scope.orgId,
      workflowId,
    });
    if (archived && definition.status === 'archived') {
      return { definition };
    }
    if (!archived && definition.status !== 'archived') {
      return { definition };
    }
    const nextStatus = archived ? 'archived' : restoredStatusOf(definition);
    const now = new Date().toISOString();
    await deps.archive.setStatus(scope.orgId, workflowId, nextStatus, now);
    const principal = await principalFor(deps, scope);
    await appendWorkflowAudit(deps.audit, {
      orgId: scope.orgId,
      actorId: principal.userId,
      action: archived ? 'workflow_archived' : 'workflow_restored',
      resource: workflowId,
      at: now,
    });
    const updated = await deps.definitions.get.execute({
      orgId: scope.orgId,
      workflowId,
    });
    deps.events.emit({
      type: 'definition',
      action: archived ? 'archived' : 'restored',
      orgId: scope.orgId,
      workflowId,
      definition: updated,
      at: now,
    });
    return { definition: updated };
  });
}

export async function listTemplatesOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  query: ListWorkflowTemplatesQuery,
): Promise<ListWorkflowTemplatesResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const items = await deps.templates.list.execute({ orgId: scope.orgId, query });
    return { items };
  });
}

export async function instantiateTemplateOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  templateId: string,
  body: InstantiateWorkflowTemplateBody,
): Promise<InstantiateWorkflowTemplateResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const principal = await principalFor(deps, scope);
    const definition = await deps.templates.instantiate.execute({
      orgId: scope.orgId,
      templateId,
      principal,
      body,
    });
    return { definition };
  });
}

export async function exportWorkflowOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  workflowId: string,
  versionId?: string,
): Promise<WorkflowExportDocument> {
  return await runWithWorkflowPackErrors(async () => {
    const document = await deps.definitions.export.execute({
      orgId: scope.orgId,
      workflowId,
    });
    if (versionId === undefined) {
      return document;
    }
    const selected = document.versions.find((version) => version.id === versionId);
    if (selected === undefined) {
      throw new WorkflowPackError({
        code: 'workflow_version_not_found',
        message: `workflow version not found: ${versionId}`,
        action: 'Call workflow_get without versionId to inspect the active/draft versions and ids.',
        details: { workflowId, versionId },
      });
    }
    const seen = new Set<string>();
    const dependencies: WorkflowDependencyRef[] = [];
    for (const ref of collectWorkflowSubflowRefs(selected.spec)) {
      const key = `${ref.workflowId}:${ref.versionId ?? ''}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const existing = document.dependencies.find(
        (dependency) =>
          dependency.workflowId === ref.workflowId &&
          (ref.versionId === undefined ||
            dependency.versionId === undefined ||
            dependency.versionId === ref.versionId),
      );
      dependencies.push(
        existing ?? {
          workflowId: ref.workflowId,
          ...(ref.versionId === undefined ? {} : { versionId: ref.versionId }),
        },
      );
    }
    return { ...document, versions: [selected], dependencies };
  });
}

export async function importWorkflowOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  body: ImportWorkflowBody,
): Promise<ImportWorkflowResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const principal = await principalFor(deps, scope);
    const definition = await deps.definitions.import.execute({
      orgId: scope.orgId,
      principal,
      body,
    });
    return { definition };
  });
}
