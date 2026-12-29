import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { DepartmentUseCaseModule } from '../departments/department.use-case.module.ts';
import { IssueAssignmentUseCaseModule } from '../issues/issue-assignment.use-case.module.ts';
import { ThreadUseCaseModule } from '../threads/thread.use-case.module.ts';
import { AcceptUserInviteUseCase } from './accept-user-invite.use-case.ts';
import { ChangePasswordUseCase } from './change-password.use-case.ts';
import { ConfirmIdentityLinkUseCase } from './confirm-identity-link.use-case.ts';
import { CreateIdentityLinkCodeUseCase } from './create-identity-link-code.use-case.ts';
import { GetCurrentUserUseCase } from './get-current-user.use-case.ts';
import { InitOwnerUseCase } from './init-owner.use-case.ts';
import { IssueNodeTicketUseCase } from './issue-node-ticket.use-case.ts';
import { IssueUserInviteUseCase } from './issue-user-invite.use-case.ts';
import { ListIdentityLinksUseCase } from './list-identity-links.use-case.ts';
import { ListMemberInvitesUseCase } from './list-member-invites.use-case.ts';
import { ListMembersUseCase } from './list-members.use-case.ts';
import { ListOrgAuditUseCase } from './list-org-audit.use-case.ts';
import { ListSessionsUseCase } from './list-sessions.use-case.ts';
import { LoginUseCase } from './login.use-case.ts';
import { LogoutUseCase } from './logout.use-case.ts';
import { MemberDepartureImpactUseCase } from './member-departure-impact.use-case.ts';
import { OwnerStatusUseCase } from './owner-status.use-case.ts';
import { PreviewUserInviteUseCase } from './preview-user-invite.use-case.ts';
import { RefreshSessionUseCase } from './refresh-session.use-case.ts';
import { RemoveMembershipUseCase } from './remove-membership.use-case.ts';
import { ResetMemberPasswordUseCase } from './reset-member-password.use-case.ts';
import { RevokeAllSessionsUseCase } from './revoke-all-sessions.use-case.ts';
import { RevokeMemberInviteUseCase } from './revoke-member-invite.use-case.ts';
import { RevokeSessionUseCase } from './revoke-session.use-case.ts';
import {
  ClearScreenLockUseCase,
  SetScreenLockUseCase,
  VerifyScreenLockUseCase,
} from './screen-lock.use-cases.ts';
import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  SetupTwoFactorUseCase,
  VerifyTwoFactorLoginUseCase,
} from './two-factor.use-cases.ts';
import { UnlinkIdentityUseCase } from './unlink-identity.use-case.ts';
import { UpdateMembershipUseCase } from './update-membership.use-case.ts';
import { UpdateProfileUseCase } from './update-profile.use-case.ts';

const IDENTITY_USE_CASES = [
  LoginUseCase,
  RefreshSessionUseCase,
  LogoutUseCase,
  ChangePasswordUseCase,
  ListSessionsUseCase,
  RevokeSessionUseCase,
  RevokeAllSessionsUseCase,
  OwnerStatusUseCase,
  InitOwnerUseCase,
  IssueUserInviteUseCase,
  AcceptUserInviteUseCase,
  PreviewUserInviteUseCase,
  ListMemberInvitesUseCase,
  ListMembersUseCase,
  ListOrgAuditUseCase,
  UpdateMembershipUseCase,
  UpdateProfileUseCase,
  MemberDepartureImpactUseCase,
  RemoveMembershipUseCase,
  ResetMemberPasswordUseCase,
  RevokeMemberInviteUseCase,
  IssueNodeTicketUseCase,
  CreateIdentityLinkCodeUseCase,
  ConfirmIdentityLinkUseCase,
  ListIdentityLinksUseCase,
  UnlinkIdentityUseCase,
  GetCurrentUserUseCase,
  SetupTwoFactorUseCase,
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  VerifyTwoFactorLoginUseCase,
  SetScreenLockUseCase,
  ClearScreenLockUseCase,
  VerifyScreenLockUseCase,
];

@Module({
  imports: [
    ActorUseCaseModule,
    DepartmentUseCaseModule,
    IssueAssignmentUseCaseModule,
    ThreadUseCaseModule,
  ],
  providers: [...IDENTITY_USE_CASES],
  exports: [...IDENTITY_USE_CASES],
})
export class IdentityUseCaseModule {}
