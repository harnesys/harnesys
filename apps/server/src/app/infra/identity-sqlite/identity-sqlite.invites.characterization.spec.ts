import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  createIdentityDbFixture,
  type IdentityDbFixture,
  ORG_1,
  ORG_2,
  T0,
  T1,
  T2,
  T3,
  USER_A,
} from './identity-sqlite.characterization.fixture.ts';
import { UserInviteRepositoryAdapter } from './user-invite-repository.adapter.ts';

let fixture: IdentityDbFixture;
let invites: UserInviteRepositoryAdapter;

beforeEach(() => {
  fixture = createIdentityDbFixture();
  invites = new UserInviteRepositoryAdapter(fixture.provider);
});

afterEach(async () => {
  await fixture.dispose();
});

async function insertInvite(input: {
  id: string;
  orgId?: string;
  code: string;
  capabilities?: string[];
  createdAt: string;
  createdBy?: string;
  expiresAt?: string;
}): Promise<void> {
  await invites.insert({
    id: input.id,
    orgId: input.orgId ?? ORG_1,
    code: input.code,
    codeHash: `hash-${input.code}`,
    capabilities: input.capabilities ?? ['desk.read'],
    createdAt: input.createdAt,
    expiresAt: input.expiresAt ?? T3,
    createdBy: input.createdBy ?? USER_A,
  });
}

describe('user invites', () => {
  test('insert roundtrips the exact unused invite record', async () => {
    await insertInvite({
      id: 'invite-1',
      code: 'code-1',
      capabilities: ['desk.read', 'member.invite'],
      createdAt: T0,
      createdBy: USER_A,
    });

    const expected = {
      id: 'invite-1',
      orgId: ORG_1,
      code: 'code-1',
      codeHash: 'hash-code-1',
      capabilities: ['desk.read', 'member.invite'],
      createdAt: T0,
      expiresAt: T3,
      usedAt: null,
      createdBy: USER_A,
    };
    expect(await invites.findByCodeHash('hash-code-1')).toEqual(expected);
    expect(await invites.findByCodeHash('hash-missing')).toBeNull();
  });

  test('listByOrg returns newest first, includes used invites and skips other orgs', async () => {
    await insertInvite({ id: 'invite-1', code: 'code-1', createdAt: T0 });
    await insertInvite({ id: 'invite-2', code: 'code-2', createdAt: T2 });
    await insertInvite({ id: 'invite-3', orgId: ORG_2, code: 'code-3', createdAt: T1 });
    await invites.markUsed('invite-1', T3);

    const rows = await invites.listByOrg(ORG_1);
    expect(rows.map((row) => row.id)).toEqual(['invite-2', 'invite-1']);
    expect(rows[1]?.usedAt).toBe(T3);
    expect(rows.every((row) => row.orgId === ORG_1)).toBe(true);
    expect(await invites.listByOrg('org-missing')).toEqual([]);
  });

  test('markUsed sets usedAt and leaves the rest of the row untouched', async () => {
    await insertInvite({ id: 'invite-1', code: 'code-1', capabilities: ['a', 'b'], createdAt: T0 });

    expect(await invites.markUsed('invite-1', T1)).toBe(true);
    expect(await invites.findByCodeHash('hash-code-1')).toEqual({
      id: 'invite-1',
      orgId: ORG_1,
      code: 'code-1',
      codeHash: 'hash-code-1',
      capabilities: ['a', 'b'],
      createdAt: T0,
      expiresAt: T3,
      usedAt: T1,
      createdBy: USER_A,
    });

    expect(await invites.markUsed('invite-1', T2)).toBe(false);
    expect((await invites.findByCodeHash('hash-code-1'))?.usedAt).toBe(T1);
  });

  test('remove deletes only unused invites of the matching org', async () => {
    await insertInvite({ id: 'invite-1', code: 'code-1', createdAt: T0 });
    await insertInvite({ id: 'invite-2', code: 'code-2', createdAt: T1 });
    await insertInvite({ id: 'invite-3', orgId: ORG_2, code: 'code-3', createdAt: T1 });
    await invites.markUsed('invite-2', T2);

    expect(await invites.remove(ORG_1, 'invite-1')).toBe(true);
    expect(await invites.findByCodeHash('hash-code-1')).toBeNull();

    expect(await invites.remove(ORG_1, 'invite-2')).toBe(false);
    expect((await invites.findByCodeHash('hash-code-2'))?.usedAt).toBe(T2);

    expect(await invites.remove(ORG_1, 'invite-3')).toBe(false);
    expect((await invites.findByCodeHash('hash-code-3'))?.orgId).toBe(ORG_2);

    expect(await invites.remove(ORG_1, 'invite-missing')).toBe(false);
    expect(await invites.listByOrg(ORG_1)).toHaveLength(1);
    expect(await invites.listByOrg(ORG_2)).toHaveLength(1);
  });

  test('duplicate code hashes are rejected and the original row survives', async () => {
    await insertInvite({ id: 'invite-1', code: 'code-1', createdAt: T0 });

    await expect(insertInvite({ id: 'invite-2', code: 'code-1', createdAt: T1 })).rejects.toThrow();
    expect(await invites.listByOrg(ORG_1)).toHaveLength(1);
    expect((await invites.findByCodeHash('hash-code-1'))?.id).toBe('invite-1');
  });

  test('findByCodeHash does not filter on expiry or usage', async () => {
    await insertInvite({ id: 'invite-1', code: 'code-1', createdAt: T0, expiresAt: T1 });

    const found = await invites.findByCodeHash('hash-code-1');
    expect(found?.expiresAt).toBe(T1);
    expect(found?.usedAt).toBeNull();
    expect(found?.id).toBe('invite-1');
  });
});
