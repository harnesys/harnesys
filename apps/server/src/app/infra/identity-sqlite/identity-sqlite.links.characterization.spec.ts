import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { IdentityLinkConflictException } from '../../domain/identity/identity.error.ts';
import { IdentityLinkAdapter } from './identity-link.adapter.ts';
import {
  createIdentityDbFixture,
  type IdentityDbFixture,
  seedUser,
  T0,
  T1,
  T2,
  T3,
  USER_A,
  USER_B,
} from './identity-sqlite.characterization.fixture.ts';

let fixture: IdentityDbFixture;
let links: IdentityLinkAdapter;

beforeEach(async () => {
  fixture = createIdentityDbFixture();
  await seedUser(fixture.provider, USER_A);
  await seedUser(fixture.provider, USER_B);
  links = new IdentityLinkAdapter(fixture.provider);
});

afterEach(async () => {
  await fixture.dispose();
});

describe('identity links', () => {
  test('link creates the exact record resolvable both ways', async () => {
    expect(
      await links.link({ userId: USER_A, provider: 'telegram', providerUserId: 'tg-42', at: T0 }),
    ).toEqual({
      userId: USER_A,
      provider: 'telegram',
      providerUserId: 'tg-42',
      displayName: null,
      handle: null,
      createdAt: T0,
      updatedAt: T0,
    });
    expect((await links.findByIdentity('telegram', 'tg-42'))?.userId).toBe(USER_A);
    expect((await links.findForUser(USER_A, 'telegram'))?.providerUserId).toBe('tg-42');
    expect(await links.listByUser(USER_A)).toHaveLength(1);
    expect(await links.findByIdentity('telegram', 'missing')).toBeNull();
    expect(await links.findForUser(USER_A, 'discord')).toBeNull();
  });

  test('relinking the same user and provider updates the row and drops the old identity', async () => {
    await links.link({
      userId: USER_A,
      provider: 'telegram',
      providerUserId: 'tg-42',
      displayName: 'Alice',
      handle: 'alice',
      at: T0,
    });
    expect(
      await links.link({
        userId: USER_A,
        provider: 'telegram',
        providerUserId: 'tg-43',
        displayName: 'Alice B',
        handle: 'alice_b',
        at: T1,
      }),
    ).toEqual({
      userId: USER_A,
      provider: 'telegram',
      providerUserId: 'tg-43',
      displayName: 'Alice B',
      handle: 'alice_b',
      createdAt: T0,
      updatedAt: T1,
    });
    expect(await links.findByIdentity('telegram', 'tg-42')).toBeNull();
    expect((await links.findByIdentity('telegram', 'tg-43'))?.userId).toBe(USER_A);
    expect(await links.listByUser(USER_A)).toHaveLength(1);
  });

  test('a provider identity owned by another user is rejected without writes', async () => {
    await links.link({ userId: USER_A, provider: 'telegram', providerUserId: 'tg-42', at: T0 });

    await expect(
      links.link({ userId: USER_B, provider: 'telegram', providerUserId: 'tg-42', at: T1 }),
    ).rejects.toThrow(IdentityLinkConflictException);
    expect(await links.listByUser(USER_B)).toEqual([]);
    expect((await links.findForUser(USER_A, 'telegram'))?.providerUserId).toBe('tg-42');
  });

  test('unlink removes exactly one user-provider pair and is idempotent', async () => {
    await links.link({ userId: USER_A, provider: 'telegram', providerUserId: 'tg-42', at: T0 });
    await links.link({ userId: USER_A, provider: 'discord', providerUserId: 'dc-1', at: T0 });
    await links.link({ userId: USER_B, provider: 'telegram', providerUserId: 'tg-77', at: T0 });

    await links.unlink(USER_A, 'telegram');
    expect(await links.findForUser(USER_A, 'telegram')).toBeNull();
    expect(await links.findByIdentity('telegram', 'tg-42')).toBeNull();
    expect(await links.findForUser(USER_A, 'discord')).not.toBeNull();
    expect(await links.findForUser(USER_B, 'telegram')).not.toBeNull();

    await links.unlink(USER_A, 'telegram');
    expect(await links.listByUser(USER_A)).toHaveLength(1);
  });
});

describe('identity link codes', () => {
  test('a valid code is consumed once and expires at its exact boundary', async () => {
    await links.issueCode({
      userId: USER_A,
      provider: 'telegram',
      codeHash: 'code-valid',
      expiresAt: T2,
      at: T0,
    });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'code-valid', at: T1 }),
    ).toEqual({
      userId: USER_A,
    });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'code-valid', at: T1 }),
    ).toBeNull();

    await links.issueCode({
      userId: USER_A,
      provider: 'telegram',
      codeHash: 'code-boundary',
      expiresAt: T1,
      at: T0,
    });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'code-boundary', at: T1 }),
    ).toBeNull();
  });

  test('a code issued for one provider is not consumed by another provider', async () => {
    await links.issueCode({
      userId: USER_A,
      provider: 'telegram',
      codeHash: 'code-1',
      expiresAt: T2,
      at: T0,
    });

    expect(await links.consumeCode({ provider: 'discord', codeHash: 'code-1', at: T1 })).toBeNull();
    expect(await links.consumeCode({ provider: 'telegram', codeHash: 'code-1', at: T1 })).toEqual({
      userId: USER_A,
    });
  });

  test('issuing a code replaces only that user-provider code', async () => {
    await links.issueCode({
      userId: USER_A,
      provider: 'telegram',
      codeHash: 'code-1',
      expiresAt: T2,
      at: T0,
    });
    await links.issueCode({
      userId: USER_B,
      provider: 'telegram',
      codeHash: 'code-2',
      expiresAt: T2,
      at: T0,
    });
    await links.issueCode({
      userId: USER_A,
      provider: 'telegram',
      codeHash: 'code-3',
      expiresAt: T3,
      at: T1,
    });

    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'code-1', at: T1 }),
    ).toBeNull();
    expect(await links.consumeCode({ provider: 'telegram', codeHash: 'code-2', at: T1 })).toEqual({
      userId: USER_B,
    });
    expect(await links.consumeCode({ provider: 'telegram', codeHash: 'code-3', at: T1 })).toEqual({
      userId: USER_A,
    });
  });
});
