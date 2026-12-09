import type { CapabilityScope } from 'harnesys';
import { resolveAgentTarget } from '../../../application/agents/agent-change-input.ts';
import { runModeOf } from '../../../application/threads/thread.helpers.ts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { modesFromConfig } from '../agent-definition.mapper.ts';
import { type ModeExistence, resolveActiveModeSource } from '../mode-source.ts';

export interface OrgAgentModesDeps {
  agents: AgentRegistryPort;
  threads?: ThreadRepositoryPort;
  presets?: ModePresetRegistryPort;
}

/** What the thread layer is known to bind; `known: false` means it cannot be read at all. */
type ThreadModeLayer = { known: false } | { known: true; modeId: string | null };

export async function listAgentLocalModes(
  deps: OrgAgentModesDeps,
  scope: CapabilityScope,
  agentId: string,
) {
  const agent = await resolveAgentTarget(deps.agents, scope.orgId, agentId);
  const modes = modesFromConfig(agent.config);
  const thread = await threadModeOf(deps.threads, scope);
  if (!thread.known) {
    return { modes, modeId: agent.defaultModeId };
  }
  const exists = await modeExistenceOf(
    deps.presets,
    scope.orgId,
    new Set(modes.map((mode) => mode.id)),
    [thread.modeId, agent.defaultModeId],
  );
  const active = resolveActiveModeSource(
    { threadMode: thread.modeId, agentDefaultModeId: agent.defaultModeId },
    exists,
  );
  return {
    modes,
    modeId: agent.defaultModeId,
    ...(active === undefined ? {} : { active }),
  };
}

async function threadModeOf(
  threads: ThreadRepositoryPort | undefined,
  scope: CapabilityScope,
): Promise<ThreadModeLayer> {
  if (threads === undefined) {
    return { known: false };
  }
  const thread = await threads.findById(scope.orgId, scope.threadId);
  if (thread === undefined) {
    return { known: false };
  }
  return { known: true, modeId: runModeOf(thread) ?? null };
}

async function modeExistenceOf(
  presets: ModePresetRegistryPort | undefined,
  orgId: string,
  localIds: ReadonlySet<string>,
  candidates: Array<string | null>,
): Promise<ModeExistence> {
  const checked = new Map<string, boolean>();
  if (presets !== undefined) {
    for (const candidate of candidates) {
      if (candidate === null || localIds.has(candidate) || checked.has(candidate)) {
        continue;
      }
      checked.set(candidate, (await presets.findById(orgId, candidate)) !== undefined);
    }
  }
  return (modeId) => (localIds.has(modeId) ? true : checked.get(modeId));
}
