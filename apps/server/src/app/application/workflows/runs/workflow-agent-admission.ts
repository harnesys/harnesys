import type { AgentNode } from '@harnesys/contracts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type {
  AgentStepAdmissionPort,
  AgentStepAdmissionRequest,
} from '../../../domain/fleet/agent-step-admission.port.ts';
import type { PlacementTrigger } from '../../../domain/fleet/pending-placement.ts';
import type { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import { checkNodeBudget, nodeBudgetUsageOf } from './workflow-node-budget.ts';
import type {
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';

export interface AgentHandlerDeps {
  agents: AgentRegistryPort;
  admission?: AgentStepAdmissionPort;
  stepRunner: WorkflowAgentStepPort;
  workspaces?: WorkflowWorkspaceResolverPort;
}

function triggerOf(session: WorkflowExecutionSession): PlacementTrigger {
  const run = session.run;
  if (run.origin === 'issue' || run.origin === 'board_rule') {
    return { kind: 'issue', id: run.originRef?.issueId ?? run.id };
  }
  if (run.origin === 'schedule') {
    return { kind: 'schedule', id: run.originRef?.scheduleId ?? run.id };
  }
  if (run.origin === 'webhook') {
    return { kind: 'webhook', id: run.originRef?.webhookId ?? run.id };
  }
  return { kind: 'chat', id: run.id };
}

function waitingCapacity(input: {
  scope: 'workflow_run_agents' | 'workflow_org_agents';
  limit: number;
  usage: number;
  position: number;
  reason: string;
}): PreAttemptDecline {
  return {
    kind: 'waiting',
    status: 'waiting_capacity',
    reason: input.reason,
    details: {
      scope: input.scope,
      limit: input.limit,
      usage: input.usage,
      position: input.position,
      setting: 'workflowAgentConcurrency',
    },
  };
}

function runCapacityOutcome(inRun: number, limit: number): PreAttemptDecline {
  return waitingCapacity({
    scope: 'workflow_run_agents',
    limit,
    usage: inRun,
    position: 1,
    reason: `queued: ${inRun} of ${limit} workflow agent steps busy in this run, position 1 in the waiting queue`,
  });
}

function orgCapacityOutcome(orgActive: number, limit: number): PreAttemptDecline {
  const position = Math.max(1, orgActive - limit + 1);
  return waitingCapacity({
    scope: 'workflow_org_agents',
    limit,
    usage: orgActive,
    position,
    reason: `queued: ${orgActive} of ${limit} workflow agent steps busy in org pool, position ${position} in the waiting queue`,
  });
}

function queuedAdmissionOutcome(decision: {
  reason: string;
  scope?: string;
  limit?: number;
  usage?: number;
  position?: number;
}): PreAttemptDecline {
  return {
    kind: 'waiting',
    status: 'waiting_capacity',
    reason: decision.reason,
    details: {
      ...(decision.scope === undefined ? {} : { scope: decision.scope }),
      ...(decision.limit === undefined ? {} : { limit: decision.limit }),
      ...(decision.usage === undefined ? {} : { usage: decision.usage }),
      ...(decision.position === undefined ? {} : { position: decision.position }),
    },
  };
}

async function admissionOutcome(input: {
  session: WorkflowExecutionSession;
  node: AgentNode;
  pathKey: string;
  attempt: number;
  agent: AgentRecord;
  admission: AgentStepAdmissionPort;
}): Promise<PreAttemptDecline | PreAttemptFailure | undefined> {
  const request: AgentStepAdmissionRequest = {
    orgId: input.session.run.orgId,
    runId: `${input.session.run.id}:${input.pathKey}:${input.attempt}`,
    workflowRunId: input.session.run.id,
    stepPathKey: input.pathKey,
    attempt: input.attempt,
    retry: input.attempt > 1,
    agent: {
      id: input.agent.id,
      name: input.agent.name,
      config: input.agent.config,
      budgetUsdDaily: input.agent.budgetUsdDaily,
    },
    trigger: triggerOf(input.session),
  };
  const decision = await input.admission.admit(request);
  if (decision.kind === 'queued') {
    return queuedAdmissionOutcome(decision);
  }
  if (decision.kind === 'denied') {
    return {
      kind: 'failed',
      error: {
        code: 'policy_denied',
        message: decision.message,
        nodeId: input.node.id,
        pathKey: input.pathKey,
        details: { admissionCode: decision.code, ...(decision.details ?? {}) },
      },
      stopReason: 'policy-denied',
    };
  }
  return undefined;
}

export async function agentPreAttempt(input: {
  session: WorkflowExecutionSession;
  node: AgentNode;
  pathKey: string;
  attempt: number;
  deps: AgentHandlerDeps;
}): Promise<PreAttemptResult | PreAttemptDecline | PreAttemptFailure> {
  const { session, node, pathKey, deps } = input;
  if (node.budget !== undefined) {
    const usage = await nodeBudgetUsageOf(session, node.id);
    const blocked = checkNodeBudget({
      nodeId: node.id,
      budget: node.budget,
      usage,
      phase: 'before',
      nowMs: session.nowMs(),
    });
    if (blocked !== undefined) {
      return {
        kind: 'failed',
        error: {
          ...blocked.error,
          nodeId: node.id,
          pathKey,
        },
        stopReason: blocked.stopReason,
      };
    }
  }
  const limit = session.settings.workflowAgentConcurrency;
  const inRun = await session.countActiveAgentStepsInRun();
  if (inRun >= limit) {
    return runCapacityOutcome(inRun, limit);
  }
  const orgActive = await session.countOrgActiveAgentAttempts();
  if (orgActive >= limit) {
    return orgCapacityOutcome(orgActive, limit);
  }
  const agent = await deps.agents.findById(session.run.orgId, node.agentId);
  if (agent === undefined) {
    return {
      kind: 'failed',
      error: {
        code: 'agent_not_found',
        message: `agent not found: ${node.agentId}`,
        nodeId: node.id,
        pathKey,
        details: { agentId: node.agentId },
      },
      stopReason: 'step-error',
    };
  }
  if (deps.admission !== undefined) {
    const outcome = await admissionOutcome({
      session,
      node,
      pathKey,
      attempt: input.attempt,
      agent,
      admission: deps.admission,
    });
    if (outcome !== undefined) {
      return outcome;
    }
  }
  return { kind: 'ok' };
}
