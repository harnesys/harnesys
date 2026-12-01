import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { orgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';

@Injectable()
export class SqlitePersistenceProvider extends PersistenceProvider {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  async openOrg(orgId: string): Promise<OrgSession> {
    const handle = orgSqliteHandle(this.layout, orgId);
    return { orgId, db: handle.db, sqlite: handle.sqlite, kysely: handle.kysely };
  }
}
