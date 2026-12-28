import { describe, expect, test } from 'bun:test';
import {
  createGuardContext,
  createRequestContext,
  getRequestLogContext,
  runWithRequestContext,
  TRACE_ID_KEY,
} from '@harnesys/brix';
import { hashToken } from '../../application/identity/hash-token.ts';
import {
  FakeSessions,
  membership,
  membershipsFor,
  ORG_A,
  USER_ID,
  userRecord,
  usersFor,
} from './org-isolation.fixtures.ts';
import { localOpsCredentialParam, SessionGuard } from './session.guard.ts';

describe('local ops ticket routes', () => {
  test('materialize routes are ticket-eligible', () => {
    expect(localOpsCredentialParam('/api/orgs/o-1/sources', 'POST')).toBe('ticket');
    expect(localOpsCredentialParam('/api/orgs/o-1/sources/s-1/prepare', 'POST')).toBe('ticket');
  });

  test('git credential route is key-eligible', () => {
    expect(localOpsCredentialParam('/api/orgs/o-1/sources/s-1/git-credential', 'GET')).toBe('key');
    expect(localOpsCredentialParam('/api/orgs/o-1/sources/s-1/git-credential', 'POST')).toBe(null);
  });

  test('other source routes stay session-only', () => {
    expect(localOpsCredentialParam('/api/orgs/o-1/sources/s-1/prepare', 'GET')).toBe(null);
    expect(localOpsCredentialParam('/api/orgs/o-1/sources/git', 'POST')).toBe(null);
    expect(localOpsCredentialParam('/api/orgs/o-1/sources/s-1/refresh', 'POST')).toBe(null);
    expect(localOpsCredentialParam('/api/orgs/o-1/sources', 'DELETE')).toBe(null);
  });
});

describe('SessionGuard request context actor binding', () => {
  test('attaches userId and orgId to the AsyncLocalStorage request context', async () => {
    const token = 'test-access-token';
    const tokenHash = await hashToken(token);
    const nowIso = new Date().toISOString();
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();

    const sessions = new FakeSessions({
      id: 'sess-1',
      familyId: 'fam-1',
      userId: USER_ID,
      orgId: ORG_A,
      accessHash: tokenHash,
      refreshHash: 'r-hash',
      createdAt: nowIso,
      lastUsedAt: nowIso,
      expiresAt: futureIso,
      absoluteExpiresAt: futureIso,
      revokedAt: null,
      revokedReason: null,
    });
    const memberships = membershipsFor([membership(ORG_A, 'owner')]);
    const users = usersFor([userRecord(USER_ID)]);

    const guard = new SessionGuard(sessions, memberships, users);
    const request = new Request(`http://localhost/api/orgs/${ORG_A}/threads`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const vars: Record<string, unknown> = { [TRACE_ID_KEY]: 'trace-guard' };
    const store = {
      get: (key: string) => vars[key],
      set: (key: string, value: unknown) => {
        vars[key] = value;
      },
    };
    const reqCtx = createRequestContext(request, store);
    const guardCtx = createGuardContext(request, store);

    const logContext = await runWithRequestContext(reqCtx, async () => {
      const ok = await guard.canActivate(guardCtx);
      expect(ok).toBe(true);
      return getRequestLogContext();
    });

    expect(logContext).toEqual({
      traceId: 'trace-guard',
      userId: USER_ID,
      orgId: ORG_A,
    });
  });
});
