import type { OrgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';
import { OrgTransactionStore } from '../transaction/org-transaction.store.ts';

class SessionMapProvider extends PersistenceProvider {
  constructor(private readonly sessions: ReadonlyMap<string, OrgSession>) {
    super();
  }

  async openOrg(orgId: string): Promise<OrgSession> {
    const session = this.sessions.get(orgId);
    if (session === undefined) {
      throw new Error(`no open session for ${orgId}`);
    }
    return session;
  }
}

export function sessionProvider(sessions: ReadonlyMap<string, OrgSession>): PersistenceProvider {
  return new SessionMapProvider(sessions);
}

export function transactionStoreOf(session: OrgSession): OrgTransactionStore {
  return new OrgTransactionStore(sessionProvider(new Map([[session.orgId, session]])));
}

export function sessionOfOrg(handle: OrgSqliteHandle, orgId: string): OrgSession {
  return { orgId, db: handle.db, sqlite: handle.sqlite, kysely: handle.kysely };
}

export function handleOf(session: OrgSession): OrgSqliteHandle {
  return {
    sqlite: session.sqlite,
    db: session.db,
    kysely: session.kysely,
    reader: session.sqlite,
    kyselyReader: session.kysely,
  };
}
