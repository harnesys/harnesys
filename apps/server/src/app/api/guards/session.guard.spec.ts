import { describe, expect, test } from 'bun:test';
import {
  createGuardContext,
  createRequestContext,
  ForbiddenException,
  getRequestLogContext,
  runWithRequestContext,
  TRACE_ID_KEY,
} from '@harnesys/brix';
import { hashToken } from '../../application/identity/hash-token.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import type { ActiveAuthContext, SessionRecord } from '../../domain/identity/session-store.port.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import { OrgAccessOrTicketGuard } from './org-access-or-ticket.guard.ts';
import {
  FakeSessions,
  membership,
  membershipsFor,
  ORG_A,
  ORG_B,
  USER_ID,
  userRecord,
  usersFor,
} from './org-isolation.fixtures.ts';
import { localOpsCredentialParam, PRINCIPAL_CONTEXT_KEY, SessionGuard } from './session.guard.ts';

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

class SingleJoinSessions extends FakeSessions {
  joinCalls = 0;

  constructor(
    private readonly sessionRecord: SessionRecord,
    private readonly userIsHostAdmin: boolean,
    private readonly capabilitiesByOrg: ReadonlyMap<string, string[]>,
  ) {
    super(sessionRecord);
  }

  override async findActiveAuthContext(
    accessHash: string,
    orgId: string,
  ): Promise<ActiveAuthContext | null> {
    this.joinCalls += 1;
    if (this.sessionRecord.accessHash !== accessHash) {
      return null;
    }
    return {
      session: this.sessionRecord,
      userIsHostAdmin: this.userIsHostAdmin,
      membershipCapabilities: orgId !== '' ? (this.capabilitiesByOrg.get(orgId) ?? null) : null,
    };
  }
}

describe('SessionGuard single-JOIN auth and OrgAccessGuard zero-DB fast path', () => {
  test('hashToken returns deterministic SHA-256 hex synchronously', () => {
    expect(hashToken('hello')).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
  });

  test('authenticates in one JOIN query and avoids duplicate membership lookups in OrgAccess guards', async () => {
    const token = 'single-join-token';
    const nowIso = new Date().toISOString();
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();
    const sessions = new SingleJoinSessions(
      {
        id: 'sess-join',
        familyId: 'fam-join',
        userId: USER_ID,
        orgId: ORG_A,
        accessHash: hashToken(token),
        refreshHash: hashToken('refresh-join'),
        createdAt: nowIso,
        lastUsedAt: nowIso,
        expiresAt: futureIso,
        absoluteExpiresAt: futureIso,
        revokedAt: null,
        revokedReason: null,
      },
      false,
      new Map([[ORG_A, [...ROLE_PRESETS.owner, 'host.promote']]]),
    );

    const membershipCalls: string[] = [];
    const memberships = membershipsFor([membership(ORG_A, 'owner')], membershipCalls);
    let userFindCalls = 0;
    const baseUsers = usersFor([userRecord(USER_ID, false)]);
    const countingUsers = Object.create(baseUsers) as typeof baseUsers;
    countingUsers.findById = async (id: string) => {
      userFindCalls += 1;
      return baseUsers.findById(id);
    };

    const sessionGuard = new SessionGuard(sessions, memberships, countingUsers);
    const orgAccessGuard = new OrgAccessGuard(memberships);
    const orgAccessOrTicketGuard = new OrgAccessOrTicketGuard(memberships);

    const memberCtx = createGuardContext(
      new Request(`http://localhost/api/orgs/${ORG_A}/threads`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(await sessionGuard.canActivate(memberCtx)).toBe(true);
    const memberPrincipal = memberCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    expect(memberPrincipal).toEqual({
      kind: 'user',
      userId: USER_ID,
      orgId: ORG_A,
      capabilities: [...ROLE_PRESETS.owner],
      isHostAdmin: false,
      hasMembership: true,
    });
    expect(await orgAccessGuard.canActivate(memberCtx)).toBe(true);
    expect(await orgAccessOrTicketGuard.canActivate(memberCtx)).toBe(true);

    const nonMemberCtx = createGuardContext(
      new Request(`http://localhost/api/orgs/${ORG_B}/threads`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(await sessionGuard.canActivate(nonMemberCtx)).toBe(true);
    const nonMemberPrincipal = nonMemberCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    expect(nonMemberPrincipal).toEqual({
      kind: 'user',
      userId: USER_ID,
      orgId: ORG_B,
      capabilities: [],
      isHostAdmin: false,
      hasMembership: false,
    });
    await expect(orgAccessGuard.canActivate(nonMemberCtx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(orgAccessOrTicketGuard.canActivate(nonMemberCtx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(sessions.joinCalls).toBe(2);
    expect(userFindCalls).toBe(0);
    expect(membershipCalls).toEqual([]);
  });
});
