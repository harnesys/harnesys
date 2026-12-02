import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IdentityLinkConflictException } from '../../domain/identity/identity.error.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { IdentityLinkAdapter } from './identity-link.adapter.ts';
import { UserRepositoryAdapter } from './user-repository.adapter.ts';

let home = '';

function layout(): HostFsLayoutPort {
  return {
    identityDbPath: () => join(home, 'identity.db'),
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
  } as HostFsLayoutPort;
}

async function seedUser(id: string): Promise<void> {
  await new UserRepositoryAdapter(layout()).insert({
    id,
    login: id,
    name: id,
    passwordHash: 'hash',
    createdAt: new Date().toISOString(),
  });
}

describe('IdentityLinkAdapter', () => {
  beforeEach(async () => {
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
    home = mkdtempSync(join(tmpdir(), 'harnesys-link-'));
    await seedUser('user-1');
    await seedUser('user-2');
  });

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('links a provider identity and resolves it both ways', async () => {
    const links = new IdentityLinkAdapter(layout());
    const at = new Date().toISOString();
    await links.link({ userId: 'user-1', provider: 'telegram', providerUserId: '42', at });

    expect((await links.findByIdentity('telegram', '42'))?.userId).toBe('user-1');
    expect((await links.findForUser('user-1', 'telegram'))?.providerUserId).toBe('42');
    expect(await links.listByUser('user-1')).toHaveLength(1);
  });

  test('stores the provider profile label with the link', async () => {
    const links = new IdentityLinkAdapter(layout());
    const at = new Date().toISOString();
    await links.link({
      userId: 'user-1',
      provider: 'telegram',
      providerUserId: '42',
      displayName: 'Alice Adams',
      handle: 'alice',
      at,
    });

    const found = await links.findForUser('user-1', 'telegram');
    expect(found?.displayName).toBe('Alice Adams');
    expect(found?.handle).toBe('alice');

    await links.link({
      userId: 'user-1',
      provider: 'telegram',
      providerUserId: '42',
      displayName: 'Alice A.',
      handle: 'alice_new',
      at,
    });

    const updated = await links.findForUser('user-1', 'telegram');
    expect(updated?.displayName).toBe('Alice A.');
    expect(updated?.handle).toBe('alice_new');
  });

  test('relinks the same user and replays the previous provider id', async () => {
    const links = new IdentityLinkAdapter(layout());
    const at = new Date().toISOString();
    await links.link({ userId: 'user-1', provider: 'telegram', providerUserId: '42', at });
    await links.link({ userId: 'user-1', provider: 'telegram', providerUserId: '43', at });

    expect((await links.findForUser('user-1', 'telegram'))?.providerUserId).toBe('43');
    expect(await links.findByIdentity('telegram', '42')).toBeNull();
  });

  test('rejects linking one provider identity to two users', async () => {
    const links = new IdentityLinkAdapter(layout());
    const at = new Date().toISOString();
    await links.link({ userId: 'user-1', provider: 'telegram', providerUserId: '42', at });

    await expect(
      links.link({ userId: 'user-2', provider: 'telegram', providerUserId: '42', at }),
    ).rejects.toThrow(IdentityLinkConflictException);
  });

  test('link code is single use and expires', async () => {
    const links = new IdentityLinkAdapter(layout());
    const now = new Date().toISOString();
    await links.issueCode({
      userId: 'user-1',
      provider: 'telegram',
      codeHash: 'hash-1',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      at: now,
    });
    expect(await links.consumeCode({ provider: 'telegram', codeHash: 'hash-1', at: now })).toEqual({
      userId: 'user-1',
    });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'hash-1', at: now }),
    ).toBeNull();

    await links.issueCode({
      userId: 'user-1',
      provider: 'telegram',
      codeHash: 'hash-2',
      expiresAt: new Date(Date.now() - 1_000).toISOString(),
      at: now,
    });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'hash-2', at: now }),
    ).toBeNull();
  });

  test('issuing a code replaces the previous code for the same provider', async () => {
    const links = new IdentityLinkAdapter(layout());
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    await links.issueCode({
      userId: 'user-1',
      provider: 'telegram',
      codeHash: 'hash-1',
      expiresAt,
      at: now,
    });
    await links.issueCode({
      userId: 'user-1',
      provider: 'telegram',
      codeHash: 'hash-2',
      expiresAt,
      at: now,
    });

    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'hash-1', at: now }),
    ).toBeNull();
    expect(await links.consumeCode({ provider: 'telegram', codeHash: 'hash-2', at: now })).toEqual({
      userId: 'user-1',
    });
  });

  test('unlink removes the link', async () => {
    const links = new IdentityLinkAdapter(layout());
    const at = new Date().toISOString();
    await links.link({ userId: 'user-1', provider: 'telegram', providerUserId: '42', at });
    await links.unlink('user-1', 'telegram');

    expect(await links.findByIdentity('telegram', '42')).toBeNull();
  });
});
