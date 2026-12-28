import { describe, expect, test } from 'bun:test';
import { hashToken } from '../../application/identity/hash-token.ts';
import { SessionExpiredException } from '../../domain/identity/identity.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import type { SessionRecord } from '../../domain/identity/session-store.port.ts';
import {
  context,
  expectForbiddenAsync,
  FakeSessions,
  membership,
  membershipsFor,
  ORG_A,
  ORG_B,
  USER_ID,
  userRecord,
  usersFor,
} from './org-isolation.fixtures.ts';
import { PRINCIPAL_CONTEXT_KEY, SessionGuard, TICKET_HEADER_NAME } from './session.guard.ts';
import { ORG_SCOPE_MISMATCH_MESSAGE } from './worker-desk-proxy.ts';

describe('SessionGuard org isolation', () => {
  test('resolves the principal from path org and rejects mismatched headers', async () => {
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
    const guard = new SessionGuard(
      new FakeSessions(session),
      memberships,
      usersFor([userRecord(USER_ID, false)]),
    );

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

  test('local ops ticket routes reject mismatched header and accept path org', async () => {
    const guard = new SessionGuard(new FakeSessions(null), membershipsFor([]), usersFor([]));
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
});

describe('SessionGuard access-token window', () => {
  test('rejects an access token past the 10-minute TTL even when the refresh session is alive', async () => {
    const token = 'test-access-token';
    const accessHash = await hashToken(token);
    const now = Date.now();
    const session: SessionRecord = {
      id: 'session-2',
      familyId: 'family-2',
      userId: USER_ID,
      orgId: ORG_A,
      refreshHash: 'refresh-hash',
      accessHash,
      createdAt: new Date(now - 11 * 60_000).toISOString(),
      lastUsedAt: new Date(now - 11 * 60_000).toISOString(),
      expiresAt: new Date(now + 60 * 60_000).toISOString(),
      absoluteExpiresAt: new Date(now + 60 * 60_000).toISOString(),
      revokedAt: null,
      revokedReason: null,
    };
    const guard = new SessionGuard(
      new FakeSessions(session),
      membershipsFor([membership(ORG_A, 'owner')]),
      usersFor([userRecord(USER_ID, false)]),
    );
    await expect(
      guard.canActivate(
        context(`/api/orgs/${ORG_A}/workflows`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ),
    ).rejects.toBeInstanceOf(SessionExpiredException);
  });
});
