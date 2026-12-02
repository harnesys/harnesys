import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { closeIdentitySqlite } from './identity-sqlite-session.ts';
import { UserRepositoryAdapter } from './user-repository.adapter.ts';

export const T0 = '2026-01-01T00:00:00.000Z';
export const T1 = '2026-01-01T00:01:00.000Z';
export const T2 = '2026-01-01T00:02:00.000Z';
export const T3 = '2026-01-01T00:03:00.000Z';
export const T4 = '2026-01-01T00:04:00.000Z';
export const T5 = '2026-01-01T00:05:00.000Z';

export const USER_A = '11111111-1111-4111-8111-111111111111';
export const USER_B = '22222222-2222-4222-8222-222222222222';
export const ORG_1 = 'org-1';
export const ORG_2 = 'org-2';

export interface IdentityDbFixture {
  provider: SqlitePersistenceProvider;
  dispose: () => Promise<void>;
}

export function createIdentityDbFixture(): IdentityDbFixture {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-identity-characterization-'));
  const layout = {
    identityDbPath: () => join(home, 'identity.db'),
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
  } as HostFsLayoutPort;
  return {
    provider: new SqlitePersistenceProvider(layout),
    dispose: async () => {
      await closeIdentitySqlite(layout);
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export async function seedUser(
  identity: IdentityPersistenceProvider,
  id: string,
  login = id,
): Promise<void> {
  await new UserRepositoryAdapter(identity).insert({
    id,
    login,
    name: login,
    passwordHash: `hash-${login}`,
    createdAt: T0,
  });
}

export function sortByUserAndOrg<T extends { userId: string; orgId: string }>(rows: T[]): T[] {
  return [...rows].sort((left, right) =>
    `${left.userId}\u0000${left.orgId}`.localeCompare(`${right.userId}\u0000${right.orgId}`),
  );
}
