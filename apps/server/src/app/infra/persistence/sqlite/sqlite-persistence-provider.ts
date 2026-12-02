import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { identitySqliteHandle } from '../../identity-sqlite/identity-sqlite-session.ts';
import { orgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import type {
  IdentityPersistenceProvider,
  IdentitySession,
  SqliteOrgSession,
} from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';

@Injectable()
export class SqlitePersistenceProvider
  extends PersistenceProvider
  implements IdentityPersistenceProvider
{
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async openOrg(orgId: string): Promise<SqliteOrgSession> {
    const handle = orgSqliteHandle(this.layout, orgId);
    return {
      orgId,
      dialect: 'sqlite',
      db: handle.db,
      sqlite: handle.sqlite,
      kysely: handle.kysely,
      get kyselyReader() {
        return handle.kyselyReader;
      },
    };
  }

  async openIdentity(): Promise<IdentitySession> {
    const handle = identitySqliteHandle(this.layout);
    return {
      dialect: 'sqlite',
      kysely: handle.kysely,
    };
  }
}
