import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  AgentStepAdmissionDecision,
  AgentStepAdmissionRequest,
} from '../../domain/fleet/agent-step-admission.port.ts';
import {
  isHiddenThreadKind,
  type ThreadRecord,
  WORKFLOW_THREAD_KIND,
} from '../../domain/thread/thread.ts';
import { EMPTY_USAGE, hiddenThreadPolicy } from './agent-step-runner.helpers.ts';
import type {
  WorkflowAgentStepRunnerDeps,
  WorkflowAgentStepStartRequest,
  WorkflowAgentStepState,
} from './agent-step-runner.types.ts';

type QueuedDecision = Extract<AgentStepAdmissionDecision, { kind: 'queued' }>;
type DeniedDecision = Extract<AgentStepAdmissionDecision, { kind: 'denied' }>;

function admissionRequestOf(
  request: WorkflowAgentStepStartRequest,
  agent: AgentRecord,
  threadId: string,
  runId: string,
): AgentStepAdmissionRequest {
  return {
    orgId: request.orgId,
    runId,
    workflowRunId: request.workflowRunId,
    stepPathKey: request.stepPathKey,
    attempt: request.attempt,
    retry: request.attempt > 1,
    agent: {
      id: agent.id,
      name: agent.name,
      config: agent.config,
      budgetUsdDaily: agent.budgetUsdDaily,
    },
    trigger: request.trigger ?? { kind: 'chat', id: threadId },
  };
}

function queuedDetailsOf(decision: QueuedDecision): Record<string, unknown> | undefined {
  const details = {
    ...(decision.scope === undefined ? {} : { scope: decision.scope }),
    ...(decision.limit === undefined ? {} : { limit: decision.limit }),
    ...(decision.usage === undefined ? {} : { usage: decision.usage }),
    ...(decision.position === undefined ? {} : { position: decision.position }),
  };
  return Object.keys(details).length === 0 ? undefined : details;
}

function queuedState(
  decision: QueuedDecision,
  threadId: string,
  runId: string,
): WorkflowAgentStepState {
  const details = queuedDetailsOf(decision);
  return {
    status: 'deferred',
    threadId,
    runId,
    code: 'capacity_queued',
    reason: decision.reason,
    ...(details === undefined ? {} : { details }),
    usage: { ...EMPTY_USAGE },
  };
}

function deniedState(
  decision: DeniedDecision,
  threadId: string,
  runId: string,
): WorkflowAgentStepState {
  return {
    status: 'failed',
    threadId,
    runId,
    error: {
      code: decision.code,
      message: decision.message,
      ...(decision.details === undefined ? {} : { details: decision.details }),
    },
    usage: { ...EMPTY_USAGE },
  };
}

export async function admitAgentStep(
  deps: WorkflowAgentStepRunnerDeps,
  request: WorkflowAgentStepStartRequest,
  agent: AgentRecord,
  threadId: string,
  runId: string,
): Promise<WorkflowAgentStepState | null> {
  const admission = deps.admission;
  if (admission === undefined) {
    return null;
  }
  const decision = await admission.admit(admissionRequestOf(request, agent, threadId, runId));
  if (decision.kind === 'allowed') {
    return null;
  }
  if (decision.kind === 'queued') {
    return queuedState(decision, threadId, runId);
  }
  return deniedState(decision, threadId, runId);
}

export async function ensureWorkflowHiddenThread(
  deps: WorkflowAgentStepRunnerDeps,
  request: WorkflowAgentStepStartRequest,
  agent: AgentRecord,
  threadId: string,
): Promise<ThreadRecord> {
  const existing = await deps.threads.findById(request.orgId, threadId);
  if (existing !== undefined) {
    if (!isHiddenThreadKind(existing.kind)) {
      throw Object.assign(
        new Error(`thread ${threadId} exists but is not a hidden workflow thread`),
        { code: 'workflow_thread_conflict' },
      );
    }
    return existing;
  }
  let actor = await deps.actors.findByRef(request.orgId, 'agent', agent.id);
  if (actor === null) {
    actor = await deps.actors.create({
      orgId: request.orgId,
      kind: 'agent',
      refId: agent.id,
      displayName: agent.name,
      handle: null,
      avatar: null,
      color: null,
      status: 'active',
      listed: true,
    });
  }
  const now = new Date().toISOString();
  const metadata: Record<string, unknown> = {
    hidden: true,
    workflow: {
      runId: request.workflowRunId,
      stepPathKey: request.stepPathKey,
      attempt: request.attempt,
      agentId: agent.id,
      ...(request.skills === undefined || request.skills.length === 0
        ? {}
        : { skills: request.skills }),
      ...(request.trigger === undefined ? {} : { trigger: request.trigger }),
      ...(request.startedByUserId === undefined
        ? {}
        : { startedByUserId: request.startedByUserId }),
    },
    workflowStep: {
      ...(request.capabilities ?? {}),
      ...(request.permissions === undefined ? {} : { permissions: request.permissions }),
    },
    ...(request.modeId === undefined ? {} : { runMode: request.modeId }),
  };
  const created = await deps.threads.insert({
    id: threadId,
    orgId: request.orgId,
    title: `Workflow step ${request.stepPathKey}#${request.attempt}`,
    kind: WORKFLOW_THREAD_KIND,
    visibility: 'members',
    autoReplyAgentId: agent.id,
    policy: hiddenThreadPolicy(),
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata,
    runProfileId: null,
    workspaceRef: request.workspaceRef ?? null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  await deps.members.ensure({
    orgId: request.orgId,
    threadId,
    actorId: actor.id,
    role: 'member',
    joinedAt: now,
  });
  return created;
}
