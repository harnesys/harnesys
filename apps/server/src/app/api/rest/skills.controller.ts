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
  CreateOrgSkillBody,
  CreateOrgSkillResponse,
  DiscoverSkillsBody,
  DiscoverSkillsResponse,
  EffectiveSkillsQuery,
  GetOrgSkillResponse,
  GetOrgSkillVersionResponse,
  InstallSkillsBody,
  InstallSkillsResponse,
  ListEffectiveSkillsResponse,
  ListOrgSkillsResponse,
  ListOrgSkillVersionsResponse,
  OrgSkillDiffQuery,
  OrgSkillDiffResponse,
  RollbackOrgSkillBody,
  UpdateOrgSkillBody,
  UpdateOrgSkillResponse,
} from '@harnesys/contracts';
import {
  CreateOrgSkillBodySchema,
  DiscoverSkillsBodySchema,
  EffectiveSkillsQuerySchema,
  InstallSkillsBodySchema,
  OrgSkillDiffQuerySchema,
  RollbackOrgSkillBodySchema,
  UpdateOrgSkillBodySchema,
} from '@harnesys/contracts';
import { CreateOrgSkillUseCase } from '../../application/skills/create-org-skill.use-case.ts';
import { DeleteOrgSkillUseCase } from '../../application/skills/delete-org-skill.use-case.ts';
import { DiffOrgSkillVersionsUseCase } from '../../application/skills/diff-org-skill-versions.use-case.ts';
import { DiscoverRepoSkillsUseCase } from '../../application/skills/discover-repo-skills.use-case.ts';
import { GetEffectiveSkillsUseCase } from '../../application/skills/get-effective-skills.use-case.ts';
import { GetOrgSkillUseCase } from '../../application/skills/get-org-skill.use-case.ts';
import { GetOrgSkillVersionUseCase } from '../../application/skills/get-org-skill-version.use-case.ts';
import { InstallRepoSkillsUseCase } from '../../application/skills/install-repo-skills.use-case.ts';
import { ListOrgSkillVersionsUseCase } from '../../application/skills/list-org-skill-versions.use-case.ts';
import { ListOrgSkillsUseCase } from '../../application/skills/list-org-skills.use-case.ts';
import { ReloadOrgSkillsUseCase } from '../../application/skills/reload-org-skills.use-case.ts';
import { RollbackOrgSkillUseCase } from '../../application/skills/rollback-org-skill.use-case.ts';
import type { UpdateInstalledSkillResponse } from '../../application/skills/update-installed-skill.use-case.ts';
import { UpdateInstalledSkillUseCase } from '../../application/skills/update-installed-skill.use-case.ts';
import { UpdateOrgSkillUseCase } from '../../application/skills/update-org-skill.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SkillValidationException } from '../../domain/skills/skills.error.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { AgentManageGuard } from '../guards/org-capability.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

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
    private readonly getSkill: GetOrgSkillUseCase,
    private readonly updateOrgSkill: UpdateOrgSkillUseCase,
    private readonly listVersions: ListOrgSkillVersionsUseCase,
    private readonly getVersion: GetOrgSkillVersionUseCase,
    private readonly rollback: RollbackOrgSkillUseCase,
    private readonly diffVersions: DiffOrgSkillVersionsUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListOrgSkillsResponse> {
    return this.listSkills.execute({
      orgId,
      ...(principal.kind === 'user' ? { userId: principal.userId } : {}),
    });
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
    @SessionPrincipal() principal: Principal,
    @Body(CreateOrgSkillBodySchema) body: CreateOrgSkillBody,
  ): Promise<CreateOrgSkillResponse> {
    return this.createSkill.execute({ orgId, body, actor: actorOf(principal) });
  }

  @Get(':name')
  detail(@Param('orgId') orgId: string, @Param('name') name: string): Promise<GetOrgSkillResponse> {
    return this.getSkill.execute({ orgId, name });
  }

  @UseGuards(AgentManageGuard)
  @Patch(':name')
  updateOrg(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateOrgSkillBodySchema) body: UpdateOrgSkillBody,
  ): Promise<UpdateOrgSkillResponse> {
    return this.updateOrgSkill.execute({ orgId, name, body, actor: actorOf(principal) });
  }

  @Get(':name/versions')
  versions(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
  ): Promise<ListOrgSkillVersionsResponse> {
    return this.listVersions.execute({ orgId, name });
  }

  @Get(':name/versions/:version')
  version(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @Param('version') version: string,
  ): Promise<GetOrgSkillVersionResponse> {
    return this.getVersion.execute({ orgId, name, version: parseVersion(version) });
  }

  @UseGuards(AgentManageGuard)
  @Post(':name/rollback')
  @HttpCode(200)
  rollbackSkill(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @SessionPrincipal() principal: Principal,
    @Body(RollbackOrgSkillBodySchema) body: RollbackOrgSkillBody,
  ): Promise<UpdateOrgSkillResponse> {
    return this.rollback.execute({ orgId, name, body, actor: actorOf(principal) });
  }

  @Get(':name/diff')
  diff(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @Query(OrgSkillDiffQuerySchema) query: OrgSkillDiffQuery,
  ): Promise<OrgSkillDiffResponse> {
    return this.diffVersions.execute({ orgId, name, from: query.from, to: query.to });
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

function actorOf(principal: Principal): string {
  return principal.kind === 'user' ? `user:${principal.userId}` : `node:${principal.nodeId}`;
}

function parseVersion(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new SkillValidationException(`invalid skill version: ${value}`);
  }
  return parsed;
}
