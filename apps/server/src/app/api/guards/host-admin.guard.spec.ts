import { describe, expect, test } from 'bun:test';
import { UnauthorizedException } from '@harnesys/brix';
import { PAIR_TOKEN_HEADER } from '../../application/fleet/pair-bootstrap-token.service.ts';
import { hashToken } from '../../application/identity/hash-token.ts';
import { SessionExpiredException } from '../../domain/identity/identity.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS, roleFromCapabilities } from '../../domain/identity/role-presets.ts';
import type { SessionRecord } from '../../domain/identity/session-store.port.ts';
import { AddonHostAdminGuard } from './addon-host-admin.guard.ts';
import { HostAdminGuard } from './host-admin.guard.ts';
import {
  context,
  expectForbidden,
  FakeSessions,
  membership,
  membershipsFor,
  ORG_A,
  USER_ID,
  userRecord,
  usersFor,
} from './org-isolation.fixtures.ts';
import { PRINCIPAL_CONTEXT_KEY, SessionGuard } from './session.guard.ts';

async function liveSession(token: string, userId = USER_ID): Promise<SessionRecord> {
  const now = Date.now();
  return {
    id: 'session-host-admin',
    familyId: 'family-host-admin',
    userId,
    orgId: ORG_A,
    refreshHash: 'refresh-hash',
    accessHash: await hashToken(token),
    createdAt: new Date(now - 60_000).toISOString(),
    lastUsedAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    absoluteExpiresAt: new Date(now + 60_000).toISOString(),
    revokedAt: null,
    revokedReason: null,
  };
}

describe('HostAdminGuard & AddonHostAdminGuard', () => {
  test('accept host-admin users and reject non-host-admin owners, viewers, and missing principals', () => {
    const guards = [new HostAdminGuard(), new AddonHostAdminGuard()];
    for (const guard of guards) {
      expect(
        guard.canActivate(context('/api/orgs', { orgId: '', role: 'viewer', isHostAdmin: true })),
      ).toBe(true);
      expect(
        guard.canActivate(
          context('/api/addons/packages', { orgId: ORG_A, role: 'owner', isHostAdmin: true }),
        ),
      ).toBe(true);

      expectForbidden(
        () =>
          guard.canActivate(
            context('/api/orgs', { orgId: ORG_A, role: 'owner', isHostAdmin: false }),
          ),
        'Host admin role required',
      );
      expectForbidden(
        () =>
          guard.canActivate(
            context('/api/orgs', { orgId: ORG_A, role: 'viewer', isHostAdmin: false }),
          ),
        'Host admin role required',
      );
      expect(() => guard.canActivate(context('/api/orgs'))).toThrow(UnauthorizedException);
    }
  });
});

describe('ROLE_PRESETS and SessionGuard host-admin capability derivation', () => {
  test('ROLE_PRESETS.owner does not include host.promote and roleFromCapabilities ignores derived host.promote', () => {
    expect(ROLE_PRESETS.owner).not.toContain('host.promote');
    expect(roleFromCapabilities([...ROLE_PRESETS.owner])).toBe('owner');
    expect(roleFromCapabilities([...ROLE_PRESETS.owner, 'host.promote'])).toBe('owner');
    expect(roleFromCapabilities([...ROLE_PRESETS.viewer, 'host.promote'])).toBe('viewer');
    expect(roleFromCapabilities(['host.promote'])).toBe('custom');
  });

  test('SessionGuard derives host.promote strictly from user.isHostAdmin and strips legacy membership host.promote', async () => {
    const token = 'access-token-1';
    const session = await liveSession(token);
    const legacyOwnerMembership = {
      ...membership(ORG_A, 'owner'),
      capabilities: [...ROLE_PRESETS.owner, 'host.promote'],
    };

    const nonHostAdminGuard = new SessionGuard(
      new FakeSessions(session),
      membershipsFor([legacyOwnerMembership]),
      usersFor([userRecord(USER_ID, false)]),
    );
    const nonAdminCtx = context(`/api/orgs/${ORG_A}/workflows`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(await nonHostAdminGuard.canActivate(nonAdminCtx)).toBe(true);
    const nonAdminPrincipal = nonAdminCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    expect(nonAdminPrincipal?.kind).toBe('user');
    if (nonAdminPrincipal?.kind === 'user') {
      expect(nonAdminPrincipal.isHostAdmin).toBe(false);
      expect(nonAdminPrincipal.capabilities).not.toContain('host.promote');
    }

    const hostAdminGuard = new SessionGuard(
      new FakeSessions(session),
      membershipsFor([membership(ORG_A, 'viewer')]),
      usersFor([userRecord(USER_ID, true)]),
    );
    const adminCtx = context(`/api/orgs/${ORG_A}/workflows`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(await hostAdminGuard.canActivate(adminCtx)).toBe(true);
    const adminPrincipal = adminCtx.get<Principal>(PRINCIPAL_CONTEXT_KEY);
    expect(adminPrincipal?.kind).toBe('user');
    if (adminPrincipal?.kind === 'user') {
      expect(adminPrincipal.isHostAdmin).toBe(true);
      expect(adminPrincipal.capabilities).toContain('host.promote');
    }
  });

  test('SessionGuard admits unauthenticated POST /api/discovery/pair only when pair token header is present', async () => {
    const guard = new SessionGuard(new FakeSessions(null), membershipsFor([]), usersFor([]));

    await expect(
      guard.canActivate(context('/api/discovery/pair', { method: 'POST' })),
    ).rejects.toBeInstanceOf(SessionExpiredException);

    const bootstrapCtx = context('/api/discovery/pair', {
      method: 'POST',
      headers: { [PAIR_TOKEN_HEADER]: 'bootstrap-secret' },
    });
    expect(await guard.canActivate(bootstrapCtx)).toBe(true);
    expect(bootstrapCtx.get(PRINCIPAL_CONTEXT_KEY)).toBeUndefined();

    await expect(
      guard.canActivate(
        context('/api/discovery/retarget', {
          method: 'POST',
          headers: { [PAIR_TOKEN_HEADER]: 'bootstrap-secret' },
        }),
      ),
    ).rejects.toBeInstanceOf(SessionExpiredException);
  });
});
