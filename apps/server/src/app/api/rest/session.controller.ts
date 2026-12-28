import {
  Body,
  type BrixContext,
  Configuration,
  Controller,
  Ctx,
  ForbiddenException,
  Get,
  HttpCode,
  Patch,
  Post,
  Public,
  parseCorsRequestOrigin,
  TAURI_ORIGINS,
  UnauthorizedException,
} from '@harnesys/brix';
import { getConnInfo } from 'hono/bun';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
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
import { LoginUseCase } from '../../application/identity/login.use-case.ts';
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
import { extractBearerToken } from '../guards/worker-desk-proxy.ts';
import {
  AUTH_REFRESH_TOKEN_MAX_LENGTH,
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
import {
  DEFAULT_TRUSTED_PROXIES,
  parseTrustedProxies,
  resolveClientIp,
  type TrustedProxyMatcher,
} from './trusted-proxy.ts';

const REFRESH_COOKIE = 'harnesys.refresh';
const REFRESH_COOKIE_PATH = '/api/session';
const REFRESH_TOKEN_HEADER = 'x-refresh-token';
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_ORIGIN_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type SessionAccessTokens = Pick<
  SessionTokens,
  'accessToken' | 'accessExpiresAt' | 'refreshToken' | 'refreshExpiresAt'
>;

function toAccessTokens(tokens: SessionTokens): SessionAccessTokens {
  const { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt } = tokens;
  return { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt };
}

export function isSecureRequest(
  protocol: string,
  forwardedProto: string | null | undefined,
): boolean {
  const forwarded = forwardedProto?.split(',')[0]?.trim().toLowerCase();
  return forwarded === 'https' || protocol === 'https:';
}

export function hasForwardedHeader(headers: Headers): boolean {
  return headers.has('x-forwarded-for') || headers.has('forwarded');
}

export function isAllowedOwnerInitOrigin(origin: string | null): boolean {
  if (origin === null) {
    return true;
  }
  const normalized = parseCorsRequestOrigin(origin);
  if (normalized === null) {
    return false;
  }
  if (TAURI_ORIGINS.has(normalized)) {
    return true;
  }
  try {
    const parsed = new URL(normalized);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      LOOPBACK_ORIGIN_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function isLoopbackPeer(ctx: BrixContext): boolean {
  try {
    const address = getConnInfo(ctx).remote.address;
    return typeof address === 'string' && LOOPBACK_ADDRESSES.has(address);
  } catch {
    return false;
  }
}

export interface ClientSource {
  ip?: string;
}

export function clientSourceOf(
  ctx: BrixContext,
  trustedProxies: TrustedProxyMatcher | string = DEFAULT_TRUSTED_PROXIES,
): ClientSource {
  const ip = resolveClientIp(ctx, trustedProxies);
  return ip === undefined ? {} : { ip };
}

function setRefreshCookie(ctx: BrixContext, value: string, expiresAt: string): void {
  setCookie(ctx, REFRESH_COOKIE, value, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    sameSite: 'Strict',
    secure: isSecureRequest(new URL(ctx.req.raw.url).protocol, ctx.req.header('x-forwarded-proto')),
    maxAge: Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000)),
  });
}

function presentedRefreshToken(ctx: BrixContext): string | undefined {
  const header = ctx.req.header(REFRESH_TOKEN_HEADER);
  if (typeof header === 'string' && header !== '') {
    return header.length <= AUTH_REFRESH_TOKEN_MAX_LENGTH ? header : undefined;
  }
  const cookie = getCookie(ctx, REFRESH_COOKIE);
  if (typeof cookie === 'string' && cookie !== '') {
    return cookie.length <= AUTH_REFRESH_TOKEN_MAX_LENGTH ? cookie : undefined;
  }
  return undefined;
}

function clearRefreshCookie(ctx: BrixContext): void {
  deleteCookie(ctx, REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
}

function bearerOfContext(ctx: BrixContext): string {
  const token = extractBearerToken(ctx.req.raw.headers.get('Authorization'));
  if (token === null) {
    throw new UnauthorizedException('A bearer access token is required');
  }
  return token;
}

@Controller('session')
export class SessionController {
  private readonly trustedProxies: TrustedProxyMatcher;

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
  ): Promise<SessionAccessTokens> {
    const source = clientSourceOf(ctx, this.trustedProxies);
    const tokens = await this.sessionLogin.execute({
      login: body.login,
      password: body.password,
      ip: source.ip,
    });
    setRefreshCookie(ctx, tokens.refreshToken, tokens.refreshExpiresAt);
    return toAccessTokens(tokens);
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
  @Post('owner/init')
  async initOwner(
    @Body(SessionOwnerInitBodySchema) body: SessionOwnerInitBody,
    @Ctx() ctx: BrixContext,
  ): Promise<InitOwnerResult> {
    if (!isLoopbackPeer(ctx)) {
      throw new ForbiddenException('Owner init is loopback-only');
    }
    if (hasForwardedHeader(ctx.req.raw.headers)) {
      throw new ForbiddenException('Forwarded headers are not allowed for owner init');
    }
    if (!isAllowedOwnerInitOrigin(ctx.req.raw.headers.get('origin'))) {
      throw new ForbiddenException('Owner init is restricted to loopback origins');
    }
    return await this.sessionOwnerInit.execute(body);
  }
}
