import type { AgentNode } from '@harnesys/contracts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type {
  AgentStepAdmissionPort,
  AgentStepAdmissionRequest,
} from '../../../domain/fleet/agent-step-admission.port.ts';
import type { PlacementTrigger } from '../../../domain/fleet/pending-placement.ts';
import type { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type {
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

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

export async function agentPreAttempt(input: {
  session: WorkflowExecutionSession;
  node: AgentNode;
  pathKey: string;
  attempt: number;
  deps: AgentHandlerDeps;
}): Promise<PreAttemptResult | PreAttemptDecline | PreAttemptFailure> {
  const { session, node, pathKey, deps } = input;
  const limit = session.settings.workflowAgentConcurrency;
  const inRun = await session.countActiveAgentStepsInRun();
  if (inRun >= limit) {
    return {
      kind: 'waiting',
      status: 'waiting_capacity',
      reason: `queued: ${inRun} of ${limit} workflow agent steps busy in this run, position 1 in the waiting queue`,
      details: {
        scope: 'workflow_run_agents',
        limit,
        usage: inRun,
        position: 1,
        setting: 'workflowAgentConcurrency',
      },
    };
  }
  const orgActive = await session.countOrgActiveAgentAttempts();
  if (orgActive >= limit) {
    return {
      kind: 'waiting',
      status: 'waiting_capacity',
      reason: `queued: ${orgActive} of ${limit} workflow agent steps busy in org pool, position ${Math.max(1, orgActive - limit + 1)} in the waiting queue`,
      details: {
        scope: 'workflow_org_agents',
        limit,
        usage: orgActive,
        position: Math.max(1, orgActive - limit + 1),
        setting: 'workflowAgentConcurrency',
      },
    };
  }
  const agent = await deps.agents.findById(session.run.orgId, node.agentId);
  if (agent === undefined) {
    return {
      kind: 'failed',
      error: {
        code: 'agent_failed',
        message: `agent not found: ${node.agentId}`,
        nodeId: node.id,
        pathKey,
        details: { agentId: node.agentId },
      },
      stopReason: 'step-error',
    };
  }
  if (deps.admission !== undefined) {
    const request: AgentStepAdmissionRequest = {
      orgId: session.run.orgId,
      runId: `${session.run.id}:${pathKey}:${input.attempt}`,
      workflowRunId: session.run.id,
      stepPathKey: pathKey,
      attempt: input.attempt,
      retry: input.attempt > 1,
      agent: {
        id: agent.id,
        name: agent.name,
        config: agent.config,
        budgetUsdDaily: agent.budgetUsdDaily,
      },
      trigger: triggerOf(session),
    };
    const decision = await deps.admission.admit(request);
    if (decision.kind === 'queued') {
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
    if (decision.kind === 'denied') {
      return {
        kind: 'failed',
        error: {
          code: 'policy_denied',
          message: decision.message,
          nodeId: node.id,
          pathKey,
          details: { admissionCode: decision.code, ...(decision.details ?? {}) },
        },
        stopReason: 'policy-denied',
      };
    }
  }
  return { kind: 'ok' };
}
