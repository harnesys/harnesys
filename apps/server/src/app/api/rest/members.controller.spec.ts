import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { buildHono, CONFIG, Container } from '@harnesys/brix';
import { AppConfigSchema } from '../../../config.schema.ts';
import { AcceptUserInviteUseCase } from '../../application/identity/accept-user-invite.use-case.ts';
import { hashToken } from '../../application/identity/hash-token.ts';
import {
  MemoryInvites,
  MemoryMemberships,
  MemoryUsers,
  NOW,
  ORG_A,
  PlainHasher,
  RollbackTransaction,
} from '../../application/identity/identity-privileges.fixture.ts';
import { LoginUseCase } from '../../application/identity/login.use-case.ts';
import { PreviewUserInviteUseCase } from '../../application/identity/preview-user-invite.use-case.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import {
  type LoginAttemptRow,
  LoginAttemptStore,
} from '../../domain/identity/user-repository.port.ts';
import {
  INVITE_ACCEPT_RATE_LIMIT,
  INVITE_PREVIEW_RATE_LIMIT,
  InvitesController,
} from './members.controller.ts';
import { CSRF_COOKIE, REFRESH_COOKIE } from './web-session-auth.ts';

class MemoryAttempts extends LoginAttemptStore {
  readonly rows: LoginAttemptRow[] = [];

  async record(login: string, at: string): Promise<void> {
    this.rows.push({ login, at });
  }

  async listSince(login: string, sinceIso: string): Promise<LoginAttemptRow[]> {
    return this.rows.filter((row) => row.login === login && row.at > sinceIso);
  }

  async clear(login: string): Promise<void> {
    this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => row.login !== login));
  }
}

async function setupInvitesApp(trustedProxies = '') {
  const invites = new MemoryInvites();
  const users = new MemoryUsers();
  const memberships = new MemoryMemberships();
  const attempts = new MemoryAttempts();
  const hasher = new PlainHasher();
  const transactions = new RollbackTransaction(invites, users, memberships);

  await users.insert({
    id: 'u-alice',
    login: 'alice',
    name: 'Alice',
    passwordHash: 'pw$correct-password',
    createdAt: NOW,
  });
  await invites.insert({
    id: 'inv-1',
    orgId: ORG_A,
    code: 'valid-code',
    codeHash: await hashToken('valid-code'),
    capabilities: ROLE_PRESETS.viewer,
    createdAt: NOW,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    createdBy: 'u-owner',
  });

  const previewUseCase = new PreviewUserInviteUseCase(invites);
  const acceptUseCase = new AcceptUserInviteUseCase(
    invites,
    users,
    memberships,
    hasher,
    { append: async () => {} },
    transactions,
    { afterUserWrite: async () => {} } as never,
    attempts,
  );
  const config = AppConfigSchema.parse({
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api' } },
    app: { name: 'Harnesys', version: '0.1.0' },
    harnesys: { trustedProxies },
  });

  const loginCalls: unknown[] = [];
  const app = buildHono({
    modules: [
      {
        module: class InvitesTestModule {},
        controllers: [InvitesController],
        providers: [
          { provide: PreviewUserInviteUseCase, useValue: previewUseCase },
          { provide: AcceptUserInviteUseCase, useValue: acceptUseCase },
          {
            provide: LoginUseCase,
            useValue: {
              execute: async (input: unknown) => {
                loginCalls.push(input);
                return {
                  accessToken: 'invite-acc-1',
                  accessExpiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
                  refreshToken: 'invite-ref-1',
                  refreshExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
                };
              },
            },
          },
          { provide: CONFIG, useValue: config },
        ],
      },
    ],
    container: new Container(),
  });

  return { app, invites, attempts, loginCalls };
}

describe('InvitesController hardening', () => {
  test('rate limits POST /invites/preview per IP and ignores spoofed X-Forwarded-For', async () => {
    const { app } = await setupInvitesApp();
    const attackerServer = {
      requestIP: () => ({ address: '203.0.113.10', family: 'IPv4', port: 50000 }),
    };
    const otherServer = {
      requestIP: () => ({ address: '203.0.113.11', family: 'IPv4', port: 50000 }),
    };

    for (let i = 0; i < INVITE_PREVIEW_RATE_LIMIT; i += 1) {
      const res = await app.fetch(
        new Request('http://127.0.0.1/invites/preview', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            // Attempt to rotate X-Forwarded-For from an untrusted peer.
            'x-forwarded-for': `198.51.100.${i + 1}`,
          },
          body: JSON.stringify({ code: 'missing-code' }),
        }),
        attackerServer,
      );
      expect(res.status).toBe(410);
    }

    const blocked = await app.fetch(
      new Request('http://127.0.0.1/invites/preview', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '198.51.100.250',
        },
        body: JSON.stringify({ code: 'missing-code' }),
      }),
      attackerServer,
    );
    expect(blocked.status).toBe(429);

    const otherIp = await app.fetch(
      new Request('http://127.0.0.1/invites/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'missing-code' }),
      }),
      otherServer,
    );
    expect(otherIp.status).toBe(410);
  });

  test('rate limits POST /invites/accept per IP with 429', async () => {
    const { app } = await setupInvitesApp();
    const clientServer = {
      requestIP: () => ({ address: '203.0.113.20', family: 'IPv4', port: 50000 }),
    };

    for (let i = 0; i < INVITE_ACCEPT_RATE_LIMIT; i += 1) {
      const res = await app.fetch(
        new Request('http://127.0.0.1/invites/accept', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'bad-code', login: `user-${i}`, password: 'secret' }),
        }),
        clientServer,
      );
      expect(res.status).toBe(410);
    }

    const blocked = await app.fetch(
      new Request('http://127.0.0.1/invites/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'bad-code', login: 'user-over', password: 'secret' }),
      }),
      clientServer,
    );
    expect(blocked.status).toBe(429);
  });

  test('POST /invites/accept persists failed password attempts outside rolled-back tx and locks account', async () => {
    const { app, invites, attempts } = await setupInvitesApp('10.0.0.0/8');
    const proxyServer = {
      requestIP: () => ({ address: '10.1.2.3', family: 'IPv4', port: 50000 }),
    };

    for (let i = 0; i < 5; i += 1) {
      const res = await app.fetch(
        new Request('http://127.0.0.1/invites/accept', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '198.51.100.55',
          },
          body: JSON.stringify({ code: 'valid-code', login: 'alice', password: `wrong-${i}` }),
        }),
        proxyServer,
      );
      expect(res.status).toBe(401);
    }

    expect(attempts.rows.filter((row) => row.login === 'alice')).toHaveLength(5);
    expect(attempts.rows.filter((row) => row.login === 'ip:198.51.100.55')).toHaveLength(5);
    expect((await invites.findByCodeHash(await hashToken('valid-code')))?.usedAt).toBeNull();

    const lockedRes = await app.fetch(
      new Request('http://127.0.0.1/invites/accept', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '198.51.100.55',
        },
        body: JSON.stringify({ code: 'valid-code', login: 'alice', password: 'correct-password' }),
      }),
      proxyServer,
    );
    expect(lockedRes.status).toBe(423);
  });

  test('rejects >256 char password, >1024 char login, and >256 char invite code with 400 VALIDATION_ERROR', async () => {
    const { app } = await setupInvitesApp();

    const longPassword = await app.fetch(
      new Request('http://127.0.0.1/invites/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'valid-code', login: 'alice', password: 'p'.repeat(257) }),
      }),
    );
    expect(longPassword.status).toBe(400);
    expect(((await longPassword.json()) as { errorCode?: string }).errorCode).toBe(
      'VALIDATION_ERROR',
    );

    const longLogin = await app.fetch(
      new Request('http://127.0.0.1/invites/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'valid-code', login: 'l'.repeat(1025), password: 'secret' }),
      }),
    );
    expect(longLogin.status).toBe(400);
    expect(((await longLogin.json()) as { errorCode?: string }).errorCode).toBe('VALIDATION_ERROR');

    const longPreviewCode = await app.fetch(
      new Request('http://127.0.0.1/invites/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'c'.repeat(257) }),
      }),
    );
    expect(longPreviewCode.status).toBe(400);
    expect(((await longPreviewCode.json()) as { errorCode?: string }).errorCode).toBe(
      'VALIDATION_ERROR',
    );
  });

  test('POST /invites/web/accept sets HttpOnly refresh cookie + CSRF cookie and omits refreshToken from JSON', async () => {
    const { app, loginCalls } = await setupInvitesApp();

    const res = await app.fetch(
      new Request('https://app.example.com/invites/web/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: 'valid-code',
          login: 'bob',
          password: 'bob-password-123',
        }),
      }),
    );

    expect(res.status).toBe(201);
    expect(loginCalls).toHaveLength(1);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.orgId).toBe(ORG_A);
    expect(typeof body.userId).toBe('string');
    expect(body.accessToken).toBe('invite-acc-1');
    expect(typeof body.accessExpiresAt).toBe('string');
    expect('refreshToken' in body).toBe(false);
    expect('refreshExpiresAt' in body).toBe(false);

    const setCookies = res.headers.getSetCookie();
    const refreshCookie = setCookies.find((entry) => entry.startsWith(`${REFRESH_COOKIE}=`));
    const csrfCookie = setCookies.find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));
    expect(refreshCookie).toContain(`${REFRESH_COOKIE}=invite-ref-1;`);
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Strict');
    expect(refreshCookie).toContain('Path=/api/session');
    expect(refreshCookie).toContain('Secure');
    expect(csrfCookie).toBeDefined();
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('SameSite=Strict');
    expect(csrfCookie).toContain('Secure');
  });

  test('POST /invites/accept stays backward-compatible and does not set session cookies', async () => {
    const { app, loginCalls } = await setupInvitesApp();

    const res = await app.fetch(
      new Request('http://127.0.0.1/invites/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: 'valid-code',
          login: 'carol',
          password: 'carol-password-123',
        }),
      }),
    );

    expect(res.status).toBe(201);
    expect(loginCalls).toHaveLength(0);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.orgId).toBe(ORG_A);
    expect(typeof body.userId).toBe('string');
    expect('accessToken' in body).toBe(false);
    expect('refreshToken' in body).toBe(false);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});
