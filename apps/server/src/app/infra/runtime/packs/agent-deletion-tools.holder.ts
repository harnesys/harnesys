import type { AgentDeletionService } from '../../../application/agents/agent-deletion.service.ts';
import { AgentConflictException } from '../../../domain/agent/agent.error.ts';

let current: AgentDeletionService | undefined;

const AGENT_DELETION_UNAVAILABLE_REASON =
  'agent deletion service is not wired; start the API runtime with the agent deletion module loaded and retry';

export class AgentDeletionUnavailableError extends AgentConflictException {
  constructor() {
    super(AGENT_DELETION_UNAVAILABLE_REASON);
    this.name = 'AgentDeletionUnavailableError';
  }
}

export function setAgentDeletionService(service: AgentDeletionService | undefined): void {
  current = service;
}

export function agentDeletionService(): AgentDeletionService | undefined {
  return current;
}
