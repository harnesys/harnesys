import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import type { CreateTeamBody, CreateTeamResponse } from '@harnesys/contracts';
import { CreateTeamBodySchema } from '@harnesys/contracts';
import { CreateTeamFromPresetUseCase } from '../../application/teams/create-team-from-preset.use-case.ts';
import { principalUserId } from '../../application/threads/run-attribution.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs/:orgId/teams')
@UseGuards(OrgAccessGuard, DeskWriteGuard)
export class TeamsController {
  constructor(private readonly createTeam: CreateTeamFromPresetUseCase) {}

  @Post()
  @HttpCode(201)
  async create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateTeamBodySchema) body: CreateTeamBody,
  ): Promise<CreateTeamResponse> {
    return this.createTeam.execute({
      orgId,
      actorUserId: principalUserId(principal),
      principal,
      body,
    });
  }
}
