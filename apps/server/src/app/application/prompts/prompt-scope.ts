import type { PromptScope } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { PromptValidationException } from '../../domain/prompts/prompt.error.ts';

export async function validatePromptScope(
  agents: AgentRegistryPort,
  orgId: string,
  scope: PromptScope,
): Promise<PromptScope> {
  if (scope.kind === 'org') {
    return { kind: 'org' };
  }
  const agentIds = [
    ...new Set(scope.agentIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  ];
  if (agentIds.length === 0) {
    throw new PromptValidationException('prompt scope requires at least one agent');
  }
  for (const agentId of agentIds) {
    if ((await agents.findById(orgId, agentId)) === undefined) {
      throw new PromptValidationException(`prompt scope references unknown agent: ${agentId}`);
    }
  }
  return { kind: 'agents', agentIds };
}
