import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@harnesys/brix';
import type {
  CreateOrgSkillBody,
  CreateOrgSkillResponse,
  GetOrgSkillResponse,
  ListOrgSkillsResponse,
  UpdateOrgSkillBody,
  UpdateOrgSkillResponse,
} from '@harnesys/contracts';
import { CreateOrgSkillBodySchema, UpdateOrgSkillBodySchema } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { PersonalSkillsPort } from '../../domain/skills/personal-skills.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

/**
 * Personal skills belong to one signed-in user and are visible only in their
 * runs; this surface manages the caller's own skills and never org ones.
 */
@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/me/skills')
export class PersonalSkillsController {
  constructor(private readonly skills: PersonalSkillsPort) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): ListOrgSkillsResponse {
    const userId = userIdOf(principal);
    return { skills: this.skills.list(orgId, userId) };
  }

  @Get(':name')
  detail(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @SessionPrincipal() principal: Principal,
  ): GetOrgSkillResponse {
    const userId = userIdOf(principal);
    const detail = this.skills.detail(orgId, userId, name);
    if (detail === null) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    return detail;
  }

  @UseGuards(DeskWriteGuard)
  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateOrgSkillBodySchema) body: CreateOrgSkillBody,
  ): CreateOrgSkillResponse {
    const userId = userIdOf(principal);
    const skill = this.skills.create(orgId, userId, body, { actor: `user:${userId}` });
    return { skill };
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':name')
  update(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateOrgSkillBodySchema) body: UpdateOrgSkillBody,
  ): UpdateOrgSkillResponse {
    const userId = userIdOf(principal);
    const updated = this.skills.update(orgId, userId, name, body, {
      actor: `user:${userId}`,
      source: 'manual',
    });
    const detail = this.skills.detail(orgId, userId, name);
    if (detail === null) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    return { ...detail, skill: updated.skill, version: updated.version };
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':name')
  @HttpCode(204)
  remove(
    @Param('orgId') orgId: string,
    @Param('name') name: string,
    @SessionPrincipal() principal: Principal,
  ): void {
    this.skills.remove(orgId, userIdOf(principal), name);
  }
}

function userIdOf(principal: Principal): string {
  if (principal.kind !== 'user') {
    throw new ForbiddenException('personal skills require a signed-in user');
  }
  return principal.userId;
}
