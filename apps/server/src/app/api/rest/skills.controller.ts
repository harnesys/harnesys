import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  CreateOrgSkillBody,
  CreateOrgSkillResponse,
  DiscoverSkillsBody,
  DiscoverSkillsResponse,
  EffectiveSkillsQuery,
  InstallSkillsBody,
  InstallSkillsResponse,
  ListEffectiveSkillsResponse,
  ListOrgSkillsResponse,
} from '@harnesys/contracts';
import {
  CreateOrgSkillBodySchema,
  DiscoverSkillsBodySchema,
  EffectiveSkillsQuerySchema,
  InstallSkillsBodySchema,
} from '@harnesys/contracts';
import { CreateOrgSkillUseCase } from '../../application/skills/create-org-skill.use-case.ts';
import { DeleteOrgSkillUseCase } from '../../application/skills/delete-org-skill.use-case.ts';
import { DiscoverRepoSkillsUseCase } from '../../application/skills/discover-repo-skills.use-case.ts';
import { GetEffectiveSkillsUseCase } from '../../application/skills/get-effective-skills.use-case.ts';
import { InstallRepoSkillsUseCase } from '../../application/skills/install-repo-skills.use-case.ts';
import { ListOrgSkillsUseCase } from '../../application/skills/list-org-skills.use-case.ts';
import { ReloadOrgSkillsUseCase } from '../../application/skills/reload-org-skills.use-case.ts';
import type { UpdateInstalledSkillResponse } from '../../application/skills/update-installed-skill.use-case.ts';
import { UpdateInstalledSkillUseCase } from '../../application/skills/update-installed-skill.use-case.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { AgentManageGuard } from '../guards/org-capability.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/skills')
export class SkillsController {
  constructor(
    private readonly listSkills: ListOrgSkillsUseCase,
    private readonly effectiveSkills: GetEffectiveSkillsUseCase,
    private readonly createSkill: CreateOrgSkillUseCase,
    private readonly reloadSkills: ReloadOrgSkillsUseCase,
    private readonly deleteSkill: DeleteOrgSkillUseCase,
    private readonly discoverSkills: DiscoverRepoSkillsUseCase,
    private readonly installSkills: InstallRepoSkillsUseCase,
    private readonly updateSkill: UpdateInstalledSkillUseCase,
  ) {}

  @Get()
  list(@Param('orgId') orgId: string): Promise<ListOrgSkillsResponse> {
    return this.listSkills.execute({ orgId });
  }

  @Get('effective')
  effective(
    @Param('orgId') orgId: string,
    @Query(EffectiveSkillsQuerySchema) query: EffectiveSkillsQuery,
  ): Promise<ListEffectiveSkillsResponse> {
    return this.effectiveSkills.execute({ orgId, agentId: query.agentId });
  }

  @UseGuards(AgentManageGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @Body(CreateOrgSkillBodySchema) body: CreateOrgSkillBody,
  ): Promise<CreateOrgSkillResponse> {
    return this.createSkill.execute({ orgId, body });
  }

  @UseGuards(AgentManageGuard)
  @Post('reload')
  reload(@Param('orgId') orgId: string): Promise<ListOrgSkillsResponse> {
    return this.reloadSkills.execute({ orgId });
  }

  @UseGuards(AgentManageGuard)
  @Delete(':name')
  @HttpCode(204)
  async delete(@Param('orgId') orgId: string, @Param('name') name: string): Promise<void> {
    await this.deleteSkill.execute({ orgId, name });
  }

  @UseGuards(AgentManageGuard)
  @Post('discover')
  @HttpCode(200)
  discover(
    @Param('orgId') orgId: string,
    @Body(DiscoverSkillsBodySchema) body: DiscoverSkillsBody,
  ): Promise<DiscoverSkillsResponse> {
    return this.discoverSkills.execute({ orgId, body });
  }

  @UseGuards(AgentManageGuard)
  @Post('install')
  @HttpCode(201)
  install(
    @Param('orgId') orgId: string,
    @Body(InstallSkillsBodySchema) body: InstallSkillsBody,
  ): Promise<InstallSkillsResponse> {
    return this.installSkills.execute({ orgId, body });
  }

  @UseGuards(AgentManageGuard)
  @Post(':name/update')
  @HttpCode(200)
  update(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
  ): Promise<UpdateInstalledSkillResponse> {
    return this.updateSkill.execute({ orgId, name });
  }
}
