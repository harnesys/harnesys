import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { buildHono, CONFIG, Container } from '@harnesys/brix';
import { AppConfigSchema } from '../../../config.schema.ts';
import { ChangePasswordUseCase } from '../../application/identity/change-password.use-case.ts';
import { GetCurrentUserUseCase } from '../../application/identity/get-current-user.use-case.ts';
import { InitOwnerUseCase } from '../../application/identity/init-owner.use-case.ts';
import { IssueNodeTicketUseCase } from '../../application/identity/issue-node-ticket.use-case.ts';
import { ListSessionsUseCase } from '../../application/identity/list-sessions.use-case.ts';
import { LoginUseCase } from '../../application/identity/login.use-case.ts';
import { LogoutUseCase } from '../../application/identity/logout.use-case.ts';
import { OwnerStatusUseCase } from '../../application/identity/owner-status.use-case.ts';
import { RefreshSessionUseCase } from '../../application/identity/refresh-session.use-case.ts';
import { RevokeAllSessionsUseCase } from '../../application/identity/revoke-all-sessions.use-case.ts';
import { RevokeSessionUseCase } from '../../application/identity/revoke-session.use-case.ts';
import type { SessionTokens } from '../../application/identity/session-tokens.ts';
import { UpdateProfileUseCase } from '../../application/identity/update-profile.use-case.ts';
import {
  SessionExpiredException,
  SessionReuseException,
} from '../../domain/identity/identity.error.ts';
import { SessionController } from './session.controller.ts';
import { CSRF_COOKIE, CSRF_HEADER, REFRESH_COOKIE } from './web-session-auth.ts';

const findCookie = (cookies: string[], name: string) =>
  cookies.find((entry) => entry.startsWith(`${name}=`));

const cookieValue = (cookies: string[], name: string) => {
  const match = findCookie(cookies, name);
  return match ? match.slice(name.length + 1).split(';', 1)[0] : undefined;
};

const makeTokens = (prefix: string): SessionTokens => ({
  accessToken: `${prefix}-acc`,
  accessExpiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  refreshToken: `${prefix}-ref`,
  refreshExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
});

function buildWebSessionApp(options?: {
  corsOrigins?: string;
  onRefresh?: (input: { refreshToken: string }) => Promise<SessionTokens>;
  onLogout?: (input: { refreshToken: string }) => Promise<void>;
  onOwnerInit?: (input: unknown) => Promise<{ userId: string }>;
}) {
  const noop = {};
  const config = AppConfigSchema.parse({
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } },
    app: { name: 'Harnesys', version: '0.1.0' },
    harnesys: { corsOrigins: options?.corsOrigins ?? '' },
  });
  let seq = 0;
  const next = () => {
    seq += 1;
    return makeTokens(`t${seq}`);
  };
  return buildHono({
    modules: [
      {
        module: class WebSessionTestModule {},
        controllers: [SessionController],
        providers: [
          { provide: LoginUseCase, useValue: { execute: async () => next() } },
          {
            provide: RefreshSessionUseCase,
            useValue: {
              execute: async (input: { refreshToken: string }) =>
                options?.onRefresh ? await options.onRefresh(input) : next(),
            },
          },
          {
            provide: LogoutUseCase,
            useValue: {
              execute: async (input: { refreshToken: string }) => {
                await options?.onLogout?.(input);
              },
            },
          },
          { provide: IssueNodeTicketUseCase, useValue: noop },
          {
            provide: InitOwnerUseCase,
            useValue: {
              execute: async (input: unknown) =>
                options?.onOwnerInit ? await options.onOwnerInit(input) : { userId: 'owner-1' },
            },
          },
          { provide: OwnerStatusUseCase, useValue: noop },
          { provide: ChangePasswordUseCase, useValue: noop },
          { provide: ListSessionsUseCase, useValue: noop },
          { provide: RevokeSessionUseCase, useValue: noop },
          { provide: RevokeAllSessionsUseCase, useValue: noop },
          { provide: GetCurrentUserUseCase, useValue: noop },
          { provide: UpdateProfileUseCase, useValue: noop },
          { provide: CONFIG, useValue: config },
        ],
      },
    ],
    container: new Container(),
  });
}

describe('web cookie-session endpoints (/session/web/*) and CSRF protection', () => {
  test('POST /session/web/login sets HttpOnly refresh + readable CSRF cookies and omits refreshToken from JSON', async () => {
    const app = buildWebSessionApp();
    const res = await app.fetch(
      new Request('https://app.example.com/session/web/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ login: 'alice', password: 'secret' }),
      }),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.accessToken).toBe('t1-acc');
    expect(typeof body.accessExpiresAt).toBe('string');
    expect('refreshToken' in body).toBe(false);
    expect('refreshExpiresAt' in body).toBe(false);

    const cookies = res.headers.getSetCookie();
    const refreshCookie = findCookie(cookies, REFRESH_COOKIE);
    const csrfCookie = findCookie(cookies, CSRF_COOKIE);
    expect(refreshCookie).toContain(`${REFRESH_COOKIE}=t1-ref;`);
    expect(refreshCookie).toContain('Path=/api/session');
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Strict');
    expect(refreshCookie).toContain('Secure');

    expect(cookieValue(cookies, CSRF_COOKIE)?.length).toBeGreaterThan(16);
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('SameSite=Strict');
    expect(csrfCookie).toContain('Secure');
  });

  test('POST /session/web/refresh enforces CSRF + Origin/Sec-Fetch-Site, reads cookie only, rotates cookies, and omits refreshToken', async () => {
    const seenRefreshTokens: string[] = [];
    const app = buildWebSessionApp({
      corsOrigins: 'https://ui.example.com',
      onRefresh: async (input) => {
        seenRefreshTokens.push(input.refreshToken);
        return makeTokens('rot');
      },
    });
    const loopbackServer = {
      requestIP: () => ({ address: '127.0.0.1', family: 'IPv4', port: 54321 }),
    };
    const bothCookies = `${REFRESH_COOKIE}=ref-1; ${CSRF_COOKIE}=csrf-1`;

    const invalidHeaders: Array<Record<string, string>> = [
      { cookie: bothCookies },
      { cookie: bothCookies, [CSRF_HEADER]: 'wrong' },
      { cookie: `${REFRESH_COOKIE}=ref-1`, [CSRF_HEADER]: 'csrf-1' },
      {
        cookie: bothCookies,
        [CSRF_HEADER]: 'csrf-1',
        'sec-fetch-site': 'cross-site',
        origin: 'https://evil.example.com',
      },
      { cookie: bothCookies, [CSRF_HEADER]: 'csrf-1', origin: 'https://evil.example.com' },
      { cookie: bothCookies, [CSRF_HEADER]: 'csrf-1', origin: 'null' },
    ];
    for (const headers of invalidHeaders) {
      const res = await app.fetch(
        new Request('http://127.0.0.1:47474/session/web/refresh', { method: 'POST', headers }),
      );
      expect(res.status).toBe(403);
    }

    const noCookieRes = await app.fetch(
      new Request('http://127.0.0.1:47474/session/web/refresh', {
        method: 'POST',
        headers: {
          cookie: `${CSRF_COOKIE}=csrf-1`,
          [CSRF_HEADER]: 'csrf-1',
          'x-refresh-token': 'header-refresh-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ refreshToken: 'body-refresh-token' }),
      }),
    );
    expect(noCookieRes.status).toBe(401);
    expect(seenRefreshTokens).toEqual([]);

    const okRes = await app.fetch(
      new Request('http://127.0.0.1:47474/session/web/refresh', {
        method: 'POST',
        headers: {
          cookie: `${REFRESH_COOKIE}=cookie-refresh; ${CSRF_COOKIE}=csrf-1`,
          [CSRF_HEADER]: 'csrf-1',
          'x-refresh-token': 'ignored-header-token',
          'sec-fetch-site': 'same-origin',
          origin: 'https://app.example.com',
          'x-forwarded-host': 'app.example.com',
          'x-forwarded-proto': 'https',
        },
      }),
      loopbackServer,
    );
    expect(okRes.status).toBe(200);
    expect(seenRefreshTokens).toEqual(['cookie-refresh']);
    const body = (await okRes.json()) as Record<string, unknown>;
    expect(body.accessToken).toBe('rot-acc');
    expect('refreshToken' in body).toBe(false);
    expect('refreshExpiresAt' in body).toBe(false);

    const rotatedCookies = okRes.headers.getSetCookie();
    expect(findCookie(rotatedCookies, REFRESH_COOKIE)).toContain(`${REFRESH_COOKIE}=rot-ref;`);
    expect(findCookie(rotatedCookies, REFRESH_COOKIE)).toContain('Secure');
    expect(cookieValue(rotatedCookies, CSRF_COOKIE)).not.toBe('csrf-1');
  });

  test('POST /session/web/refresh clears both cookies on reuse and expiry errors', async () => {
    for (const err of [new SessionReuseException(), new SessionExpiredException()]) {
      const app = buildWebSessionApp({ onRefresh: () => Promise.reject(err) });
      const res = await app.fetch(
        new Request('https://app.example.com/session/web/refresh', {
          method: 'POST',
          headers: {
            cookie: `${REFRESH_COOKIE}=stale-ref; ${CSRF_COOKIE}=csrf-1`,
            [CSRF_HEADER]: 'csrf-1',
            origin: 'https://app.example.com',
            'sec-fetch-site': 'same-origin',
          },
        }),
      );
      expect(res.status).toBe(401);
      const cookies = res.headers.getSetCookie();
      expect(findCookie(cookies, REFRESH_COOKIE)).toContain('Max-Age=0');
      expect(findCookie(cookies, CSRF_COOKIE)).toContain('Max-Age=0');
    }
  });

  test('POST /session/web/logout enforces CSRF, revokes cookie session only, and clears both cookies', async () => {
    const loggedOutTokens: string[] = [];
    const app = buildWebSessionApp({
      onLogout: async (input) => {
        loggedOutTokens.push(input.refreshToken);
      },
    });

    const badRes = await app.fetch(
      new Request('https://app.example.com/session/web/logout', {
        method: 'POST',
        headers: { cookie: `${REFRESH_COOKIE}=ref-1; ${CSRF_COOKIE}=csrf-1` },
      }),
    );
    expect(badRes.status).toBe(403);
    expect(loggedOutTokens).toEqual([]);
    expect(badRes.headers.getSetCookie()).toEqual([]);

    const okRes = await app.fetch(
      new Request('https://app.example.com/session/web/logout', {
        method: 'POST',
        headers: {
          cookie: `${REFRESH_COOKIE}=ref-cookie; ${CSRF_COOKIE}=csrf-1`,
          [CSRF_HEADER]: 'csrf-1',
          'x-refresh-token': 'ignored-header',
          origin: 'https://app.example.com',
          'sec-fetch-site': 'same-origin',
        },
      }),
    );
    expect(okRes.status).toBe(204);
    expect(loggedOutTokens).toEqual(['ref-cookie']);
    const cookies = okRes.headers.getSetCookie();
    expect(findCookie(cookies, REFRESH_COOKIE)).toContain('Max-Age=0');
    expect(findCookie(cookies, REFRESH_COOKIE)).toContain('HttpOnly');
    expect(findCookie(cookies, CSRF_COOKIE)).toContain('Max-Age=0');
  });

  test('POST /session/web/owner/init enforces loopback + proxy + origin guards, sets cookies, and omits refreshToken', async () => {
    const initCalls: unknown[] = [];
    const app = buildWebSessionApp({
      onOwnerInit: async (body) => {
        initCalls.push(body);
        return { userId: 'owner-web-1' };
      },
    });
    const loopback = { requestIP: () => ({ address: '127.0.0.1', family: 'IPv4', port: 54321 }) };
    const remote = { requestIP: () => ({ address: '203.0.113.5', family: 'IPv4', port: 54321 }) };
    const validBody = JSON.stringify({
      login: 'owner',
      name: 'Owner',
      password: 'strong-password',
    });
    const send = (headers: Record<string, string>, server: object = loopback) =>
      app.fetch(
        new Request('http://127.0.0.1:47474/session/web/owner/init', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: validBody,
        }),
        server,
      );

    expect((await send({}, remote)).status).toBe(403);
    expect((await send({ 'x-forwarded-for': '127.0.0.1' })).status).toBe(403);
    expect((await send({ forwarded: 'for=127.0.0.1' })).status).toBe(403);
    expect((await send({ origin: 'https://evil.example.com' })).status).toBe(403);
    expect(initCalls).toHaveLength(0);

    const okRes = await send({ origin: 'http://localhost:5173' });
    expect(okRes.status).toBe(201);
    expect(initCalls).toHaveLength(1);
    const body = (await okRes.json()) as Record<string, unknown>;
    expect(body.userId).toBe('owner-web-1');
    expect(body.accessToken).toBe('t1-acc');
    expect('refreshToken' in body).toBe(false);

    const cookies = okRes.headers.getSetCookie();
    expect(findCookie(cookies, REFRESH_COOKIE)).toContain('HttpOnly');
    expect(findCookie(cookies, CSRF_COOKIE)).toContain('Path=/');
    expect(findCookie(cookies, CSRF_COOKIE)).not.toContain('HttpOnly');
  });

  test('legacy /session/* endpoints remain backward-compatible for CLI and Tauri', async () => {
    const seenRefresh: string[] = [];
    const seenLogout: string[] = [];
    const app = buildWebSessionApp({
      onRefresh: async (input) => {
        seenRefresh.push(input.refreshToken);
        return makeTokens('cli');
      },
      onLogout: async (input) => {
        seenLogout.push(input.refreshToken);
      },
    });

    const post = (path: string, headers: Record<string, string>, body?: string) =>
      app.fetch(new Request(`http://127.0.0.1:47474${path}`, { method: 'POST', headers, body }));

    const loginRes = await post(
      '/session/login',
      { 'content-type': 'application/json' },
      JSON.stringify({ login: 'alice', password: 'secret' }),
    );
    expect(loginRes.status).toBe(200);
    expect(((await loginRes.json()) as Record<string, unknown>).refreshToken).toBe('t1-ref');

    const refreshRes = await post('/session/refresh', { 'x-refresh-token': 'cli-ref-1' });
    expect(refreshRes.status).toBe(200);
    expect(seenRefresh).toEqual(['cli-ref-1']);
    expect(((await refreshRes.json()) as Record<string, unknown>).refreshToken).toBe('cli-ref');

    const logoutRes = await post('/session/logout', { 'x-refresh-token': 'cli-ref' });
    expect(logoutRes.status).toBe(204);
    expect(seenLogout).toEqual(['cli-ref']);
  });
});
