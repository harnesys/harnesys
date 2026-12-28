import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import {
  MemoryMemberships,
  makePrincipal,
  makeRemoveUseCase,
  makeUpdateUseCase,
  NOW,
  ORG_A,
} from './identity-privileges.fixture.ts';

describe('UpdateMembershipUseCase privilege ceiling', () => {
  test('admin cannot grant ROLE_PRESETS.owner (org.delete) to self or another member', async () => {
    const memberships = new MemoryMemberships([
      { userId: 'u-owner', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-admin', orgId: ORG_A, capabilities: ROLE_PRESETS.admin, updatedAt: NOW },
      { userId: 'u-operator', orgId: ORG_A, capabilities: ROLE_PRESETS.operator, updatedAt: NOW },
    ]);
    const useCase = makeUpdateUseCase(memberships);
    const adminPrincipal = makePrincipal('u-admin', ROLE_PRESETS.admin);

    await expect(
      useCase.execute({
        principal: adminPrincipal,
        orgId: ORG_A,
        userId: 'u-admin',
        capabilities: [...ROLE_PRESETS.owner],
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      useCase.execute({
        principal: adminPrincipal,
        orgId: ORG_A,
        userId: 'u-operator',
        capabilities: [...ROLE_PRESETS.owner],
      }),
    ).rejects.toThrow(ForbiddenException);

    expect((await memberships.findByUserAndOrg('u-admin', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.admin,
    );
    expect((await memberships.findByUserAndOrg('u-operator', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.operator,
    );
  });

  test('host.promote cannot be granted via org membership even by owner, host admin, or agent', async () => {
    const memberships = new MemoryMemberships([
      { userId: 'u-owner', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-operator', orgId: ORG_A, capabilities: ROLE_PRESETS.operator, updatedAt: NOW },
    ]);
    const useCase = makeUpdateUseCase(memberships);

    await expect(
      useCase.execute({
        principal: makePrincipal('u-owner', ROLE_PRESETS.owner, false),
        orgId: ORG_A,
        userId: 'u-operator',
        capabilities: [...ROLE_PRESETS.owner, 'host.promote'],
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      useCase.execute({
        principal: makePrincipal('u-host', [...ROLE_PRESETS.owner, 'host.promote'], true),
        orgId: ORG_A,
        userId: 'u-operator',
        capabilities: [...ROLE_PRESETS.owner, 'host.promote'],
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      useCase.execute({
        orgId: ORG_A,
        userId: 'u-operator',
        capabilities: [...ROLE_PRESETS.operator, 'host.promote'],
        actorAgentId: 'agent-1',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  test('admin cannot modify or demote an owner', async () => {
    const memberships = new MemoryMemberships([
      { userId: 'u-owner-1', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-owner-2', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-admin', orgId: ORG_A, capabilities: ROLE_PRESETS.admin, updatedAt: NOW },
    ]);
    const useCase = makeUpdateUseCase(memberships);

    await expect(
      useCase.execute({
        principal: makePrincipal('u-admin', ROLE_PRESETS.admin),
        orgId: ORG_A,
        userId: 'u-owner-1',
        capabilities: [...ROLE_PRESETS.viewer],
      }),
    ).rejects.toThrow(ForbiddenException);

    expect((await memberships.findByUserAndOrg('u-owner-1', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.owner,
    );
  });

  test('owner can manage admin, operator, viewer, and another owner (even with legacy host.promote row)', async () => {
    const memberships = new MemoryMemberships([
      { userId: 'u-owner-1', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      {
        userId: 'u-owner-2',
        orgId: ORG_A,
        capabilities: [...ROLE_PRESETS.owner, 'host.promote'],
        updatedAt: NOW,
      },
      { userId: 'u-admin', orgId: ORG_A, capabilities: ROLE_PRESETS.admin, updatedAt: NOW },
      { userId: 'u-viewer', orgId: ORG_A, capabilities: ROLE_PRESETS.viewer, updatedAt: NOW },
    ]);
    const useCase = makeUpdateUseCase(memberships);
    const ownerPrincipal = makePrincipal('u-owner-1', ROLE_PRESETS.owner);

    await useCase.execute({
      principal: ownerPrincipal,
      orgId: ORG_A,
      userId: 'u-viewer',
      capabilities: [...ROLE_PRESETS.operator],
    });
    await useCase.execute({
      principal: ownerPrincipal,
      orgId: ORG_A,
      userId: 'u-admin',
      capabilities: [...ROLE_PRESETS.owner],
    });
    await useCase.execute({
      principal: ownerPrincipal,
      orgId: ORG_A,
      userId: 'u-owner-2',
      capabilities: [...ROLE_PRESETS.admin],
    });

    expect((await memberships.findByUserAndOrg('u-viewer', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.operator,
    );
    expect((await memberships.findByUserAndOrg('u-admin', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.owner,
    );
    expect((await memberships.findByUserAndOrg('u-owner-2', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.admin,
    );
  });
});

describe('RemoveMembershipUseCase privilege ceiling', () => {
  test('admin cannot remove an owner even when another owner exists', async () => {
    const memberships = new MemoryMemberships([
      { userId: 'u-owner-1', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-owner-2', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-admin', orgId: ORG_A, capabilities: ROLE_PRESETS.admin, updatedAt: NOW },
    ]);
    const useCase = makeRemoveUseCase(memberships);

    await expect(
      useCase.execute({
        principal: makePrincipal('u-admin', ROLE_PRESETS.admin),
        orgId: ORG_A,
        userId: 'u-owner-1',
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(await memberships.findByUserAndOrg('u-owner-1', ORG_A)).not.toBeNull();
  });

  test('owner can remove operator and another owner; host admin can remove an owner', async () => {
    const memberships = new MemoryMemberships([
      { userId: 'u-owner-1', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-owner-2', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-owner-3', orgId: ORG_A, capabilities: ROLE_PRESETS.owner, updatedAt: NOW },
      { userId: 'u-operator', orgId: ORG_A, capabilities: ROLE_PRESETS.operator, updatedAt: NOW },
    ]);
    const useCase = makeRemoveUseCase(memberships);

    await useCase.execute({
      principal: makePrincipal('u-owner-1', ROLE_PRESETS.owner),
      orgId: ORG_A,
      userId: 'u-operator',
    });
    await useCase.execute({
      principal: makePrincipal('u-owner-1', ROLE_PRESETS.owner),
      orgId: ORG_A,
      userId: 'u-owner-2',
    });
    await useCase.execute({
      principal: makePrincipal('u-host', [...ROLE_PRESETS.admin, 'host.promote'], true),
      orgId: ORG_A,
      userId: 'u-owner-3',
    });

    expect((await memberships.listByOrg(ORG_A)).map((row) => row.userId)).toEqual(['u-owner-1']);
  });
});
