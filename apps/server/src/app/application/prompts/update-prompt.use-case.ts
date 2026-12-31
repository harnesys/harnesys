import { Injectable } from '@harnesys/brix';
import type { Prompt, UpdatePromptBody } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgPromptsPort } from '../../domain/prompts/org-prompts.port.ts';
import { PromptNotFoundException } from '../../domain/prompts/prompt.error.ts';
import type { PromptPatch } from '../../domain/prompts/prompt.ts';
import { toCustomPromptPublic } from './prompt-public.ts';
import { validatePromptScope } from './prompt-scope.ts';

export interface UpdatePromptRequest {
  orgId: string;
  id: string;
  body: UpdatePromptBody;
}

@Injectable()
export class UpdatePromptUseCase {
  constructor(
    private readonly prompts: OrgPromptsPort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: UpdatePromptRequest): Promise<Prompt> {
    const current = await this.prompts.findById(request.orgId, request.id);
    if (current === undefined) {
      throw new PromptNotFoundException(request.id);
    }
    const patch: PromptPatch = { updatedAt: new Date().toISOString() };
    if (request.body.name !== undefined) {
      patch.name = request.body.name;
    }
    if (request.body.description !== undefined) {
      patch.description = request.body.description;
    }
    if (request.body.scope !== undefined) {
      patch.scope = await validatePromptScope(this.agents, request.orgId, request.body.scope);
    }
    if (request.body.skills !== undefined) {
      patch.skills = request.body.skills;
    }
    return toCustomPromptPublic(await this.prompts.update(request.orgId, request.id, patch));
  }
}
