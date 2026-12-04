import { statSync } from 'node:fs';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';

export interface AgentDeps {
  orgId: string;
  agents: AgentRegistryPort;
}

export async function requireAgent(deps: AgentDeps, agentId: string): Promise<AgentRecord> {
  const agent = await deps.agents.findById(deps.orgId, agentId);
  if (!agent) {
    throw new ThreadValidationException('agent not found for thread');
  }
  return agent;
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
