import type {
  ControlWorkflowRunBody,
  ControlWorkflowRunResponse,
  GetWorkflowRunResponse,
  RetryWorkflowRunBody,
  RetryWorkflowRunResponse,
  RetryWorkflowStepBody,
  RetryWorkflowStepResponse,
  StartWorkflowRunBody,
  StartWorkflowRunResponse,
} from '@harnesys/contracts';
import { StartWorkflowRunBodySchema, WorkflowPathKeySchema } from '@harnesys/contracts';
import {
  type CapabilityScope,
  WorkflowPackError,
  type WorkflowRunEventsQuery,
  type WorkflowRunEventsResult,
} from 'harnesys';
import { toWorkflowRunPublic } from '../../../../domain/workflow/run/workflow-run.ts';
import type { OrgWorkflowsPackPortDeps } from './org-workflows.pack.port.shared.ts';
import {
  assertNotArchived,
  invalidInput,
  ownerPrincipal,
  resolveAgentActor,
} from './org-workflows.pack.port.shared.ts';
import { runWithWorkflowPackErrors } from './org-workflows-pack.errors.ts';

export async function startRunOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  body: StartWorkflowRunBody,
): Promise<StartWorkflowRunResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const parsed = StartWorkflowRunBodySchema.safeParse(body);
    if (!parsed.success) {
      throw invalidInput(parsed.error);
    }
    const input = parsed.data;
    const definition = await deps.definitions.get.execute({
      orgId: scope.orgId,
      workflowId: input.workflowId,
    });
    assertNotArchived(definition);
    // StartWorkflowRunUseCase only resolves a UserPrincipal initiator;
    // agent tool calls use the same WorkflowRunLauncher with the acting
    // agent's actor ref so run.initiator reflects the agent.
    const initiator = await resolveAgentActor(deps, scope);
    const origin = input.origin ?? 'thread';
    const originRef = input.originRef ?? { threadId: scope.threadId };
    const record = await deps.runs.launch.launch({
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

export async function getRunOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  runId: string,
): Promise<GetWorkflowRunResponse> {
  return await runWithWorkflowPackErrors(async () => {
    return await deps.runs.get.execute({ orgId: scope.orgId, runId });
  });
}

export async function listRunEventsOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  runId: string,
  query: WorkflowRunEventsQuery,
): Promise<WorkflowRunEventsResult> {
  return await runWithWorkflowPackErrors(async () => {
    const run = await deps.runs.repo.find(scope.orgId, runId);
    if (run === undefined) {
      throw new WorkflowPackError({
        code: 'workflow_run_not_found',
        message: `workflow run not found: ${runId}`,
        action:
          'Use the runId returned by workflow_run; read workflow_run_admin action "status" to confirm the run id.',
        details: { runId },
      });
    }
    const fromSeq = Math.max(0, query.fromSeq ?? 0);
    const limit = Math.min(500, Math.max(1, query.limit ?? 100));
    const events = await deps.runs.events.listAfter(runId, fromSeq, limit);
    const latestSeq = await deps.runs.events.latestSeq(runId);
    const last = events[events.length - 1];
    const nextFromSeq = last !== undefined && last.seq < latestSeq ? last.seq : null;
    return { runId, events, latestSeq, nextFromSeq };
  });
}

export async function controlRunOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  runId: string,
  body: ControlWorkflowRunBody,
): Promise<ControlWorkflowRunResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const principal = await ownerPrincipal(deps, scope);
    return await deps.runs.control.execute({
      orgId: scope.orgId,
      runId,
      body,
      ...(principal === undefined ? {} : { principal }),
    });
  });
}

export async function retryRunOperation(
  deps: OrgWorkflowsPackPortDeps,
  scope: CapabilityScope,
  runId: string,
  body: RetryWorkflowRunBody,
): Promise<RetryWorkflowRunResponse> {
  return await runWithWorkflowPackErrors(async () => {
    const principal = await ownerPrincipal(deps, scope);
    return await deps.runs.retryRun.execute({
      orgId: scope.orgId,
      runId,
      body,
      ...(principal === undefined ? {} : { principal }),
    });
  });
}

export async function retryStepOperation(
  deps: OrgWorkflowsPackPortDeps,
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
    const principal = await ownerPrincipal(deps, scope);
    return await deps.runs.retryStep.execute({
      orgId: scope.orgId,
      runId,
      pathKey,
      body,
      ...(principal === undefined ? {} : { principal }),
    });
  });
}
