import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InitOwnerUseCase } from '../../application/identity/init-owner.use-case.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { runIdentityTransaction } from '../persistence/transaction/identity-transaction.store.ts';
import { IdentityAuditAdapter } from './identity-audit.adapter.ts';
import { ensureIdentitySchema } from './identity-sql.ts';
import {
  createIdentityDbFixture,
  type IdentityDbFixture,
} from './identity-sqlite.characterization.fixture.ts';
import { closeIdentitySqlite, identitySqliteHandle } from './identity-sqlite-session.ts';
import { MembershipRepositoryAdapter } from './membership-repository.adapter.ts';
import { OwnerInitStoreAdapter } from './owner-init-store.adapter.ts';
import { PasswordHasherAdapter } from './password-hasher.adapter.ts';
import { SessionStoreAdapter } from './session-repository.adapter.ts';
import { UserRepositoryAdapter } from './user-repository.adapter.ts';

let fixture: IdentityDbFixture;

describe('identity sqlite adapters', () => {
  beforeEach(() => {
    fixture = createIdentityDbFixture();
  });

  afterEach(async () => {
    await fixture.dispose();
  });

  test('user insert, findByLogin and count roundtrip', async () => {
    const repository = new UserRepositoryAdapter(fixture.provider);
    const createdAt = new Date().toISOString();
    await repository.insert({
      id: randomUUID(),
      login: 'ann',
      name: 'Ann',
      passwordHash: 'hash-1',
      createdAt,
    });
    const found = await repository.findByLogin('ann');
    expect(found?.name).toBe('Ann');
    expect(await repository.count()).toBe(1);
    expect(await repository.findByLogin('missing')).toBeNull();
  });

  test('session rotate consumes old refresh hash and revokeFamily silences', async () => {
    const store = new SessionStoreAdapter(fixture.provider);
    const now = new Date().toISOString();
    await store.createFamily({
      id: 's1',
      familyId: 'f1',
      userId: 'u1',
      orgId: 'org-1',
      refreshHash: 'r1',
      accessHash: 'a1',
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now,
      absoluteExpiresAt: now,
    });
    await store.rotate(
      {
        id: 's2',
        familyId: 'f1',
        userId: 'u1',
        orgId: 'org-1',
        refreshHash: 'r2',
        accessHash: 'a2',
        lastUsedAt: now,
        expiresAt: now,
        absoluteExpiresAt: now,
      },
      'r1',
    );
    expect((await store.findByRefreshHash('r2'))?.id).toBe('s2');
    expect((await store.findConsumedRefresh('r1'))?.familyId).toBe('f1');
    expect(await store.findByRefreshHash('r1')).toBeNull();
    await store.revokeFamily('f1', now, 'reuse');
    expect((await store.findByRefreshHash('r2'))?.revokedReason).toBe('reuse');
  });

  test('InitOwnerUseCase marks the initial owner as host admin', async () => {
    const users = new UserRepositoryAdapter(fixture.provider);
    const hasher = new PasswordHasherAdapter();
    const audit = new IdentityAuditAdapter(fixture.provider);
    const ownerInit = new OwnerInitStoreAdapter(fixture.provider);
    const transactions = new (class extends IdentityTransactionPort {
      async run<T>(work: () => Promise<T>): Promise<T> {
        return await work();
      }
    })();
    const initOwner = new InitOwnerUseCase(users, hasher, audit, ownerInit, transactions);

    const { userId } = await initOwner.execute({
      login: 'founder',
      name: 'Founder',
      password: 'very-strong-password-123',
      now: '2026-01-01T00:00:00.000Z',
    });

    const created = await users.findById(userId);
    expect(created?.isHostAdmin).toBe(true);
  });

  test('is_host_admin migration backfills only the earliest user with deterministic id tie-break', () => {
    const db = new Database(':memory:');
    try {
      db.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY NOT NULL,
          login TEXT NOT NULL,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      db.exec(`
        INSERT INTO users (id, login, name, password_hash, created_at, updated_at) VALUES
          ('user-b', 'bob', 'Bob', 'h', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
          ('user-a', 'ann', 'Ann', 'h', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
          ('user-c', 'cam', 'Cam', 'h', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
      `);

      ensureIdentitySchema(
        (sql) => {
          db.exec(sql);
        },
        (sql) => db.query(sql).all() as Array<{ name: string }>,
      );

      const rows = db.query('SELECT id, is_host_admin FROM users ORDER BY id ASC').all() as Array<{
        id: string;
        is_host_admin: number;
      }>;
      expect(rows).toEqual([
        { id: 'user-a', is_host_admin: 1 },
        { id: 'user-b', is_host_admin: 0 },
        { id: 'user-c', is_host_admin: 0 },
      ]);
    } finally {
      db.close();
    }
  });

  test('cached identity handle skips ensureHome and closes writer and reader cleanly', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-identity-handle-cache-'));
    let ensureHomeCalls = 0;
    const layout = {
      identityDbPath: () => join(home, 'identity.db'),
      ensureHome: () => {
        ensureHomeCalls += 1;
        mkdirSync(home, { recursive: true });
      },
    } as HostFsLayoutPort;
    try {
      const first = identitySqliteHandle(layout);
      const second = identitySqliteHandle(layout);
      expect(second).toBe(first);
      expect(ensureHomeCalls).toBe(1);

      expect(first.sqlite.query('PRAGMA temp_store').get()).toEqual({ temp_store: 2 });
      expect(first.reader.query('PRAGMA temp_store').get()).toEqual({ temp_store: 2 });

      await closeIdentitySqlite(layout);
      expect(() => first.sqlite.query('SELECT 1').get()).toThrow();
      expect(() => first.reader.query('SELECT 1').get()).toThrow();
    } finally {
      await closeIdentitySqlite(layout);
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('read-only identity queries use kyselyReader concurrently while a write transaction holds the mutex', async () => {
    const users = new UserRepositoryAdapter(fixture.provider);
    const memberships = new MembershipRepositoryAdapter(fixture.provider);
    const sessions = new SessionStoreAdapter(fixture.provider);
    const now = new Date().toISOString();
    await users.insert({
      id: 'user-committed',
      login: 'committed',
      name: 'Committed',
      passwordHash: 'hash',
      isHostAdmin: true,
      createdAt: now,
    });
    await memberships.upsert({
      userId: 'user-committed',
      orgId: 'org-1',
      capabilities: ['org.read'],
      updatedAt: now,
    });
    await sessions.createFamily({
      id: 'sess-1',
      familyId: 'fam-1',
      userId: 'user-committed',
      orgId: 'org-1',
      refreshHash: 'r-hash',
      accessHash: 'a-hash',
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now,
      absoluteExpiresAt: now,
    });

    let enteredResolve = (): void => {};
    let releaseResolve = (): void => {};
    const entered = new Promise<void>((resolve) => {
      enteredResolve = resolve;
    });
    const release = new Promise<void>((resolve) => {
      releaseResolve = resolve;
    });

    const holding = runIdentityTransaction(fixture.provider, async () => {
      await users.insert({
        id: 'user-pending',
        login: 'pending',
        name: 'Pending',
        passwordHash: 'hash',
        createdAt: now,
      });
      enteredResolve();
      await release;
    });
    await entered;

    try {
      const [auth, authOtherOrg, authNoOrg, foundUser, foundMembership, byUser, byOrg, count] =
        await Promise.all([
          sessions.findActiveAuthContext('a-hash', 'org-1'),
          sessions.findActiveAuthContext('a-hash', 'org-other'),
          sessions.findActiveAuthContext('a-hash', ''),
          users.findById('user-committed'),
          memberships.findByUserAndOrg('user-committed', 'org-1'),
          memberships.listByUser('user-committed'),
          memberships.listByOrg('org-1'),
          users.count(),
        ]);
      expect(auth?.userIsHostAdmin).toBe(true);
      expect(auth?.membershipCapabilities).toEqual(['org.read']);
      expect(authOtherOrg?.userIsHostAdmin).toBe(true);
      expect(authOtherOrg?.membershipCapabilities).toBeNull();
      expect(authNoOrg?.membershipCapabilities).toBeNull();
      expect(foundUser?.login).toBe('committed');
      expect(foundMembership?.capabilities).toEqual(['org.read']);
      expect(byUser).toHaveLength(1);
      expect(byOrg).toHaveLength(1);
      expect(count).toBe(1);
    } finally {
      releaseResolve();
    }
    await holding;
    expect(await users.count()).toBe(2);
  });
});
