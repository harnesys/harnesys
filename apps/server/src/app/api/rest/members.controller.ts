import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Public,
  Query,
  UseGuards,
} from '@harnesys/brix';
import {
  type AcceptedUserInvite,
  AcceptUserInviteUseCase,
} from '../../application/identity/accept-user-invite.use-case.ts';
import {
  type IssuedUserInvite,
  IssueUserInviteUseCase,
} from '../../application/identity/issue-user-invite.use-case.ts';
import {
  ListMemberInvitesUseCase,
  type MemberInviteView,
} from '../../application/identity/list-member-invites.use-case.ts';
import {
  ListMembersUseCase,
  type MemberView,
} from '../../application/identity/list-members.use-case.ts';
import {
  type DepartureImpact,
  MemberDepartureImpactUseCase,
} from '../../application/identity/member-departure-impact.use-case.ts';
import {
  PreviewUserInviteUseCase,
  type UserInvitePreview,
} from '../../application/identity/preview-user-invite.use-case.ts';
import { RemoveMembershipUseCase } from '../../application/identity/remove-membership.use-case.ts';
import {
  type ResetMemberPasswordResult,
  ResetMemberPasswordUseCase,
} from '../../application/identity/reset-member-password.use-case.ts';
import { RevokeMemberInviteUseCase } from '../../application/identity/revoke-member-invite.use-case.ts';
import { UpdateMembershipUseCase } from '../../application/identity/update-membership.use-case.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import {
  type InviteAcceptBody,
  InviteAcceptBodySchema,
  type InvitePreviewBody,
  InvitePreviewBodySchema,
  type MemberInviteBody,
  MemberInviteBodySchema,
  type MemberRemoveQuery,
  MemberRemoveQuerySchema,
  type MemberUpdateBody,
  MemberUpdateBodySchema,
} from './members.schema.ts';

type MemberPatchResult = Pick<MembershipRecord, 'userId' | 'orgId' | 'capabilities' | 'updatedAt'>;

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/members')
export class MembersController {
  constructor(
    private readonly membersList: ListMembersUseCase,
    private readonly membersUpdate: UpdateMembershipUseCase,
    private readonly membersRemove: RemoveMembershipUseCase,
    private readonly memberDepartureImpact: MemberDepartureImpactUseCase,
    private readonly membersInvite: IssueUserInviteUseCase,
    private readonly membersInvitesList: ListMemberInvitesUseCase,
    private readonly membersInvitesRevoke: RevokeMemberInviteUseCase,
    private readonly membersResetPassword: ResetMemberPasswordUseCase,
  ) {}

  @Get()
  async list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<MemberView[]> {
    return await this.membersList.execute({ principal, orgId });
  }

  @Post('invites')
  @HttpCode(201)
  async invite(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(MemberInviteBodySchema) body: MemberInviteBody,
  ): Promise<IssuedUserInvite> {
    return await this.membersInvite.execute({
      principal,
      orgId,
      capabilities: body.capabilities,
    });
  }

  @Get('invites')
  async invites(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<MemberInviteView[]> {
    return await this.membersInvitesList.execute({ principal, orgId });
  }

  @Patch(':userId')
  async update(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @SessionPrincipal() principal: Principal,
    @Body(MemberUpdateBodySchema) body: MemberUpdateBody,
  ): Promise<MemberPatchResult> {
    return await this.membersUpdate.execute({
      principal,
      orgId,
      userId,
      capabilities: body.capabilities,
    });
  }

  @Delete('invites/:inviteId')
  @HttpCode(204)
  async revokeInvite(
    @Param('orgId') orgId: string,
    @Param('inviteId') inviteId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.membersInvitesRevoke.execute({ principal, orgId, inviteId });
  }

  @Get(':userId/departure-impact')
  async departureImpact(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<DepartureImpact> {
    return await this.memberDepartureImpact.execute({ principal, orgId, userId });
  }

  @Delete(':userId')
  @HttpCode(204)
  async remove(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @Query(MemberRemoveQuerySchema) query: MemberRemoveQuery,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    await this.membersRemove.execute({ principal, orgId, userId, acknowledge: query.acknowledge });
  }

  @Post(':userId/reset-password')
  @HttpCode(201)
  async resetPassword(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ResetMemberPasswordResult> {
    return await this.membersResetPassword.execute({ principal, orgId, userId });
  }
}

@Controller('invites')
export class InvitesController {
  constructor(
    private readonly invitesPreview: PreviewUserInviteUseCase,
    private readonly invitesAccept: AcceptUserInviteUseCase,
  ) {}

  @Public()
  @Post('preview')
  @HttpCode(200)
  async preview(
    @Body(InvitePreviewBodySchema) body: InvitePreviewBody,
  ): Promise<UserInvitePreview> {
    return await this.invitesPreview.execute({ code: body.code });
  }

  @Public()
  @Post('accept')
  async accept(@Body(InviteAcceptBodySchema) body: InviteAcceptBody): Promise<AcceptedUserInvite> {
    return await this.invitesAccept.execute(body);
  }
}
