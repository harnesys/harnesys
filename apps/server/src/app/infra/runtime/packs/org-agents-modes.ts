import type { CapabilityScope } from 'harnesys';
import { resolveAgentTarget } from '../../../application/agents/agent-change-input.ts';
import { runModeOf } from '../../../application/threads/thread.helpers.ts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { modesFromConfig } from '../agent-definition.mapper.ts';
import { resolveModeSource } from '../mode-source.ts';

export async function listAgentLocalModes(
  agents: AgentRegistryPort,
  threads: ThreadRepositoryPort | undefined,
  scope: CapabilityScope,
  agentId: string,
) {
  const agent = await resolveAgentTarget(agents, scope.orgId, agentId);
  return {
    modes: modesFromConfig(agent.config),
    modeId: agent.defaultModeId,
    // The 'run' layer exists only in the runtime composition (options.mode); this seam resolves thread and agent layers.
    active: resolveModeSource({
      threadMode: await threadRunModeOf(threads, scope),
      agentDefaultModeId: agent.defaultModeId,
    }),
  };
}

async function threadRunModeOf(
  threads: ThreadRepositoryPort | undefined,
  scope: CapabilityScope,
): Promise<string | null> {
  if (threads === undefined) {
    return null;
  }
  const thread = await threads.findById(scope.orgId, scope.threadId);
  return thread === undefined ? null : (runModeOf(thread) ?? null);
}
