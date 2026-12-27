import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  CreatePromptBody,
  ListPromptsQuery,
  ListPromptsResponse,
  Prompt,
  UpdatePromptBody,
} from '@harnesys/contracts';
import {
  CreatePromptBodySchema,
  ListPromptsQuerySchema,
  UpdatePromptBodySchema,
} from '@harnesys/contracts';
import { CreatePromptUseCase } from '../../application/prompts/create-prompt.use-case.ts';
import { DeletePromptUseCase } from '../../application/prompts/delete-prompt.use-case.ts';
import { GetPromptsUseCase } from '../../application/prompts/get-prompts.use-case.ts';
import { UpdatePromptUseCase } from '../../application/prompts/update-prompt.use-case.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { AgentManageGuard } from '../guards/org-capability.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/prompts')
export class PromptsController {
  constructor(
    private readonly getPrompts: GetPromptsUseCase,
    private readonly createPrompt: CreatePromptUseCase,
    private readonly updatePrompt: UpdatePromptUseCase,
    private readonly deletePrompt: DeletePromptUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(ListPromptsQuerySchema) query: ListPromptsQuery,
  ): Promise<ListPromptsResponse> {
    return this.getPrompts.execute({
      orgId,
      ...(query.agentId !== undefined ? { agentId: query.agentId } : {}),
    });
  }

  @UseGuards(AgentManageGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @Body(CreatePromptBodySchema) body: CreatePromptBody,
  ): Promise<Prompt> {
    return this.createPrompt.execute({ orgId, body });
  }

  @UseGuards(AgentManageGuard)
  @Patch(':id')
  update(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @Body(UpdatePromptBodySchema) body: UpdatePromptBody,
  ): Promise<Prompt> {
    return this.updatePrompt.execute({ orgId, id, body });
  }

  @UseGuards(AgentManageGuard)
  @Delete(':id')
  @HttpCode(204)
  async delete(@Param('orgId') orgId: string, @Param('id') id: string): Promise<void> {
    await this.deletePrompt.execute({ orgId, id });
  }
}
