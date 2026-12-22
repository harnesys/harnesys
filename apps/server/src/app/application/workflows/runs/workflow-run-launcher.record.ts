import type { WorkflowBudget, WorkflowSpec } from '@harnesys/contracts';
import type { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import type { WorkflowResolvedVersion } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { emptyRunUsage } from '../../../domain/workflow/run/workflow-run.ts';
import type { LaunchWorkflowRunInput } from './workflow-run-launcher.ts';

export function buildQueuedRunRecord(input: {
  launch: LaunchWorkflowRunInput;
  resolved: WorkflowResolvedVersion;
  spec: WorkflowSpec;
  clock: WorkflowClockPort;
}): WorkflowRunRecord {
  const { launch, resolved, spec, clock } = input;
  const now = new Date(clock.nowMs()).toISOString();
  const budget = normalizeBudget(launch.budget ?? spec.budget);
  return {
    id: clock.newId(),
    orgId: launch.orgId,
    definitionId: launch.workflowId,
    versionId: resolved.versionId,
    ...(resolved.workflowName === undefined ? {} : { definitionName: resolved.workflowName }),
    ...(resolved.versionNumber === undefined ? {} : { versionNumber: resolved.versionNumber }),
    currentAmendmentId: null,
    origin: launch.origin,
    ...(launch.originRef === undefined ? {} : { originRef: launch.originRef }),
    initiator: launch.initiator,
    status: 'queued',
    outcome: null,
    inputs: launch.inputs,
    outputs: null,
    verdict: null,
    ...(budget === undefined ? {} : { budget }),
    usage: emptyRunUsage(),
    parentRunId: launch.parentRunId ?? null,
    parentStepPath: launch.parentStepPath ?? null,
    idempotencyKey: launch.idempotencyKey ?? null,
    leaseOwner: null,
    leaseExpiresAt: null,
    leaseEpoch: 0,
    stopReason: null,
    errorCode: null,
    error: null,
    waitingReason: null,
    archivedAt: null,
    createdAt: now,
    startedAt: null,
    settledAt: null,
  };
}

function normalizeBudget(budget: WorkflowBudget | undefined): WorkflowBudget | undefined {
  if (budget === undefined) {
    return undefined;
  }
  return { ...budget, onExhaustion: budget.onExhaustion ?? 'error' };
}
