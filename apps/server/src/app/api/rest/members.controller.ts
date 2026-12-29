import {
  Body,
  type BrixContext,
  Configuration,
  Controller,
  Ctx,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Param,
  Patch,
  Post,
  Public,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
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
  isTwoFactorChallenge,
  type LoginOutcome,
  LoginUseCase,
} from '../../application/identity/login.use-case.ts';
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
import { parseTrustedProxies, resolveClientIp, type TrustedProxyMatcher } from './trusted-proxy.ts';
import {
  setWebSessionCookies,
  toWebAccessTokens,
  type WebSessionAccessTokens,
} from './web-session-auth.ts';

export interface WebAcceptedUserInvite extends AcceptedUserInvite, WebSessionAccessTokens {}

export type WebInviteAcceptResult =
  | WebAcceptedUserInvite
  | (AcceptedUserInvite & Extract<LoginOutcome, { twoFactorRequired: true }>);

export const INVITE_RATE_WINDOW_MS = 60_000;
export const INVITE_PREVIEW_RATE_LIMIT = 30;
export const INVITE_ACCEPT_RATE_LIMIT = 20;
const INVITE_RATE_MAX_BUCKETS = 10_000;

interface RateBucket {
  count: number;
  resetAt: number;
}

class FixedWindowIpLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  take(
    key: string,
    nowMs = Date.now(),
  ): { allowed: true } | { allowed: false; retryAfterSec: number } {
    const existing = this.buckets.get(key);
    if (existing !== undefined && nowMs < existing.resetAt) {
      if (existing.count >= this.limit) {
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
        };
      }
      existing.count += 1;
      return { allowed: true };
    }
    if (this.buckets.size >= INVITE_RATE_MAX_BUCKETS) {
      this.prune(nowMs);
    }
    this.buckets.set(key, { count: 1, resetAt: nowMs + this.windowMs });
    return { allowed: true };
  }

  private prune(nowMs: number): void {
    for (const [key, bucket] of this.buckets) {
      if (nowMs >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= INVITE_RATE_MAX_BUCKETS) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.buckets.delete(oldest);
    }
  }
}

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
  private readonly trustedProxies: TrustedProxyMatcher;
  private readonly previewLimiter = new FixedWindowIpLimiter(
    INVITE_PREVIEW_RATE_LIMIT,
    INVITE_RATE_WINDOW_MS,
  );
  private readonly acceptLimiter = new FixedWindowIpLimiter(
    INVITE_ACCEPT_RATE_LIMIT,
    INVITE_RATE_WINDOW_MS,
  );

  constructor(
    private readonly invitesPreview: PreviewUserInviteUseCase,
    private readonly invitesAccept: AcceptUserInviteUseCase,
    private readonly sessionLogin: LoginUseCase,
    @Configuration() config: AppConfig,
  ) {
    this.trustedProxies = parseTrustedProxies(config.harnesys.trustedProxies);
  }

  @Public()
  @Post('preview')
  @HttpCode(200)
  async preview(
    @Body(InvitePreviewBodySchema) body: InvitePreviewBody,
    @Ctx() ctx: BrixContext,
  ): Promise<UserInvitePreview> {
    const ip = resolveClientIp(ctx, this.trustedProxies);
    this.enforceRateLimit(this.previewLimiter, ip);
    return await this.invitesPreview.execute({ code: body.code });
  }

  @Public()
  @Post('accept')
  async accept(
    @Body(InviteAcceptBodySchema) body: InviteAcceptBody,
    @Ctx() ctx: BrixContext,
  ): Promise<AcceptedUserInvite> {
    const ip = resolveClientIp(ctx, this.trustedProxies);
    this.enforceRateLimit(this.acceptLimiter, ip);
    return await this.invitesAccept.execute({
      code: body.code,
      login: body.login,
      password: body.password,
      ip,
    });
  }

  @Public()
  @Post('web/accept')
  @HttpCode(201)
  async webAccept(
    @Body(InviteAcceptBodySchema) body: InviteAcceptBody,
    @Ctx() ctx: BrixContext,
  ): Promise<WebInviteAcceptResult> {
    const ip = resolveClientIp(ctx, this.trustedProxies);
    this.enforceRateLimit(this.acceptLimiter, ip);
    const accepted = await this.invitesAccept.execute({
      code: body.code,
      login: body.login,
      password: body.password,
      ip,
    });
    const outcome = await this.sessionLogin.execute({
      login: body.login,
      password: body.password,
      ip,
    });
    if (isTwoFactorChallenge(outcome)) {
      return {
        userId: accepted.userId,
        orgId: accepted.orgId,
        ...outcome,
      };
    }
    setWebSessionCookies(ctx, outcome.refreshToken, outcome.refreshExpiresAt);
    return {
      userId: accepted.userId,
      orgId: accepted.orgId,
      ...toWebAccessTokens(outcome),
    };
  }

  private enforceRateLimit(limiter: FixedWindowIpLimiter, ip: string | undefined): void {
    const decision = limiter.take(ip ?? 'unknown');
    if (!decision.allowed) {
      throw new HttpException(
        429,
        'INVITE_RATE_LIMITED',
        'Too many invite requests from this source; try again later',
        { retryAfterSec: decision.retryAfterSec },
      );
    }
  }
}
