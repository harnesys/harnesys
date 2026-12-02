import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { StorageMode } from '../../domain/persistence/storage-mode.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { OrgSession, SqliteOrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { openRunStoreSession } from './org-run-stores.ts';

const ORG_ID = 'org-runtime-session';

class ProbeProvider extends PersistenceProvider {
  readonly opened: string[] = [];
  readonly dialect: StorageMode;

  constructor(private readonly session: OrgSession) {
    super();
    this.dialect = session.dialect;
  }

  override async openOrg(orgId: string): Promise<OrgSession> {
    this.opened.push(orgId);
    return this.session;
  }
}

function sqliteSession(orgId: string): { store: SqliteOrgSession; close: () => void } {
  const sqlite = new Database(':memory:');
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  return {
    store: {
      orgId,
      dialect: 'sqlite',
      sqlite,
      db: drizzle(sqlite, { schema }),
      kysely,
      kyselyReader: kysely,
    },
    close: () => sqlite.close(),
  };
}

test('the runtime opens its org session through the persistence provider', async () => {
  const { store, close } = sqliteSession(ORG_ID);
  const provider = new ProbeProvider(store);
  try {
    const session = await openRunStoreSession(provider, ORG_ID);

    expect(provider.opened).toEqual([ORG_ID]);
    expect(session.sqlite).toBe(store.sqlite);
    expect(session.db).toBe(store.db);
    expect(session.kysely).toBe(store.kysely);
    expect(session.kyselyReader).toBe(store.kyselyReader);
  } finally {
    close();
  }
});

test('a postgres provider session opens without sqlite or a legacy db handle', async () => {
  const { store, close } = sqliteSession(ORG_ID);
  const provider = new ProbeProvider({
    orgId: ORG_ID,
    dialect: 'postgres',
    kysely: store.kysely,
    kyselyReader: store.kyselyReader,
  });
  try {
    const session = await openRunStoreSession(provider, ORG_ID);
    expect(session.kysely).toBe(store.kysely);
    expect(session.sqlite).toBeUndefined();
    expect(session.db).toBeUndefined();
  } finally {
    close();
  }
});
