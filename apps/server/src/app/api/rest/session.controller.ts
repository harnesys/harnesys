import {
  Body,
  type BrixContext,
  Configuration,
  Controller,
  Ctx,
  Get,
  HttpCode,
  Patch,
  Post,
  Public,
} from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { ChangePasswordUseCase } from '../../application/identity/change-password.use-case.ts';
import {
  type CurrentUserView,
  GetCurrentUserUseCase,
} from '../../application/identity/get-current-user.use-case.ts';
import {
  type InitOwnerResult,
  InitOwnerUseCase,
} from '../../application/identity/init-owner.use-case.ts';
import {
  type IssuedNodeTicket,
  IssueNodeTicketUseCase,
} from '../../application/identity/issue-node-ticket.use-case.ts';
import {
  ListSessionsUseCase,
  type SessionView,
} from '../../application/identity/list-sessions.use-case.ts';
import {
  isTwoFactorChallenge,
  LoginUseCase,
  type TwoFactorChallenge,
} from '../../application/identity/login.use-case.ts';
import { LogoutUseCase } from '../../application/identity/logout.use-case.ts';
import {
  type OwnerStatusResult,
  OwnerStatusUseCase,
} from '../../application/identity/owner-status.use-case.ts';
import { RefreshSessionUseCase } from '../../application/identity/refresh-session.use-case.ts';
import { RevokeAllSessionsUseCase } from '../../application/identity/revoke-all-sessions.use-case.ts';
import { RevokeSessionUseCase } from '../../application/identity/revoke-session.use-case.ts';
import type { SessionTokens } from '../../application/identity/session-tokens.ts';
import { UpdateProfileUseCase } from '../../application/identity/update-profile.use-case.ts';
import {
  SessionExpiredException,
  SessionReuseException,
} from '../../domain/identity/identity.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import {
  type SessionChangePasswordBody,
  SessionChangePasswordBodySchema,
  type SessionLoginBody,
  SessionLoginBodySchema,
  type SessionOwnerInitBody,
  SessionOwnerInitBodySchema,
  type SessionRevokeBody,
  SessionRevokeBodySchema,
  type SessionTicketBody,
  SessionTicketBodySchema,
  type SessionUpdateProfileBody,
  SessionUpdateProfileBodySchema,
} from './session.schema.ts';
import { parseTrustedProxies, type TrustedProxyMatcher } from './trusted-proxy.ts';
import {
  assertOwnerInitGuards,
  assertWebSessionCsrf,
  bearerOfContext,
  type ClientSource,
  clearRefreshCookie,
  clearWebSessionCookies,
  clientSourceOf,
  cookieRefreshToken,
  hasForwardedHeader,
  isAllowedOwnerInitOrigin,
  isSecureRequest,
  presentedRefreshToken,
  type SessionAccessTokens,
  setRefreshCookie,
  setWebSessionCookies,
  toAccessTokens,
  toWebAccessTokens,
  type WebInitOwnerResult,
  type WebSessionAccessTokens,
} from './web-session-auth.ts';

export {
  type ClientSource,
  clientSourceOf,
  hasForwardedHeader,
  isAllowedOwnerInitOrigin,
  isSecureRequest,
  type SessionAccessTokens,
  type WebInitOwnerResult,
  type WebSessionAccessTokens,
};

type PasswordLoginResult = SessionAccessTokens | TwoFactorChallenge;
type WebPasswordLoginResult = WebSessionAccessTokens | TwoFactorChallenge;

@Controller('session')
export class SessionController {
  private readonly trustedProxies: TrustedProxyMatcher;
  private readonly csrfAllowedOrigins: ReadonlySet<string>;

  constructor(
    private readonly sessionLogin: LoginUseCase,
    private readonly sessionRefresh: RefreshSessionUseCase,
    private readonly sessionLogout: LogoutUseCase,
    private readonly sessionTicket: IssueNodeTicketUseCase,
    private readonly sessionOwnerInit: InitOwnerUseCase,
    private readonly sessionOwnerStatus: OwnerStatusUseCase,
    private readonly sessionChangePassword: ChangePasswordUseCase,
    private readonly sessionList: ListSessionsUseCase,
    private readonly sessionRevoke: RevokeSessionUseCase,
    private readonly sessionRevokeAll: RevokeAllSessionsUseCase,
    private readonly sessionCurrentUser: GetCurrentUserUseCase,
    private readonly sessionUpdateProfile: UpdateProfileUseCase,
    @Configuration() config: AppConfig,
  ) {
    this.trustedProxies = parseTrustedProxies(config.harnesys.trustedProxies);
    this.csrfAllowedOrigins = new Set(config.server.cors?.allowedOrigins ?? []);
  }

  @Public()
  @Get('owner/status')
  async ownerStatus(): Promise<OwnerStatusResult> {
    return await this.sessionOwnerStatus.execute();
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(SessionLoginBodySchema) body: SessionLoginBody,
    @Ctx() ctx: BrixContext,
  ): Promise<PasswordLoginResult> {
    const outcome = await this.passwordLogin(body, ctx);
    if (isTwoFactorChallenge(outcome)) {
      return outcome;
    }
    setRefreshCookie(ctx, outcome.refreshToken, outcome.refreshExpiresAt);
    return toAccessTokens(outcome);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Ctx() ctx: BrixContext): Promise<SessionAccessTokens> {
    const token = presentedRefreshToken(ctx);
    if (token === undefined) {
      throw new SessionExpiredException();
    }
    let tokens: SessionTokens;
    try {
      tokens = await this.sessionRefresh.execute({ refreshToken: token });
    } catch (err) {
      if (err instanceof SessionReuseException) {
        clearRefreshCookie(ctx);
      }
      throw err;
    }
    setRefreshCookie(ctx, tokens.refreshToken, tokens.refreshExpiresAt);
    return toAccessTokens(tokens);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Ctx() ctx: BrixContext): Promise<void> {
    const token = presentedRefreshToken(ctx);
    if (token !== undefined) {
      await this.sessionLogout.execute({ refreshToken: token });
    }
    clearRefreshCookie(ctx);
  }

  @Post('ticket')
  @HttpCode(200)
  async ticket(
    @SessionPrincipal() principal: Principal,
    @Body(SessionTicketBodySchema) body: SessionTicketBody,
  ): Promise<IssuedNodeTicket> {
    return await this.sessionTicket.execute({
      principal,
      orgId: principal.orgId,
      nodeId: body.nodeId,
      actions: body.actions,
    });
  }

  @Post('change-password')
  @HttpCode(204)
  async changePassword(
    @SessionPrincipal() principal: Principal,
    @Body(SessionChangePasswordBodySchema) body: SessionChangePasswordBody,
    @Ctx() ctx: BrixContext,
  ): Promise<void> {
    await this.sessionChangePassword.execute({
      principal,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      currentAccessToken: bearerOfContext(ctx),
    });
  }

  @Get('me')
  async me(@SessionPrincipal() principal: Principal): Promise<CurrentUserView> {
    return await this.sessionCurrentUser.execute({ principal });
  }

  @Patch('me')
  @HttpCode(200)
  async updateProfile(
    @SessionPrincipal() principal: Principal,
    @Body(SessionUpdateProfileBodySchema) body: SessionUpdateProfileBody,
  ): Promise<CurrentUserView> {
    return await this.sessionUpdateProfile.execute({
      principal,
      name: body.name,
      avatar: body.avatar,
      color: body.color,
    });
  }

  @Get('sessions')
  async sessions(
    @SessionPrincipal() principal: Principal,
    @Ctx() ctx: BrixContext,
  ): Promise<SessionView[]> {
    return await this.sessionList.execute({
      principal,
      currentAccessToken: bearerOfContext(ctx),
    });
  }

  @Post('revoke')
  @HttpCode(204)
  async revoke(
    @SessionPrincipal() principal: Principal,
    @Body(SessionRevokeBodySchema) body: SessionRevokeBody,
  ): Promise<void> {
    await this.sessionRevoke.execute({ principal, familyId: body.familyId });
  }

  @Post('revoke-all')
  @HttpCode(204)
  async revokeAll(@SessionPrincipal() principal: Principal): Promise<void> {
    await this.sessionRevokeAll.execute({ principal });
  }

  @Public()
  @Post('web/login')
  @HttpCode(200)
  async webLogin(
    @Body(SessionLoginBodySchema) body: SessionLoginBody,
    @Ctx() ctx: BrixContext,
  ): Promise<WebPasswordLoginResult> {
    const outcome = await this.passwordLogin(body, ctx);
    if (isTwoFactorChallenge(outcome)) {
      return outcome;
    }
    setWebSessionCookies(ctx, outcome.refreshToken, outcome.refreshExpiresAt);
    return toWebAccessTokens(outcome);
  }

  @Public()
  @Post('web/refresh')
  @HttpCode(200)
  async webRefresh(@Ctx() ctx: BrixContext): Promise<WebSessionAccessTokens> {
    assertWebSessionCsrf(ctx, {
      allowedOrigins: this.csrfAllowedOrigins,
      trustedProxies: this.trustedProxies,
    });
    const token = cookieRefreshToken(ctx);
    if (token === undefined) {
      clearWebSessionCookies(ctx);
      throw new SessionExpiredException();
    }
    let tokens: SessionTokens;
    try {
      tokens = await this.sessionRefresh.execute({ refreshToken: token });
    } catch (err) {
      if (err instanceof SessionReuseException || err instanceof SessionExpiredException) {
        clearWebSessionCookies(ctx);
      }
      throw err;
    }
    setWebSessionCookies(ctx, tokens.refreshToken, tokens.refreshExpiresAt);
    return toWebAccessTokens(tokens);
  }

  @Public()
  @Post('web/logout')
  @HttpCode(204)
  async webLogout(@Ctx() ctx: BrixContext): Promise<void> {
    assertWebSessionCsrf(ctx, {
      allowedOrigins: this.csrfAllowedOrigins,
      trustedProxies: this.trustedProxies,
    });
    const token = cookieRefreshToken(ctx);
    if (token !== undefined) {
      await this.sessionLogout.execute({ refreshToken: token });
    }
    clearWebSessionCookies(ctx);
  }

  @Public()
  @Post('owner/init')
  async initOwner(
    @Body(SessionOwnerInitBodySchema) body: SessionOwnerInitBody,
    @Ctx() ctx: BrixContext,
  ): Promise<InitOwnerResult> {
    assertOwnerInitGuards(ctx);
    return await this.sessionOwnerInit.execute(body);
  }

  @Public()
  @Post('web/owner/init')
  @HttpCode(201)
  async webInitOwner(
    @Body(SessionOwnerInitBodySchema) body: SessionOwnerInitBody,
    @Ctx() ctx: BrixContext,
  ): Promise<WebInitOwnerResult> {
    assertOwnerInitGuards(ctx);
    const owner = await this.sessionOwnerInit.execute(body);
    const outcome = await this.passwordLogin(body, ctx);
    if (isTwoFactorChallenge(outcome)) {
      throw new Error('owner init cannot require a second factor');
    }
    setWebSessionCookies(ctx, outcome.refreshToken, outcome.refreshExpiresAt);
    return {
      userId: owner.userId,
      ...toWebAccessTokens(outcome),
    };
  }

  private passwordLogin(body: SessionLoginBody, ctx: BrixContext) {
    const source = clientSourceOf(ctx, this.trustedProxies);
    return this.sessionLogin.execute({
      login: body.login,
      password: body.password,
      ip: source.ip,
    });
  }
}
