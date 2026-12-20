import type { PlacementTrigger } from './pending-placement.ts';
import type { RunCapacityScope } from './run-capacity.ts';

export interface AgentStepAdmissionAgent {
  id: string;
  name: string;
  config: Record<string, unknown>;
  budgetUsdDaily?: number | null;
}

export interface AgentStepAdmissionRequest {
  orgId: string;
  /** Run id the workflow step attempt will use (same id as the root run). */
  runId: string;
  workflowRunId?: string;
  stepPathKey: string;
  attempt: number;
  retry: boolean;
  agent: AgentStepAdmissionAgent;
  trigger: PlacementTrigger;
  /** Optional explicit limits from the workflow definition / org policy. */
  orgDailyBudgetUsd?: number | null;
  agentDailyBudgetUsd?: number | null;
  timezone?: string;
  extraScopes?: readonly RunCapacityScope[];
}

export type AgentStepAdmissionDecision =
  | { kind: 'allowed' }
  | {
      kind: 'queued';
      reason: string;
      scope?: string;
      limit?: number;
      usage?: number;
      position?: number;
    }
  | {
      kind: 'denied';
      code: 'org_daily_budget_exceeded' | 'agent_daily_budget_exceeded';
      message: string;
      details?: Record<string, unknown>;
    };

export abstract class AgentStepAdmissionPort {
  abstract admit(input: AgentStepAdmissionRequest): Promise<AgentStepAdmissionDecision>;
}
