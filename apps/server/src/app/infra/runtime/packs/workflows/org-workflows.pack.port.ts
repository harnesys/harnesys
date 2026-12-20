import type {
  ActorRef,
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
  WorkflowDefinition,
  WorkflowExportDocument,
} from '@harnesys/contracts';
import { StartWorkflowRunBodySchema, WorkflowPathKeySchema } from '@harnesys/contracts';
import {
  type CapabilityScope,
  WorkflowPackError,
  type WorkflowRunEventsQuery,
  type WorkflowRunEventsResult,
  type WorkflowsPackPort,
} from 'harnesys';
import { ControlWorkflowRunUseCase } from '../../../../application/workflows/control/control-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../../../../application/workflows/control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../../../../application/workflows/control/retry-workflow-step.use-case.ts';
import { CreateWorkflowUseCase } from '../../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../../../application/workflows/definitions/export-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../../../application/workflows/definitions/get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../../../application/workflows/definitions/import-workflow.use-case.ts';
import { ListWorkflowsUseCase } from '../../../../application/workflows/definitions/list-workflows.use-case.ts';
import { UpdateWorkflowUseCase } from '../../../../application/workflows/definitions/update-workflow.use-case.ts';
import { appendWorkflowAudit } from '../../../../application/workflows/definitions/workflow.helpers.ts';
import { GetWorkflowRunUseCase } from '../../../../application/workflows/runs/get-workflow-run.use-case.ts';
import { WorkflowRunLauncher } from '../../../../application/workflows/runs/workflow-run-launcher.ts';
import { InstantiateWorkflowTemplateUseCase } from '../../../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../../../../application/workflows/templates/list-workflow-templates.use-case.ts';
import { GetWorkflowVersionUseCase } from '../../../../application/workflows/versions/get-workflow-version.use-case.ts';
import { PublishWorkflowUseCase } from '../../../../application/workflows/versions/publish-workflow.use-case.ts';
import { toActorRef } from '../../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../../domain/actor/actor-directory.port.ts';
import { OrgAudit } from '../../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../../domain/identity/principal.ts';
import { WorkflowDefinitionEventsPort } from '../../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { collectWorkflowSubflowRefs } from '../../../../domain/workflow/definition/workflow-export.ts';
import { WorkflowEventRepositoryPort } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import { toWorkflowRunPublic } from '../../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../../domain/workflow/run/workflow-run-repository.port.ts';
import { runWithWorkflowPackErrors, toWorkflowPackError } from './org-workflows-pack.errors.ts';
import type { WorkflowDefinitionArchivePort } from './workflow-definition-archive.port.ts';

export interface OrgWorkflowsPackPortDeps {
  definitions: {
    list: Pick<ListWorkflowsUseCase, 'execute'>;
    get: Pick<GetWorkflowUseCase, 'execute'>;
    getVersion: Pick<GetWorkflowVersionUseCase, 'execute'>;
    create: Pick<CreateWorkflowUseCase, 'execute'>;
    update: Pick<UpdateWorkflowUseCase, 'execute'>;
    publish: Pick<PublishWorkflowUseCase, 'execute'>;
    export: Pick<ExportWorkflowUseCase, 'execute'>;
    import: Pick<ImportWorkflowUseCase, 'execute'>;
  };
  templates: {
    list: Pick<ListWorkflowTemplatesUseCase, 'execute'>;
    instantiate: Pick<InstantiateWorkflowTemplateUseCase, 'execute'>;
  };
  archive: WorkflowDefinitionArchivePort;
  runs: {
    launch: Pick<WorkflowRunLauncher, 'launch'>;
    get: Pick<GetWorkflowRunUseCase, 'execute'>;
    control: Pick<ControlWorkflowRunUseCase, 'execute'>;
    retryRun: Pick<RetryWorkflowRunUseCase, 'execute'>;
    retryStep: Pick<RetryWorkflowStepUseCase, 'execute'>;
    events: Pick<WorkflowEventRepositoryPort, 'listAfter' | 'latestSeq'>;
    repo: Pick<WorkflowRunRepositoryPort, 'find'>;
  };
  actors: ActorDirectoryPort;
  audit: OrgAudit;
  events: WorkflowDefinitionEventsPort;
}

function invalidInput(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): WorkflowPackError {
  const message = error.issues
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path.length === 0 ? issue.message : `${path}: ${issue.message}`;
    })
    .join('; ');
  return new WorkflowPackError({
    code: 'workflow_input_invalid',
    message: `invalid input: ${message}`,
    action: 'Fix the listed input fields and retry the call.',
    details: {
      issues: error.issues.map((issue) => ({
        path: issue.path.map((part) => (typeof part === 'number' ? part : String(part))),
        message: issue.message,
      })),
    },
  });
}

function archivedError(workflowId: string): WorkflowPackError {
  return new WorkflowPackError({
    code: 'workflow_archived',
    message: `workflow ${workflowId} is archived`,
    action:
      'Restore it with workflow_archive { workflowId, archived: false } or choose another workflow.',
    details: { workflowId },
  });
}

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
    return await runWithWorkflowPackErrors(async () => {
      const items = await this.deps.definitions.list.execute({ orgId: scope.orgId, query });
      return {
        items:
          query.status === undefined
            ? items.filter((definition) => definition.status !== 'archived')
            : items,
      };
    });
  }

  async getWorkflow(scope: CapabilityScope, workflowId: string): Promise<GetWorkflowResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const definition = await this.deps.definitions.get.execute({
        orgId: scope.orgId,
        workflowId,
      });
      return { definition };
    });
  }

  async getWorkflowVersion(
    scope: CapabilityScope,
    workflowId: string,
    versionId: string,
  ): Promise<GetWorkflowVersionResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const version = await this.deps.definitions.getVersion.execute({
        orgId: scope.orgId,
        workflowId,
        versionId,
      });
      return { version };
    });
  }

  async createWorkflow(
    scope: CapabilityScope,
    body: CreateWorkflowBody,
  ): Promise<CreateWorkflowResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const principal = await this.principalFor(scope);
      const definition = await this.deps.definitions.create.execute({
        orgId: scope.orgId,
        principal,
        body,
      });
      return { definition };
    });
  }

  async updateWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    body: UpdateWorkflowBody,
  ): Promise<UpdateWorkflowResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const current = await this.deps.definitions.get.execute({
        orgId: scope.orgId,
        workflowId,
      });
      this.assertNotArchived(current);
      const principal = await this.principalFor(scope);
      const definition = await this.deps.definitions.update.execute({
        orgId: scope.orgId,
        workflowId,
        principal,
        body,
      });
      return { definition };
    });
  }

  async publishWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    body: PublishWorkflowBody,
  ): Promise<PublishWorkflowResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const current = await this.deps.definitions.get.execute({
        orgId: scope.orgId,
        workflowId,
      });
      this.assertNotArchived(current);
      const principal = await this.principalFor(scope);
      return await this.deps.definitions.publish.execute({
        orgId: scope.orgId,
        workflowId,
        principal,
        body,
      });
    });
  }

  async setWorkflowArchived(
    scope: CapabilityScope,
    workflowId: string,
    archived: boolean,
  ): Promise<GetWorkflowResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const definition = await this.deps.definitions.get.execute({
        orgId: scope.orgId,
        workflowId,
      });
      if (archived && definition.status === 'archived') {
        return { definition };
      }
      if (!archived && definition.status !== 'archived') {
        return { definition };
      }
      const nextStatus = archived
        ? 'archived'
        : definition.activeVersionId === null
          ? 'draft'
          : 'active';
      const now = new Date().toISOString();
      await this.deps.archive.setStatus(scope.orgId, workflowId, nextStatus, now);
      const principal = await this.principalFor(scope);
      await appendWorkflowAudit(this.deps.audit, {
        orgId: scope.orgId,
        actorId: principal.userId,
        action: archived ? 'workflow_archived' : 'workflow_restored',
        resource: workflowId,
        at: now,
      });
      const updated = await this.deps.definitions.get.execute({
        orgId: scope.orgId,
        workflowId,
      });
      this.deps.events.emit({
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

  async startRun(
    scope: CapabilityScope,
    body: StartWorkflowRunBody,
  ): Promise<StartWorkflowRunResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const parsed = StartWorkflowRunBodySchema.safeParse(body);
      if (!parsed.success) {
        throw invalidInput(parsed.error);
      }
      const input = parsed.data;
      const definition = await this.deps.definitions.get.execute({
        orgId: scope.orgId,
        workflowId: input.workflowId,
      });
      this.assertNotArchived(definition);
      // StartWorkflowRunUseCase only resolves a UserPrincipal initiator;
      // agent tool calls use the same WorkflowRunLauncher with the acting
      // agent's actor ref so run.initiator reflects the agent.
      const initiator = await this.resolveAgentActor(scope);
      const origin = input.origin ?? 'thread';
      const originRef = input.originRef ?? { threadId: scope.threadId };
      const record = await this.deps.runs.launch.launch({
        orgId: scope.orgId,
        workflowId: input.workflowId,
        ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
        inputs: input.inputs,
        origin,
        originRef,
        ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
        ...(input.budget === undefined ? {} : { budget: input.budget }),
        ...(input.confirm === undefined ? {} : { confirm: input.confirm }),
        initiator,
      });
      return { run: toWorkflowRunPublic(record) };
    });
  }

  async getRun(scope: CapabilityScope, runId: string): Promise<GetWorkflowRunResponse> {
    return await runWithWorkflowPackErrors(async () => {
      return await this.deps.runs.get.execute({ orgId: scope.orgId, runId });
    });
  }

  async listRunEvents(
    scope: CapabilityScope,
    runId: string,
    query: WorkflowRunEventsQuery,
  ): Promise<WorkflowRunEventsResult> {
    return await runWithWorkflowPackErrors(async () => {
      const run = await this.deps.runs.repo.find(scope.orgId, runId);
      if (run === undefined) {
        throw new WorkflowPackError({
          code: 'workflow_run_not_found',
          message: `workflow run not found: ${runId}`,
          action:
            'Use the runId returned by workflow_run; read workflow_status to confirm the run id.',
          details: { runId },
        });
      }
      const fromSeq = Math.max(0, query.fromSeq ?? 0);
      const limit = Math.min(500, Math.max(1, query.limit ?? 100));
      const events = await this.deps.runs.events.listAfter(runId, fromSeq, limit);
      const latestSeq = await this.deps.runs.events.latestSeq(runId);
      const last = events[events.length - 1];
      const nextFromSeq = last !== undefined && last.seq < latestSeq ? last.seq : null;
      return { runId, events, latestSeq, nextFromSeq };
    });
  }

  async controlRun(
    scope: CapabilityScope,
    runId: string,
    body: ControlWorkflowRunBody,
  ): Promise<ControlWorkflowRunResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const principal = await this.ownerPrincipal(scope);
      return await this.deps.runs.control.execute({
        orgId: scope.orgId,
        runId,
        body,
        ...(principal === undefined ? {} : { principal }),
      });
    });
  }

  async retryRun(
    scope: CapabilityScope,
    runId: string,
    body: RetryWorkflowRunBody,
  ): Promise<RetryWorkflowRunResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const principal = await this.ownerPrincipal(scope);
      return await this.deps.runs.retryRun.execute({
        orgId: scope.orgId,
        runId,
        body,
        ...(principal === undefined ? {} : { principal }),
      });
    });
  }

  async retryStep(
    scope: CapabilityScope,
    runId: string,
    stepPathKey: string,
    body: RetryWorkflowStepBody,
  ): Promise<RetryWorkflowStepResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const parsedPath = WorkflowPathKeySchema.safeParse(stepPathKey);
      if (!parsedPath.success) {
        throw invalidInput(parsedPath.error);
      }
      const pathKey = parsedPath.data;
      const principal = await this.ownerPrincipal(scope);
      return await this.deps.runs.retryStep.execute({
        orgId: scope.orgId,
        runId,
        pathKey,
        body,
        ...(principal === undefined ? {} : { principal }),
      });
    });
  }

  async listTemplates(
    scope: CapabilityScope,
    query: ListWorkflowTemplatesQuery,
  ): Promise<ListWorkflowTemplatesResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const items = await this.deps.templates.list.execute({ orgId: scope.orgId, query });
      return { items };
    });
  }

  async instantiateTemplate(
    scope: CapabilityScope,
    templateId: string,
    body: InstantiateWorkflowTemplateBody,
  ): Promise<InstantiateWorkflowTemplateResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const principal = await this.principalFor(scope);
      const definition = await this.deps.templates.instantiate.execute({
        orgId: scope.orgId,
        templateId,
        principal,
        body,
      });
      return { definition };
    });
  }

  async exportWorkflow(
    scope: CapabilityScope,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowExportDocument> {
    return await runWithWorkflowPackErrors(async () => {
      const document = await this.deps.definitions.export.execute({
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
          action:
            'Call workflow_get without versionId to inspect the active/draft versions and ids.',
          details: { workflowId, versionId },
        });
      }
      const seen = new Set<string>();
      const dependencies: WorkflowExportDocument['dependencies'] = [];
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

  async importWorkflow(
    scope: CapabilityScope,
    body: ImportWorkflowBody,
  ): Promise<ImportWorkflowResponse> {
    return await runWithWorkflowPackErrors(async () => {
      const principal = await this.principalFor(scope);
      const definition = await this.deps.definitions.import.execute({
        orgId: scope.orgId,
        principal,
        body,
      });
      return { definition };
    });
  }

  private assertNotArchived(definition: WorkflowDefinition): void {
    if (definition.status === 'archived') {
      throw archivedError(definition.id);
    }
  }

  private async resolveAgentActor(scope: CapabilityScope): Promise<ActorRef | null> {
    const actor = await this.deps.actors.findByRef(scope.orgId, 'agent', scope.agentId);
    return actor === null ? null : toActorRef(actor);
  }

  private async ownerPrincipal(scope: CapabilityScope): Promise<UserPrincipal | undefined> {
    const owners = await this.deps.actors.listAgentOwners(scope.orgId, [scope.agentId]);
    const owner = owners[0]?.owner ?? null;
    if (owner === null || owner.kind !== 'user') {
      return undefined;
    }
    return {
      kind: 'user',
      userId: owner.refId,
      orgId: scope.orgId,
      capabilities: ['desk.read', 'desk.write'],
    };
  }

  private async principalFor(scope: CapabilityScope): Promise<UserPrincipal> {
    const owner = await this.ownerPrincipal(scope);
    if (owner !== undefined) {
      return owner;
    }
    // SR-DEF use-cases take a UserPrincipal for audit/createdBy attribution.
    // Agent tool scopes have no user id; fall back to the acting agent id
    // (createdBy resolves to null unless the agent has an owning user).
    return {
      kind: 'user',
      userId: scope.agentId,
      orgId: scope.orgId,
      capabilities: ['desk.read', 'desk.write'],
    };
  }
}

export { toWorkflowPackError };
