import { describe, expect, test } from 'bun:test';
import {
  createGuardContext,
  ForbiddenException,
  UnauthorizedException,
  type GuardContext,
} from '@harnesys/brix';
import { hashToken } from '../../application/identity/hash-token.ts';
import { OrgIdRequiredException } from '../../domain/fleet/fleet.error.ts';
import { SessionExpiredException } from '../../domain/identity/identity.error.ts';
import type { MembershipRecord, MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import type { SessionRecord, SessionStore } from '../../domain/identity/session-store.port.ts';
import { resolveOrgIdFromRequest } from '../org-id.ts';
import { DeskReadGuard, DeskWriteGuard } from './desk-access.guard.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import { OrgUpdateGuard } from './org-update.guard.ts';
import { PRINCIPAL_CONTEXT_KEY, SessionGuard, TICKET_HEADER_NAME } from './session.guard.ts';
import {
  ORG_SCOPE_MISMATCH_MESSAGE,
  orgScopeFromRequest,
} from './worker-desk-proxy.ts';

const USER_ID = 'user-1';
const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

function principal(orgId: string, role: keyof typeof ROLE_PRESETS = 'owner'): Principal {
  return {
    kind: 'user',
    userId: USER_ID,
    orgId,
    capabilities: [...ROLE_PRESETS[role]],
  };
}

function context(
  path: string,
  init: {
    method?: string;
    headers?: Headers | Record<string, string>;
    orgId?: string;
    role?: keyof typeof ROLE_PRESETS;
  } = {},
): GuardContext {
  const ctx = createGuardContext(
    new Request(`http://localhost${path}`, { method: init.method, headers: init.headers }),
  );
  if (init.orgId !== undefined) {
    ctx.set(PRINCIPAL_CONTEXT_KEY, principal(init.orgId, init.role ?? 'owner'));
  }
  return ctx;
}

function membershipsFor(records: MembershipRecord[], calls: string[] = []): MembershipRepository {
  return {
    findByUserAndOrg: async (userId: string, orgId: string) => {
      calls.push(`${userId}:${orgId}`);
      return records.find((record) => record.userId === userId && record.orgId === orgId) ?? null;
    },
  } as unknown as MembershipRepository;
}

function membership(orgId: string, role: keyof typeof ROLE_PRESETS): MembershipRecord {
  return {
    userId: USER_ID,
    orgId,
    capabilities: [...ROLE_PRESETS[role]],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function expectForbidden(run: () => unknown, message?: string): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).errorCode).toBe('FORBIDDEN');
    if (message !== undefined) {
      expect((error as Error).message).toBe(message);
    }
    return;
  }
  throw new Error('Expected ForbiddenException');
}

async function expectForbiddenAsync(run: () => Promise<unknown>, message?: string): Promise<void> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).errorCode).toBe('FORBIDDEN');
    if (message !== undefined) {
      expect((error as Error).message).toBe(message);
    }
    return;
  }
  throw new Error('Expected ForbiddenException');
}

describe('org isolation guards (path orgId is source of truth)', () => {
  test('OrgAccessGuard accepts matching header/path, path-only and non-org header routes', async () => {
    const calls: string[] = [];
    const guard = new OrgAccessGuard(
      membershipsFor([membership(ORG_A, 'viewer'), membership(ORG_B, 'viewer')], calls),
    );

    const matched = await guard.canActivate(
      context(`/api/orgs/${ORG_B}/workflows`, {
        headers: { 'x-org-id': ORG_B },
        orgId: ORG_B,
        role: 'viewer',
      }),
    );
    expect(matched).toBe(true);

    const pathOnly = await guard.canActivate(
      context(`/api/orgs/${ORG_A}/workflows`, { orgId: ORG_A, role: 'viewer' }),
    );
    expect(pathOnly).toBe(true);

    const headerOnly = await guard.canActivate(
      context('/api/fleet/nodes', { headers: { 'X-Org-Id': ORG_A }, orgId: ORG_A }),
    );
    expect(headerOnly).toBe(true);

    // Membership is always checked against the path org, never the header.
    expect(calls).toEqual([
      `${USER_ID}:${ORG_B}`,
      `${USER_ID}:${ORG_A}`,
      `${USER_ID}:${ORG_A}`,
    ]);
  });

  test('OrgAccessGuard rejects mismatched header/path even when the user belongs to both orgs', async () => {
    const guard = new OrgAccessGuard(
      membershipsFor([membership(ORG_A, 'owner'), membership(ORG_B, 'owner')]),
    );
    await expectForbiddenAsync(
      () =>
        guard.canActivate(
          context(`/api/orgs/${ORG_B}/workflows`, {
            headers: { 'x-org-id': ORG_A },
            orgId: ORG_A,
          }),
        ),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );
  });

  test('OrgAccessGuard rejects users without membership in the path org', async () => {
    const guard = new OrgAccessGuard(membershipsFor([membership(ORG_A, 'owner')]));
    await expectForbiddenAsync(() =>
      guard.canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': ORG_B },
          orgId: ORG_A,
        }),
      ),
    );
  });

  test('OrgAccessGuard requires an org and a user principal', async () => {
    const guard = new OrgAccessGuard(membershipsFor([membership(ORG_A, 'owner')]));
    await expect(
      guard.canActivate(context('/api/fleet/nodes', { orgId: ORG_A })),
    ).rejects.toBeInstanceOf(OrgIdRequiredException);
    await expect(guard.canActivate(context(`/api/orgs/${ORG_A}/workflows`))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  test('desk read/write guards use path org and reject mismatched headers', () => {
    const mismatchHeaders = { 'x-org-id': ORG_A };
    expect(() =>
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: mismatchHeaders,
          orgId: ORG_B,
          role: 'owner',
        }),
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: mismatchHeaders,
          orgId: ORG_B,
          role: 'owner',
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': ORG_B },
          orgId: ORG_B,
          role: 'viewer',
        }),
      ),
    ).toBe(true);
    expect(
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': ORG_B },
          orgId: ORG_B,
          role: 'operator',
        }),
      ),
    ).toBe(true);
    expect(() =>
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, { orgId: ORG_B, role: 'viewer' }),
      ),
    ).toThrow(ForbiddenException);

    // Requests without X-Org-Id on org-scoped routes keep working from the path.
    expect(
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_A}/workflows`, { orgId: ORG_A, role: 'viewer' }),
      ),
    ).toBe(true);

    // Header-only routes still use the header.
    expect(
      new DeskReadGuard().canActivate(
        context('/api/threads/t-1/attachments', {
          headers: { 'x-org-id': ORG_A },
          orgId: ORG_A,
          role: 'viewer',
        }),
      ),
    ).toBe(true);

    // A principal from a different org cannot satisfy path-org access.
    expectForbidden(() =>
      new DeskWriteGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, { orgId: ORG_A, role: 'owner' }),
      ),
    );
    expectForbidden(() =>
      new DeskReadGuard().canActivate(context(`/api/orgs/${ORG_B}/workflows`, { orgId: ORG_A })),
    );
    expectForbidden(() => new DeskReadGuard().canActivate(context('/api/fleet/nodes', { orgId: ORG_A })));
  });

  test('duplicate or differently-cased headers cannot smuggle another org', () => {
    const headers = new Headers();
    headers.append('X-Org-Id', ORG_A);
    headers.append('x-org-id', ORG_B);
    expect(headers.get('X-Org-Id')).toBe(`${ORG_A}, ${ORG_B}`);
    const scope = orgScopeFromRequest(
      new URL(`http://localhost/api/orgs/${ORG_B}/workflows`),
      headers.get('X-Org-Id'),
    );
    expect(scope.orgId).toBe(ORG_B);
    expect(scope.mismatch).toBe(true);

    // Header-only route: the combined value resolves to no membership instead of one org.
    expectForbidden(() =>
      new DeskReadGuard().canActivate(
        context('/api/fleet/nodes', { headers, orgId: ORG_A, role: 'owner' }),
      ),
    );
    // Org-path route with a differently-cased matching header works.
    expect(
      new DeskReadGuard().canActivate(
        context(`/api/orgs/${ORG_B}/workflows`, {
          headers: { 'x-org-id': `  ${ORG_B}  ` },
          orgId: ORG_B,
          role: 'viewer',
        }),
      ),
    ).toBe(true);
  });

  test('OrgUpdateGuard enforces path org, mismatch rejection and org.update role', () => {
    expect(
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_A}/backup`, {
          headers: { 'x-org-id': ORG_A },
          orgId: ORG_A,
          role: 'owner',
        }),
      ),
    ).toBe(true);
    expect(
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_A}/backup`, { orgId: ORG_A, role: 'admin' }),
      ),
    ).toBe(true);
    expectForbidden(() =>
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_B}/backup`, {
          headers: { 'x-org-id': ORG_A },
          orgId: ORG_A,
          role: 'owner',
        }),
      ),
    );
    expectForbidden(() =>
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_A}/backup`, { orgId: ORG_A, role: 'viewer' }),
      ),
    );
    expectForbidden(() =>
      new OrgUpdateGuard().canActivate(
        context(`/api/orgs/${ORG_B}/backup`, { orgId: ORG_A, role: 'owner' }),
      ),
    );
  });

  test('SessionGuard resolves the principal from path org and rejects mismatched headers', async () => {
    const token = 'test-access-token';
    const accessHash = await hashToken(token);
    const now = Date.now();
    const session: SessionRecord = {
      id: 'session-1',
      familyId: 'family-1',
      userId: USER_ID,
      orgId: ORG_A,
      refreshHash: 'refresh-hash',
      accessHash,
      createdAt: new Date(now - 60_000).toISOString(),
      lastUsedAt: new Date(now - 60_000).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      absoluteExpiresAt: new Date(now + 60_000).toISOString(),
      revokedAt: null,
      revokedReason: null,
    };
    const membershipCalls: string[] = [];
    const memberships = membershipsFor(
      [membership(ORG_A, 'owner'), membership(ORG_B, 'viewer')],
      membershipCalls,
    );
    const sessions = {
      findByAccessHash: async (hash: string) => (hash === accessHash ? session : null),
    } as unknown as SessionStore;
    const guard = new SessionGuard(sessions, memberships);

    const matchedCtx = context(`/api/orgs/${ORG_B}/workflows`, {
      headers: { Authorization: `Bearer ${token}`, 'x-org-id': ORG_B },
    });
    expect(await guard.canActivate(matchedCtx)).toBe(true);
    const matchedPrincipal = matchedCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    expect(matchedPrincipal?.orgId).toBe(ORG_B);
    expect(matchedPrincipal?.kind === 'user' ? matchedPrincipal.capabilities : []).toEqual([
      ...ROLE_PRESETS.viewer,
    ]);

    const pathOnlyCtx = context(`/api/orgs/${ORG_A}/workflows`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(await guard.canActivate(pathOnlyCtx)).toBe(true);
    const pathOnlyPrincipal = pathOnlyCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    expect(pathOnlyPrincipal?.orgId).toBe(ORG_A);
    expect(pathOnlyPrincipal?.kind === 'user' ? pathOnlyPrincipal.capabilities : []).toEqual([
      ...ROLE_PRESETS.owner,
    ]);

    const headerOnlyCtx = context('/api/fleet/nodes', {
      headers: { Authorization: `Bearer ${token}`, 'X-Org-Id': ORG_A },
    });
    expect(await guard.canActivate(headerOnlyCtx)).toBe(true);
    expect(headerOnlyCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY)?.orgId).toBe(ORG_A);

    const mismatchCtx = context(`/api/orgs/${ORG_B}/workflows`, {
      headers: { Authorization: `Bearer ${token}`, 'x-org-id': ORG_A },
    });
    await expectForbiddenAsync(() => guard.canActivate(mismatchCtx), ORG_SCOPE_MISMATCH_MESSAGE);
    expect(mismatchCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY)).toBeUndefined();

    // Unauthenticated requests stay 401 even with a mismatched header.
    const anonymousCtx = context(`/api/orgs/${ORG_B}/workflows`, {
      headers: { 'x-org-id': ORG_A },
    });
    await expect(guard.canActivate(anonymousCtx)).rejects.toBeInstanceOf(SessionExpiredException);
  });

  test('SessionGuard local ops ticket routes reject mismatched header and accept path org', async () => {
    const guard = new SessionGuard({} as SessionStore, membershipsFor([]));
    const ticketHeaders = { [TICKET_HEADER_NAME]: 'local-ticket' };
    expect(
      await guard.canActivate(
        context(`/api/orgs/${ORG_A}/sources`, {
          method: 'POST',
          headers: ticketHeaders,
        }),
      ),
    ).toBe(true);
    expect(
      await guard.canActivate(
        context(`/api/orgs/${ORG_A}/sources`, {
          method: 'POST',
          headers: { ...ticketHeaders, 'x-org-id': ORG_A },
        }),
      ),
    ).toBe(true);
    await expectForbiddenAsync(
      () =>
        guard.canActivate(
          context(`/api/orgs/${ORG_A}/sources`, {
            method: 'POST',
            headers: { ...ticketHeaders, 'x-org-id': ORG_B },
          }),
        ),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );
  });

  test('org id decorators use path org, verify header and keep query fallback off org routes', () => {
    const matched = new Request(`http://localhost/api/orgs/${ORG_B}/workflows`, {
      headers: { 'x-org-id': ORG_B },
    });
    expect(resolveOrgIdFromRequest(matched, { allowQuery: false })).toBe(ORG_B);

    const pathOnly = new Request(`http://localhost/api/orgs/${ORG_B}/workflows`);
    expect(resolveOrgIdFromRequest(pathOnly, { allowQuery: false })).toBe(ORG_B);

    const mismatch = new Request(`http://localhost/api/orgs/${ORG_B}/workflows`, {
      headers: { 'x-org-id': ORG_A },
    });
    expectForbidden(
      () => resolveOrgIdFromRequest(mismatch, { allowQuery: false }),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );
    expectForbidden(
      () => resolveOrgIdFromRequest(mismatch, { allowQuery: true }),
      ORG_SCOPE_MISMATCH_MESSAGE,
    );

    // Non-org path routes keep header/query conventions.
    const headerOnly = new Request('http://localhost/api/threads/t-1/attachments', {
      headers: { 'X-Org-Id': ORG_A },
    });
    expect(resolveOrgIdFromRequest(headerOnly, { allowQuery: false })).toBe(ORG_A);
    const queryOnly = new Request(`http://localhost/api/threads/t-1/attachments?orgId=${ORG_A}`);
    expect(resolveOrgIdFromRequest(queryOnly, { allowQuery: true })).toBe(ORG_A);
    expect(() => resolveOrgIdFromRequest(queryOnly, { allowQuery: false })).toThrow(
      OrgIdRequiredException,
    );

    // Query orgId cannot override an org-scoped path (even without a header).
    const pathWithQuery = new Request(
      `http://localhost/api/orgs/${ORG_B}/workflows?orgId=${ORG_A}`,
    );
    expect(resolveOrgIdFromRequest(pathWithQuery, { allowQuery: true })).toBe(ORG_B);
  });
});
