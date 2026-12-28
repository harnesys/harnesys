import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { buildHono, Container } from '@harnesys/brix';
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
import { UpdateProfileUseCase } from '../../application/identity/update-profile.use-case.ts';
import {
  hasForwardedHeader,
  isAllowedOwnerInitOrigin,
  isSecureRequest,
  SessionController,
} from './session.controller.ts';

describe('refresh cookie Secure flag', () => {
  test('uses HTTPS directly or behind a TLS-terminating proxy', () => {
    expect(isSecureRequest('https:', null)).toBe(true);
    expect(isSecureRequest('http:', 'https')).toBe(true);
    expect(isSecureRequest('http:', 'https, http')).toBe(true);
  });

  test('stays false for plain HTTP requests', () => {
    expect(isSecureRequest('http:', null)).toBe(false);
    expect(isSecureRequest('http:', 'http')).toBe(false);
  });
});

describe('owner/init origin and proxy header guards', () => {
  test('hasForwardedHeader detects X-Forwarded-For and Forwarded headers', () => {
    expect(hasForwardedHeader(new Headers())).toBe(false);
    expect(hasForwardedHeader(new Headers({ 'x-forwarded-for': '203.0.113.10' }))).toBe(true);
    expect(hasForwardedHeader(new Headers({ 'x-forwarded-for': '' }))).toBe(true);
    expect(hasForwardedHeader(new Headers({ forwarded: 'for=203.0.113.10' }))).toBe(true);
    expect(hasForwardedHeader(new Headers({ forwarded: '' }))).toBe(true);
  });

  test('isAllowedOwnerInitOrigin permits absent, loopback, and Tauri origins and rejects all others', () => {
    for (const origin of [
      null,
      'http://localhost',
      'http://localhost:5173',
      'https://localhost:5173',
      'http://127.0.0.1',
      'http://127.0.0.1:47474',
      'https://127.0.0.1:47474',
      'http://[::1]',
      'http://[::1]:5173',
      'https://[::1]:5173',
      'tauri://localhost',
      'http://tauri.localhost',
      'https://tauri.localhost',
    ]) {
      expect(isAllowedOwnerInitOrigin(origin)).toBe(true);
    }

    for (const origin of [
      '',
      'null',
      'https://evil.example.com',
      'http://localhost.evil.com',
      'http://preview-abc.localhost:47474',
      'http://192.168.1.5:3000',
      'http://127.0.0.1:47474/path',
      'javascript:alert(1)',
    ]) {
      expect(isAllowedOwnerInitOrigin(origin)).toBe(false);
    }
  });

  test('POST /session/owner/init enforces loopback peer, rejects forwarded headers and non-loopback origins', async () => {
    const calls: unknown[] = [];
    const container = new Container();
    const noop = {};
    const app = buildHono({
      modules: [
        {
          module: class SessionTestModule {},
          controllers: [SessionController],
          providers: [
            { provide: LoginUseCase, useValue: noop },
            { provide: RefreshSessionUseCase, useValue: noop },
            { provide: LogoutUseCase, useValue: noop },
            { provide: IssueNodeTicketUseCase, useValue: noop },
            {
              provide: InitOwnerUseCase,
              useValue: {
                execute: async (body: unknown) => {
                  calls.push(body);
                  return { userId: 'owner-1' };
                },
              },
            },
            { provide: OwnerStatusUseCase, useValue: noop },
            { provide: ChangePasswordUseCase, useValue: noop },
            { provide: ListSessionsUseCase, useValue: noop },
            { provide: RevokeSessionUseCase, useValue: noop },
            { provide: RevokeAllSessionsUseCase, useValue: noop },
            { provide: GetCurrentUserUseCase, useValue: noop },
            { provide: UpdateProfileUseCase, useValue: noop },
          ],
        },
      ],
      container,
    });

    const loopbackServer = {
      requestIP: () => ({ address: '127.0.0.1', family: 'IPv4', port: 54321 }),
    };
    const remoteServer = {
      requestIP: () => ({ address: '203.0.113.5', family: 'IPv4', port: 54321 }),
    };
    const validBody = JSON.stringify({
      login: 'owner',
      name: 'Owner',
      password: 'strong-password-123',
    });

    const sendInit = (headers: Record<string, string>, server: object = loopbackServer) =>
      app.fetch(
        new Request('http://127.0.0.1:47474/session/owner/init', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: validBody,
        }),
        server,
      );

    expect((await sendInit({}, remoteServer)).status).toBe(403);
    expect((await sendInit({ 'x-forwarded-for': '127.0.0.1' })).status).toBe(403);
    expect((await sendInit({ forwarded: 'for=127.0.0.1' })).status).toBe(403);
    expect((await sendInit({ origin: 'https://evil.example.com' })).status).toBe(403);
    expect((await sendInit({ origin: 'null' })).status).toBe(403);
    expect((await sendInit({ origin: 'http://localhost.evil.com' })).status).toBe(403);
    expect(calls).toHaveLength(0);

    expect((await sendInit({})).status).toBe(201);
    expect((await sendInit({ origin: 'http://localhost:5173' })).status).toBe(201);
    expect((await sendInit({ origin: 'tauri://localhost' })).status).toBe(201);
    expect((await sendInit({ origin: 'https://tauri.localhost' })).status).toBe(201);
    expect(calls).toHaveLength(4);
  });
});
