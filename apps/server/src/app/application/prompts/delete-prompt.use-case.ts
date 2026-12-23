import { Injectable } from '@harnesys/brix';
import { OrgPromptsPort } from '../../domain/prompts/org-prompts.port.ts';
import { PromptNotFoundException } from '../../domain/prompts/prompt.error.ts';

export interface DeletePromptRequest {
  orgId: string;
  id: string;
}

@Injectable()
export class DeletePromptUseCase {
  constructor(private readonly prompts: OrgPromptsPort) {}

  async execute(request: DeletePromptRequest): Promise<void> {
    const current = await this.prompts.findById(request.orgId, request.id);
    if (current === undefined) {
      throw new PromptNotFoundException(request.id);
    }
    await this.prompts.delete(request.orgId, request.id);
  }
}
