import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  GetSkillProposalResponse,
  ListSkillProposalsQuery,
  ListSkillProposalsResponse,
  RejectSkillProposalBody,
} from '@harnesys/contracts';
import { ListSkillProposalsQuerySchema, RejectSkillProposalBodySchema } from '@harnesys/contracts';
import { ApproveSkillProposalUseCase } from '../../application/skills/approve-skill-proposal.use-case.ts';
import { GetSkillProposalUseCase } from '../../application/skills/get-skill-proposal.use-case.ts';
import { ListSkillProposalsUseCase } from '../../application/skills/list-skill-proposals.use-case.ts';
import { RejectSkillProposalUseCase } from '../../application/skills/reject-skill-proposal.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { AgentManageGuard } from '../guards/org-capability.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/skill-proposals')
export class SkillProposalsController {
  constructor(
    private readonly listProposals: ListSkillProposalsUseCase,
    private readonly getProposal: GetSkillProposalUseCase,
    private readonly approveProposal: ApproveSkillProposalUseCase,
    private readonly rejectProposal: RejectSkillProposalUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(ListSkillProposalsQuerySchema) query: ListSkillProposalsQuery,
  ): Promise<ListSkillProposalsResponse> {
    return this.listProposals.execute({ orgId, query });
  }

  @Get(':id')
  get(@Param('orgId') orgId: string, @Param('id') id: string): Promise<GetSkillProposalResponse> {
    return this.getProposal.execute({ orgId, id });
  }

  @UseGuards(AgentManageGuard)
  @Post(':id/approve')
  @HttpCode(200)
  approve(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<GetSkillProposalResponse> {
    return this.approveProposal.execute({ orgId, id, actor: actorOf(principal) });
  }

  @UseGuards(AgentManageGuard)
  @Post(':id/reject')
  @HttpCode(200)
  reject(
    @Param('orgId') orgId: string,
    @Param('id') id: string,
    @SessionPrincipal() principal: Principal,
    @Body(RejectSkillProposalBodySchema) body: RejectSkillProposalBody,
  ): Promise<GetSkillProposalResponse> {
    return this.rejectProposal.execute({
      orgId,
      id,
      actor: actorOf(principal),
      ...(body.note !== undefined ? { note: body.note } : {}),
    });
  }
}

function actorOf(principal: Principal): string {
  return principal.kind === 'user' ? `user:${principal.userId}` : `node:${principal.nodeId}`;
}
