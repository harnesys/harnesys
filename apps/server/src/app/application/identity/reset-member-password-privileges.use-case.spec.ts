import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import {
  MemoryMemberships,
  MemorySessions,
  MemoryUsers,
  makePrincipal,
  NOW,
  ORG_A,
  ORG_B,
  PlainHasher,
} from './identity-privileges.fixture.ts';
import { ResetMemberPasswordUseCase } from './reset-member-password.use-case.ts';

async function setupReset() {
  const memberships = new MemoryMemberships([
    { userId: 'u-operator', orgId: ORG_A, capabilities: ROLE_PRESETS.operator, updatedAt: NOW },
    { userId: 'u-viewer', orgId: ORG_A, capabilities: ROLE_PRESETS.viewer, updatedAt: NOW },
    { userId: 'u-owner', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
    { userId: 'u-host-admin', orgId: ORG_A, capabilities: ROLE_PRESETS.viewer, updatedAt: NOW },
  ]);
  const users = new MemoryUsers();
  await users.insert({
    id: 'u-operator',
    login: 'op',
    name: 'Op',
    passwordHash: 'pw$op-old',
    createdAt: NOW,
  });
  await users.insert({
    id: 'u-viewer',
    login: 'vic',
    name: 'Vic',
    passwordHash: 'pw$vic-old',
    createdAt: NOW,
  });
  await users.insert({
    id: 'u-owner',
    login: 'owen',
    name: 'Owen',
    passwordHash: 'pw$owner-old',
    createdAt: NOW,
  });
  await users.insert({
    id: 'u-host-admin',
    login: 'root',
    name: 'Root',
    passwordHash: 'pw$host-old',
    isHostAdmin: true,
    createdAt: NOW,
  });
  const sessions = new MemorySessions();
  sessions.record('s-op', 'u-operator');
  sessions.record('s-owner', 'u-owner');
  sessions.record('s-host', 'u-host-admin');
  const reset = new ResetMemberPasswordUseCase(memberships, users, sessions, new PlainHasher(), {
    append: async () => {},
  });
  return { memberships, users, sessions, reset };
}

describe('ResetMemberPasswordUseCase privilege and multi-org restrictions', () => {
  test('admin can reset password of a single-org operator or viewer', async () => {
    const app = await setupReset();
    const admin = makePrincipal('u-admin', ROLE_PRESETS.admin);

    const opReset = await app.reset.execute({
      principal: admin,
      orgId: ORG_A,
      userId: 'u-operator',
      now: NOW,
    });
    expect(opReset.temporaryPassword).toMatch(/^[a-z2-9]{20}$/);

    const viewerReset = await app.reset.execute({
      principal: admin,
      orgId: ORG_A,
      userId: 'u-viewer',
      now: NOW,
    });
    expect(viewerReset.temporaryPassword).toMatch(/^[a-z2-9]{20}$/);
  });

  test('admin cannot reset password of an owner or host admin; non-host-admin owner cannot reset host admin', async () => {
    const app = await setupReset();
    const admin = makePrincipal('u-admin', ROLE_PRESETS.admin, false);
    const owner = makePrincipal('u-owner-caller', ROLE_PRESETS.owner, false);

    await expect(
      app.reset.execute({ principal: admin, orgId: ORG_A, userId: 'u-owner', now: NOW }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      app.reset.execute({ principal: admin, orgId: ORG_A, userId: 'u-host-admin', now: NOW }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      app.reset.execute({ principal: owner, orgId: ORG_A, userId: 'u-host-admin', now: NOW }),
    ).rejects.toThrow(ForbiddenException);

    expect((await app.users.findById('u-owner'))?.passwordHash).toBe('pw$owner-old');
    expect((await app.users.findById('u-host-admin'))?.passwordHash).toBe('pw$host-old');
    expect(app.sessions.rows.find((row) => row.id === 's-owner')?.revokedAt).toBeNull();
    expect(app.sessions.rows.find((row) => row.id === 's-host')?.revokedAt).toBeNull();
  });

  test('non-host-admin cannot reset password of a multi-org user, but host admin can', async () => {
    const app = await setupReset();
    await app.memberships.upsert({
      userId: 'u-operator',
      orgId: ORG_B,
      capabilities: ROLE_PRESETS.owner,
      updatedAt: NOW,
    });

    await expect(
      app.reset.execute({
        principal: makePrincipal('u-admin', ROLE_PRESETS.admin, false),
        orgId: ORG_A,
        userId: 'u-operator',
        now: NOW,
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      app.reset.execute({
        principal: makePrincipal('u-owner', ROLE_PRESETS.owner, false),
        orgId: ORG_A,
        userId: 'u-operator',
        now: NOW,
      }),
    ).rejects.toThrow(ForbiddenException);

    expect((await app.users.findById('u-operator'))?.passwordHash).toBe('pw$op-old');
    expect(app.sessions.rows.find((row) => row.id === 's-op')?.revokedAt).toBeNull();

    const result = await app.reset.execute({
      principal: makePrincipal('u-host', [...ROLE_PRESETS.admin, 'host.promote'], true),
      orgId: ORG_A,
      userId: 'u-operator',
      now: NOW,
    });
    expect(result.userId).toBe('u-operator');
    expect(result.temporaryPassword).toMatch(/^[a-z2-9]{20}$/);
    expect((await app.users.findById('u-operator'))?.passwordHash).toBe(
      `pw$${result.temporaryPassword}`,
    );
    expect(app.sessions.rows.find((row) => row.id === 's-op')?.revokedReason).toBe(
      'password_reset',
    );
  });
});
