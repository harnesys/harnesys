import type { ActorRef, WorkflowDefinition } from '@harnesys/contracts';
import { type CapabilityScope, WorkflowPackError } from 'harnesys';
import type { ControlWorkflowRunUseCase } from '../../../../application/workflows/control/control-workflow-run.use-case.ts';
import type { RetryWorkflowRunUseCase } from '../../../../application/workflows/control/retry-workflow-run.use-case.ts';
import type { RetryWorkflowStepUseCase } from '../../../../application/workflows/control/retry-workflow-step.use-case.ts';
import type { CreateWorkflowUseCase } from '../../../../application/workflows/definitions/create-workflow.use-case.ts';
import type { ExportWorkflowUseCase } from '../../../../application/workflows/definitions/export-workflow.use-case.ts';
import type { GetWorkflowUseCase } from '../../../../application/workflows/definitions/get-workflow.use-case.ts';
import type { ImportWorkflowUseCase } from '../../../../application/workflows/definitions/import-workflow.use-case.ts';
import type { ListWorkflowsUseCase } from '../../../../application/workflows/definitions/list-workflows.use-case.ts';
import type { SetWorkflowArchiveUseCase } from '../../../../application/workflows/definitions/set-workflow-archive.use-case.ts';
import type { UpdateWorkflowUseCase } from '../../../../application/workflows/definitions/update-workflow.use-case.ts';
import type { GetWorkflowRunUseCase } from '../../../../application/workflows/runs/get-workflow-run.use-case.ts';
import type { WorkflowRunLauncher } from '../../../../application/workflows/runs/workflow-run-launcher.ts';
import type { InstantiateWorkflowTemplateUseCase } from '../../../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import type { ListWorkflowTemplatesUseCase } from '../../../../application/workflows/templates/list-workflow-templates.use-case.ts';
import type { GetWorkflowVersionUseCase } from '../../../../application/workflows/versions/get-workflow-version.use-case.ts';
import type { PublishWorkflowUseCase } from '../../../../application/workflows/versions/publish-workflow.use-case.ts';
import { toActorRef } from '../../../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../../../domain/actor/actor-directory.port.ts';
import type { OrgAudit } from '../../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../../domain/identity/principal.ts';
import type { WorkflowDefinitionEventsPort } from '../../../../domain/workflow/definition/workflow-definition-events.port.ts';
import type { WorkflowEventRepositoryPort } from '../../../../domain/workflow/run/workflow-event-repository.port.ts';
import type { WorkflowRunRepositoryPort } from '../../../../domain/workflow/run/workflow-run-repository.port.ts';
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
    setArchive: Pick<SetWorkflowArchiveUseCase, 'execute' | 'executeWithDetails'>;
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

export function invalidInput(error: {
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

export function archivedError(workflowId: string): WorkflowPackError {
  return new WorkflowPackError({
    code: 'workflow_archived',
    message: `workflow ${workflowId} is archived`,
    action:
      'Restore it with workflow_def action "archive" { workflowId, archived: false } or choose another workflow.',
    details: { workflowId },
  });
}

export function assertNotArchived(definition: WorkflowDefinition): void {
  if (definition.status === 'archived' || (definition.archivedAt ?? null) !== null) {
    throw archivedError(definition.id);
  }
}

export async function resolveAgentActor(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
): Promise<ActorRef | null> {
  const actor = await deps.actors.findByRef(scope.orgId, 'agent', scope.agentId);
  return actor === null ? null : toActorRef(actor);
}

export async function ownerPrincipal(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
): Promise<UserPrincipal | undefined> {
  const owners = await deps.actors.listAgentOwners(scope.orgId, [scope.agentId]);
  const owner = owners[0]?.owner ?? null;
  if (owner === null || owner.kind !== 'user') {
    return undefined;
  }
  return {
    kind: 'user',
    userId: owner.refId,
    orgId: scope.orgId,
    capabilities: ['desk.read', 'desk.write'],
    isHostAdmin: false,
  };
}

export async function principalFor(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
): Promise<UserPrincipal> {
  const owner = await ownerPrincipal(deps, scope);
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
    isHostAdmin: false,
  };
}
