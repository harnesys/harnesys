import type {
  ArchiveWorkflowResponse,
  ControlWorkflowRunBody,
  ControlWorkflowRunResponse,
  CreateWorkflowBody,
  CreateWorkflowResponse,
  GetWorkflowResponse,
  GetWorkflowRunResponse,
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
  RetryWorkflowRunBody,
  RetryWorkflowRunResponse,
  RetryWorkflowStepBody,
  RetryWorkflowStepResponse,
  StartWorkflowRunBody,
  StartWorkflowRunResponse,
  UpdateWorkflowBody,
  UpdateWorkflowResponse,
  WorkflowExportDocument,
} from '@harnesys/contracts';
import type {
  CapabilityScope,
  WorkflowRunEventsQuery,
  WorkflowRunEventsResult,
  WorkflowsPackPort,
} from 'harnesys';
import {
  createWorkflowOperation,
  exportWorkflowOperation,
  getWorkflowOperation,
  getWorkflowVersionOperation,
  importWorkflowOperation,
  instantiateTemplateOperation,
  listTemplatesOperation,
  listWorkflowsOperation,
  publishWorkflowOperation,
  setWorkflowArchivedOperation,
  updateWorkflowOperation,
} from './org-workflows.pack.port.definitions.ts';
import {
  controlRunOperation,
  getRunOperation,
  listRunEventsOperation,
  retryRunOperation,
  retryStepOperation,
  startRunOperation,
} from './org-workflows.pack.port.runs.ts';
import type { OrgWorkflowsPackPortDeps } from './org-workflows.pack.port.shared.ts';

export type { OrgWorkflowsPackPortDeps } from './org-workflows.pack.port.shared.ts';

/**
 * Server implementation of `WorkflowsPackPort` over the SR-DEF definition
 * use-cases and the SR-RUN run/control use-cases. All org/permission checks and
 * audit live in those use-cases; this adapter maps the agent tool scope to their
 * request shapes and translates domain errors into actionable pack errors.
 */
export class OrgWorkflowsPackPort implements WorkflowsPackPort {
  constructor(private readonly deps: OrgWorkflowsPackPortDeps) {}

  async listWorkflows(
    scope: CapabilityScope,
    query: ListWorkflowsQuery,
  ): Promise<ListWorkflowsResponse> {
    return await listWorkflowsOperation(this.deps, scope, query);
  }

  async getWorkflow(scope: CapabilityScope, workflowId: string): Promise<GetWorkflowResponse> {
    return await getWorkflowOperation(this.deps, scope, workflowId);
  }

  async getWorkflowVersion(
    scope: CapabilityScope,
    workflowId: string,
    versionId: string,
  ): Promise<GetWorkflowVersionResponse> {
    return await getWorkflowVersionOperation(this.deps, scope, workflowId, versionId);
  }

  async createWorkflow(
    scope: CapabilityScope,
    body: CreateWorkflowBody,
  ): Promise<CreateWorkflowResponse> {
    return await createWorkflowOperation(this.deps, scope, body);
  }

  async updateWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    body: UpdateWorkflowBody,
  ): Promise<UpdateWorkflowResponse> {
    return await updateWorkflowOperation(this.deps, scope, workflowId, body);
  }

  async publishWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    body: PublishWorkflowBody,
  ): Promise<PublishWorkflowResponse> {
    return await publishWorkflowOperation(this.deps, scope, workflowId, body);
  }

  async setWorkflowArchived(
    scope: CapabilityScope,
    workflowId: string,
    archived: boolean,
  ): Promise<ArchiveWorkflowResponse> {
    return await setWorkflowArchivedOperation(this.deps, scope, workflowId, archived);
  }

  async startRun(
    scope: CapabilityScope,
    body: StartWorkflowRunBody,
  ): Promise<StartWorkflowRunResponse> {
    return await startRunOperation(this.deps, scope, body);
  }

  async getRun(scope: CapabilityScope, runId: string): Promise<GetWorkflowRunResponse> {
    return await getRunOperation(this.deps, scope, runId);
  }

  async listRunEvents(
    scope: CapabilityScope,
    runId: string,
    query: WorkflowRunEventsQuery,
  ): Promise<WorkflowRunEventsResult> {
    return await listRunEventsOperation(this.deps, scope, runId, query);
  }

  async controlRun(
    scope: CapabilityScope,
    runId: string,
    body: ControlWorkflowRunBody,
  ): Promise<ControlWorkflowRunResponse> {
    return await controlRunOperation(this.deps, scope, runId, body);
  }

  async retryRun(
    scope: CapabilityScope,
    runId: string,
    body: RetryWorkflowRunBody,
  ): Promise<RetryWorkflowRunResponse> {
    return await retryRunOperation(this.deps, scope, runId, body);
  }

  async retryStep(
    scope: CapabilityScope,
    runId: string,
    stepPathKey: string,
    body: RetryWorkflowStepBody,
  ): Promise<RetryWorkflowStepResponse> {
    return await retryStepOperation(this.deps, scope, runId, stepPathKey, body);
  }

  async listTemplates(
    scope: CapabilityScope,
    query: ListWorkflowTemplatesQuery,
  ): Promise<ListWorkflowTemplatesResponse> {
    return await listTemplatesOperation(this.deps, scope, query);
  }

  async instantiateTemplate(
    scope: CapabilityScope,
    templateId: string,
    body: InstantiateWorkflowTemplateBody,
  ): Promise<InstantiateWorkflowTemplateResponse> {
    return await instantiateTemplateOperation(this.deps, scope, templateId, body);
  }

  async exportWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowExportDocument> {
    return await exportWorkflowOperation(this.deps, scope, workflowId, versionId);
  }

  async importWorkflow(
    scope: CapabilityScope,
    body: ImportWorkflowBody,
  ): Promise<ImportWorkflowResponse> {
    return await importWorkflowOperation(this.deps, scope, body);
  }
}

export { toWorkflowPackError } from './org-workflows-pack.errors.ts';
