import { Injectable } from '@harnesys/brix';
import type { ListPromptsResponse, Prompt } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { OrgPromptsPort } from '../../domain/prompts/org-prompts.port.ts';
import { requireAgent } from '../agents/agent.helpers.ts';
import { buildPluginPrompts } from './plugin-prompts.ts';
import { toCustomPromptPublic } from './prompt-public.ts';

export interface GetPromptsRequest {
  orgId: string;
  agentId?: string;
}

@Injectable()
export class GetPromptsUseCase {
  constructor(
    private readonly prompts: OrgPromptsPort,
    private readonly pluginRuntime: PluginRuntimePort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: GetPromptsRequest): Promise<ListPromptsResponse> {
    const agent =
      request.agentId !== undefined
        ? await requireAgent(this.agents, request.orgId, request.agentId)
        : undefined;
    const records = await this.prompts.list(request.orgId);
    const custom: Prompt[] = records
      .filter((record) => {
        if (record.scope.kind === 'org') {
          return true;
        }
        return agent !== undefined && record.scope.agentIds.includes(agent.id);
      })
      .map(toCustomPromptPublic);
    const plugin: Prompt[] = agent
      ? buildPluginPrompts(
          (await this.pluginRuntime.bundle(request.orgId)).entries,
          agent.enabledPlugins,
        )
      : [];
    return {
      prompts: [...custom, ...plugin].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
}
