import { timingSafeEqual } from 'node:crypto';
import {
  type BrixContext,
  ForbiddenException,
  normalizeOrigin,
  parseCorsRequestOrigin,
  TAURI_ORIGINS,
  UnauthorizedException,
} from '@harnesys/brix';
import { getConnInfo } from 'hono/bun';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { InitOwnerResult } from '../../application/identity/init-owner.use-case.ts';
import { mintOpaqueToken } from '../../application/identity/mint-token.ts';
import type { SessionTokens } from '../../application/identity/session-tokens.ts';
import { extractBearerToken } from '../guards/worker-desk-proxy.ts';
import { AUTH_REFRESH_TOKEN_MAX_LENGTH } from './session.schema.ts';
import {
  DEFAULT_TRUSTED_PROXIES,
  resolveClientIp,
  type TrustedProxyMatcher,
} from './trusted-proxy.ts';

export const REFRESH_COOKIE = 'harnesys.refresh';
export const REFRESH_COOKIE_PATH = '/api/session';
export const REFRESH_TOKEN_HEADER = 'x-refresh-token';
export const CSRF_COOKIE = 'harnesys.csrf';
export const CSRF_COOKIE_PATH = '/';
export const CSRF_HEADER = 'x-csrf-token';
export const AUTH_CSRF_TOKEN_MAX_LENGTH = 256;

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_ORIGIN_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type SessionAccessTokens = Pick<
  SessionTokens,
  'accessToken' | 'accessExpiresAt' | 'refreshToken' | 'refreshExpiresAt'
>;

export type WebSessionAccessTokens = Pick<SessionTokens, 'accessToken' | 'accessExpiresAt'>;

export interface WebInitOwnerResult extends InitOwnerResult, WebSessionAccessTokens {}

export interface WebSessionCsrfOptions {
  allowedOrigins?: ReadonlySet<string>;
  trustedProxies?: TrustedProxyMatcher;
}

export interface ClientSource {
  ip?: string;
}

export function toAccessTokens(tokens: SessionTokens): SessionAccessTokens {
  const { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt } = tokens;
  return { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt };
}

export function toWebAccessTokens(tokens: SessionTokens): WebSessionAccessTokens {
  return {
    accessToken: tokens.accessToken,
    accessExpiresAt: tokens.accessExpiresAt,
  };
}

export function presentedRefreshToken(ctx: BrixContext): string | undefined {
  const header = ctx.req.header(REFRESH_TOKEN_HEADER);
  if (typeof header === 'string' && header !== '') {
    return header.length <= AUTH_REFRESH_TOKEN_MAX_LENGTH ? header : undefined;
  }
  return cookieRefreshToken(ctx);
}

export function bearerOfContext(ctx: BrixContext): string {
  const token = extractBearerToken(ctx.req.raw.headers.get('Authorization'));
  if (token === null) {
    throw new UnauthorizedException('A bearer access token is required');
  }
  return token;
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

export function assertOwnerInitGuards(ctx: BrixContext): void {
  const address = peerAddressOf(ctx);
  if (address === undefined || !LOOPBACK_ADDRESSES.has(address)) {
    throw new ForbiddenException('Owner init is loopback-only');
  }
  if (hasForwardedHeader(ctx.req.raw.headers)) {
    throw new ForbiddenException('Forwarded headers are not allowed for owner init');
  }
  if (!isAllowedOwnerInitOrigin(ctx.req.raw.headers.get('origin'))) {
    throw new ForbiddenException('Owner init is restricted to loopback origins');
  }
}

export function clientSourceOf(
  ctx: BrixContext,
  trustedProxies: TrustedProxyMatcher | string = DEFAULT_TRUSTED_PROXIES,
): ClientSource {
  const ip = resolveClientIp(ctx, trustedProxies);
  return ip === undefined ? {} : { ip };
}

function isSecureContext(ctx: BrixContext): boolean {
  return isSecureRequest(new URL(ctx.req.raw.url).protocol, ctx.req.header('x-forwarded-proto'));
}

function cookieMaxAgeSeconds(expiresAt: string): number {
  return Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000));
}

export function setRefreshCookie(ctx: BrixContext, value: string, expiresAt: string): void {
  setCookie(ctx, REFRESH_COOKIE, value, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    sameSite: 'Strict',
    secure: isSecureContext(ctx),
    maxAge: cookieMaxAgeSeconds(expiresAt),
  });
}

export function clearRefreshCookie(ctx: BrixContext): void {
  deleteCookie(ctx, REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
}

export function setWebSessionCookies(
  ctx: BrixContext,
  refreshToken: string,
  expiresAt: string,
): string {
  const secure = isSecureContext(ctx);
  const maxAge = cookieMaxAgeSeconds(expiresAt);
  const csrfToken = mintOpaqueToken();

  setCookie(ctx, REFRESH_COOKIE, refreshToken, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    sameSite: 'Strict',
    secure,
    maxAge,
  });
  setCookie(ctx, CSRF_COOKIE, csrfToken, {
    path: CSRF_COOKIE_PATH,
    httpOnly: false,
    sameSite: 'Strict',
    secure,
    maxAge,
  });

  return csrfToken;
}

export function clearWebSessionCookies(ctx: BrixContext): void {
  const secure = isSecureContext(ctx);
  deleteCookie(ctx, REFRESH_COOKIE, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    sameSite: 'Strict',
    secure,
  });
  deleteCookie(ctx, CSRF_COOKIE, {
    path: CSRF_COOKIE_PATH,
    sameSite: 'Strict',
    secure,
  });
}

export function cookieRefreshToken(ctx: BrixContext): string | undefined {
  const cookie = getCookie(ctx, REFRESH_COOKIE);
  if (
    typeof cookie === 'string' &&
    cookie !== '' &&
    cookie.length <= AUTH_REFRESH_TOKEN_MAX_LENGTH
  ) {
    return cookie;
  }
  return undefined;
}

function peerAddressOf(ctx: BrixContext): string | undefined {
  try {
    const address = getConnInfo(ctx).remote.address;
    return typeof address === 'string' ? address : undefined;
  } catch {
    return undefined;
  }
}

function isTrustedProxyPeer(ctx: BrixContext, trustedProxies?: TrustedProxyMatcher): boolean {
  const peerIp = peerAddressOf(ctx);
  if (peerIp === undefined) {
    return false;
  }
  return (trustedProxies ?? DEFAULT_TRUSTED_PROXIES).isTrusted(peerIp);
}

function isAllowedSameOrigin(
  normalizedOrigin: string,
  ctx: BrixContext,
  options?: WebSessionCsrfOptions,
): boolean {
  if (options?.allowedOrigins?.has(normalizedOrigin)) {
    return true;
  }
  const requestUrl = new URL(ctx.req.raw.url);
  if (normalizedOrigin === requestUrl.origin) {
    return true;
  }
  const effectiveProto = isSecureRequest(requestUrl.protocol, ctx.req.header('x-forwarded-proto'))
    ? 'https:'
    : 'http:';
  if (normalizedOrigin === normalizeOrigin(`${effectiveProto}//${requestUrl.host}`)) {
    return true;
  }
  const forwardedHost = ctx.req.header('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost && isTrustedProxyPeer(ctx, options?.trustedProxies)) {
    const forwardedOrigin = normalizeOrigin(`${effectiveProto}//${forwardedHost}`);
    if (forwardedOrigin !== null && normalizedOrigin === forwardedOrigin) {
      return true;
    }
  }
  return false;
}

function timingSafeTokenEqual(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, 'utf8');
  const rightBuf = Buffer.from(right, 'utf8');
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }
  return timingSafeEqual(leftBuf, rightBuf);
}

export function assertWebSessionCsrf(ctx: BrixContext, options?: WebSessionCsrfOptions): void {
  const rawFetchSite = ctx.req.header('sec-fetch-site');
  const rawOrigin = ctx.req.header('origin');
  const normalizedOrigin = rawOrigin === undefined ? undefined : parseCorsRequestOrigin(rawOrigin);

  if (rawOrigin !== undefined && normalizedOrigin === null) {
    throw new ForbiddenException('Invalid request origin');
  }

  if (rawFetchSite !== undefined) {
    const fetchSite = rawFetchSite.trim().toLowerCase();
    const allowedSameSite =
      fetchSite === 'same-site' &&
      normalizedOrigin !== undefined &&
      normalizedOrigin !== null &&
      options?.allowedOrigins?.has(normalizedOrigin) === true;
    if (fetchSite !== 'same-origin' && !allowedSameSite) {
      throw new ForbiddenException('Cross-site request rejected');
    }
  }

  if (normalizedOrigin !== undefined && normalizedOrigin !== null) {
    if (!isAllowedSameOrigin(normalizedOrigin, ctx, options)) {
      throw new ForbiddenException('Cross-origin request rejected');
    }
  }

  const cookieToken = getCookie(ctx, CSRF_COOKIE);
  const headerToken = ctx.req.header(CSRF_HEADER);
  if (
    typeof cookieToken !== 'string' ||
    cookieToken === '' ||
    cookieToken.length > AUTH_CSRF_TOKEN_MAX_LENGTH ||
    typeof headerToken !== 'string' ||
    headerToken === '' ||
    headerToken.length > AUTH_CSRF_TOKEN_MAX_LENGTH ||
    !timingSafeTokenEqual(cookieToken, headerToken)
  ) {
    throw new ForbiddenException('Invalid or missing CSRF token');
  }
}
