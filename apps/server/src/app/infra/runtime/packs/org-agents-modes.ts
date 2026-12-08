import type { CapabilityScope } from 'harnesys';
import { resolveAgentTarget } from '../../../application/agents/agent-change-input.ts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { modesFromConfig } from '../agent-definition.mapper.ts';

export async function listAgentLocalModes(
  agents: AgentRegistryPort,
  scope: CapabilityScope,
  agentId: string,
) {
  const agent = await resolveAgentTarget(agents, scope.orgId, agentId);
  return { modes: modesFromConfig(agent.config), modeId: agent.defaultModeId };
}
