import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@harnesys/brix';
import type {
  AgentCapabilitiesView,
  AgentPresetBody,
  AgentPublic,
  CreateAgentBody,
  CreateAgentFromPresetBody,
  ListAgentsResponse,
  UpdateAgentBody,
} from '@harnesys/contracts';
import {
  CreateAgentBodySchema,
  CreateAgentFromPresetBodySchema,
  UpdateAgentBodySchema,
} from '@harnesys/contracts';
import { CreateAgentUseCase } from '../../application/agents/create-agent.use-case.ts';
import { CreateAgentFromPresetUseCase } from '../../application/agents/create-agent-from-preset.use-case.ts';
import { DeleteAgentUseCase } from '../../application/agents/delete-agent.use-case.ts';
import { ExportAgentBundleUseCase } from '../../application/agents/export-agent-bundle.use-case.ts';
import { GetAgentUseCase } from '../../application/agents/get-agent.use-case.ts';
import type { AgentDeletionImpactView } from '../../application/agents/get-agent-deletion-impact.use-case.ts';
import { GetAgentDeletionImpactUseCase } from '../../application/agents/get-agent-deletion-impact.use-case.ts';
import { ListAgentsUseCase } from '../../application/agents/list-agents.use-case.ts';
import { UpdateAgentUseCase } from '../../application/agents/update-agent.use-case.ts';
import { ListAgentCapabilitiesUseCase } from '../../application/capabilities/list-agent-capabilities.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs/:orgId/agents')
@UseGuards(OrgAccessGuard, DeskReadGuard)
export class AgentsController {
  constructor(
    private readonly listAgents: ListAgentsUseCase,
    private readonly getAgent: GetAgentUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly updateAgent: UpdateAgentUseCase,
    private readonly deleteAgent: DeleteAgentUseCase,
    private readonly agentDeletionImpact: GetAgentDeletionImpactUseCase,
    private readonly createFromPreset: CreateAgentFromPresetUseCase,
    private readonly exportPreset: ExportAgentBundleUseCase,
    private readonly listCapabilities: ListAgentCapabilitiesUseCase,
  ) {}

  @Get()
  list(@Param('orgId') orgId: string): Promise<ListAgentsResponse> {
    return this.listAgents.execute({ orgId });
  }

  @Get(':agentId')
  get(@Param('orgId') orgId: string, @Param('agentId') agentId: string): Promise<AgentPublic> {
    return this.getAgent.execute({ orgId, agentId });
  }

  @Get(':agentId/preset')
  agentPreset(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
  ): Promise<AgentPresetBody> {
    return this.exportPreset.execute({ orgId, agentId });
  }

  @Get(':agentId/capabilities')
  capabilities(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
  ): Promise<AgentCapabilitiesView> {
    return this.listCapabilities.execute({ orgId, agentId });
  }

  @Post()
  @HttpCode(201)
  @UseGuards(DeskWriteGuard)
  async create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateAgentBodySchema) body: CreateAgentBody,
  ): Promise<AgentPublic> {
    return this.createAgent.execute({ orgId, principal, body, ownerActorId: body.ownerActorId });
  }

  @Post('from-preset')
  @HttpCode(201)
  @UseGuards(DeskWriteGuard)
  async fromPreset(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateAgentFromPresetBodySchema) body: CreateAgentFromPresetBody,
  ): Promise<AgentPublic> {
    return this.createFromPreset.execute({ orgId, principal, body });
  }

  @Patch(':agentId')
  @UseGuards(DeskWriteGuard)
  async update(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateAgentBodySchema) body: UpdateAgentBody,
  ): Promise<AgentPublic> {
    return this.updateAgent.execute({ orgId, agentId, body, principal });
  }

  @Get(':agentId/deletion-impact')
  deletionImpact(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<AgentDeletionImpactView> {
    return this.agentDeletionImpact.execute({ orgId, agentId, principal });
  }

  @Delete(':agentId')
  @HttpCode(204)
  @UseGuards(DeskWriteGuard)
  remove(
    @Param('orgId') orgId: string,
    @Param('agentId') agentId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    return this.deleteAgent.execute({ orgId, agentId, principal });
  }
}
