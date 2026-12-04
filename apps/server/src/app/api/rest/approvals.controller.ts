import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@harnesys/brix';
import type {
  ApprovalPublic,
  CreateApprovalBody,
  DecideApprovalBody,
  DecideApprovalResponse,
  ListApprovalsQuery,
  ListApprovalsResponse,
} from '@harnesys/contracts';
import {
  CreateApprovalBodySchema,
  DecideApprovalBodySchema,
  ListApprovalsQuerySchema,
} from '@harnesys/contracts';
import { DecideApprovalUseCase } from '../../application/approvals/decide-approval.use-case.ts';
import { GetApprovalUseCase } from '../../application/approvals/get-approval.use-case.ts';
import { ListApprovalsUseCase } from '../../application/approvals/list-approvals.use-case.ts';
import { RequestApprovalUseCase } from '../../application/approvals/request-approval.use-case.ts';
import { userActingActor } from '../../application/identity/acting-actor.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@Controller('orgs/:orgId/approvals')
@UseGuards(OrgAccessGuard)
export class ApprovalsController {
  constructor(
    private readonly listApprovals: ListApprovalsUseCase,
    private readonly getApproval: GetApprovalUseCase,
    private readonly requestApproval: RequestApprovalUseCase,
    private readonly decideApproval: DecideApprovalUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Query(ListApprovalsQuerySchema) query: ListApprovalsQuery,
  ): Promise<ListApprovalsResponse> {
    return this.listApprovals.execute({ orgId, query, acting: userActingActor(principal) });
  }

  @Post()
  @HttpCode(201)
  @UseGuards(DeskWriteGuard)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateApprovalBodySchema) body: CreateApprovalBody,
  ): Promise<ApprovalPublic> {
    return this.requestApproval.execute({ orgId, body, principal });
  }

  @Get(':approvalId')
  get(
    @Param('orgId') orgId: string,
    @Param('approvalId') approvalId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ApprovalPublic> {
    return this.getApproval.execute({
      orgId,
      approvalId,
      acting: userActingActor(principal),
    });
  }

  @Post(':approvalId/decide')
  @HttpCode(200)
  decide(
    @Param('orgId') orgId: string,
    @Param('approvalId') approvalId: string,
    @SessionPrincipal() principal: Principal,
    @Body(DecideApprovalBodySchema) body: DecideApprovalBody,
  ): Promise<DecideApprovalResponse> {
    return this.decideApproval.execute({
      orgId,
      approvalId,
      body,
      acting: userActingActor(principal),
    });
  }
}
