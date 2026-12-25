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
  WorkflowEvent,
  WorkflowExportDocument,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';

export interface WorkflowRunEventsQuery {
  fromSeq?: number;
  limit?: number;
}

export interface WorkflowRunEventsResult {
  runId: string;
  events: WorkflowEvent[];
  latestSeq: number;
  nextFromSeq: number | null;
}

/**
 * Port the `workflows` pack tools call. The server adapter (SR-DEF + SR-RUN
 * use-cases) implements it after the definitions/runtime APIs are merged; the
 * pack stays decoupled from server internals and never talks to the database.
 *
 * `scope` carries orgId, agentId (the acting agent / initiator) and threadId
 * (the origin thread for `workflow_run`). Adapters resolve org/admin rights in
 * the server use-cases and should throw WorkflowPackError with an actionable
 * code/action for typed failures.
 */
export interface WorkflowsPackPort {
  /** SR-DEF: list definitions filtered by ListWorkflowsQuery (status omitted = live). */
  listWorkflows(scope: CapabilityScope, query: ListWorkflowsQuery): Promise<ListWorkflowsResponse>;
  /** SR-DEF: read one definition including activeVersion/draft metadata. */
  getWorkflow(scope: CapabilityScope, workflowId: string): Promise<GetWorkflowResponse>;
  /** SR-DEF: read one immutable version (optional versionId on workflow_def action "get"). */
  getWorkflowVersion(
    scope: CapabilityScope,
    workflowId: string,
    versionId: string,
  ): Promise<GetWorkflowVersionResponse>;
  /** SR-DEF: create a draft definition (validates spec through CORE before writing). */
  createWorkflow(scope: CapabilityScope, body: CreateWorkflowBody): Promise<CreateWorkflowResponse>;
  /** SR-DEF: patch metadata and/or replace the draft spec. */
  updateWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    body: UpdateWorkflowBody,
  ): Promise<UpdateWorkflowResponse>;
  /** SR-DEF: publish an immutable version and make it active. */
  publishWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    body: PublishWorkflowBody,
  ): Promise<PublishWorkflowResponse>;
  /** SR-DEF: archive (archived=true) or restore (archived=false) a definition. */
  setWorkflowArchived(
    scope: CapabilityScope,
    workflowId: string,
    archived: boolean,
  ): Promise<ArchiveWorkflowResponse>;
  /** SR-RUN: create a run (origin/thread supplied by the tool; idempotency honored). */
  startRun(scope: CapabilityScope, body: StartWorkflowRunBody): Promise<StartWorkflowRunResponse>;
  /** SR-RUN: read a run with steps, attempts, human tasks, amendments and artifacts. */
  getRun(scope: CapabilityScope, runId: string): Promise<GetWorkflowRunResponse>;
  /** SR-RUN: read durable workflow_events for a run in seq order. */
  listRunEvents(
    scope: CapabilityScope,
    runId: string,
    query: WorkflowRunEventsQuery,
  ): Promise<WorkflowRunEventsResult>;
  /** SR-RUN: pause/resume/stop/cancel/soft-stop a run. */
  controlRun(
    scope: CapabilityScope,
    runId: string,
    body: ControlWorkflowRunBody,
  ): Promise<ControlWorkflowRunResponse>;
  /** SR-RUN: retry failed/indeterminate/cancelled work of a run. */
  retryRun(
    scope: CapabilityScope,
    runId: string,
    body: RetryWorkflowRunBody,
  ): Promise<RetryWorkflowRunResponse>;
  /** SR-RUN: retry one step identified by its pathKey. */
  retryStep(
    scope: CapabilityScope,
    runId: string,
    stepPathKey: string,
    body: RetryWorkflowStepBody,
  ): Promise<RetryWorkflowStepResponse>;
  /** SR-DEF: list bundled and org templates. */
  listTemplates(
    scope: CapabilityScope,
    query: ListWorkflowTemplatesQuery,
  ): Promise<ListWorkflowTemplatesResponse>;
  /** SR-DEF: create a definition from a bundled/org template, with optional spec override. */
  instantiateTemplate(
    scope: CapabilityScope,
    templateId: string,
    body: InstantiateWorkflowTemplateBody,
  ): Promise<InstantiateWorkflowTemplateResponse>;
  /** SR-DEF: export a definition and its versions/dependencies as a portable document. */
  exportWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowExportDocument>;
  /** SR-DEF: import a WorkflowExportDocument (validates specs and checks conflicts). */
  importWorkflow(scope: CapabilityScope, body: ImportWorkflowBody): Promise<ImportWorkflowResponse>;
}
