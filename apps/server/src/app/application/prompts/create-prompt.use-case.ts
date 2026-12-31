import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { CreatePromptBody, Prompt } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgPromptsPort } from '../../domain/prompts/org-prompts.port.ts';
import { toCustomPromptPublic } from './prompt-public.ts';
import { validatePromptScope } from './prompt-scope.ts';

export interface CreatePromptRequest {
  orgId: string;
  body: CreatePromptBody;
}

@Injectable()
export class CreatePromptUseCase {
  constructor(
    private readonly prompts: OrgPromptsPort,
    private readonly agents: AgentRegistryPort,
  ) {}

  async execute(request: CreatePromptRequest): Promise<Prompt> {
    const scope = await validatePromptScope(this.agents, request.orgId, request.body.scope);
    const now = new Date().toISOString();
    const record = await this.prompts.insert({
      orgId: request.orgId,
      id: randomUUID(),
      name: request.body.name,
      description: request.body.description,
      scope,
      skills: request.body.skills,
      createdAt: now,
      updatedAt: now,
    });
    return toCustomPromptPublic(record);
  }
}
