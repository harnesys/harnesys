import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../../domain/persistence/storage-mode.ts';
import { identitySqliteHandle } from '../../identity-sqlite/identity-sqlite-session.ts';
import { machineSqliteHandle } from '../../machine-sqlite/machine-sqlite-session.ts';
import { orgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import type {
  IdentityPersistenceProvider,
  IdentitySession,
  MachinePersistenceProvider,
  MachineSession,
  SqliteOrgSession,
} from '../persistence-provider.ts';
import { PersistenceProvider } from '../persistence-provider.ts';

@Injectable()
export class SqlitePersistenceProvider
  extends PersistenceProvider
  implements IdentityPersistenceProvider, MachinePersistenceProvider
{
  readonly dialect = 'sqlite';

  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async openOrg(orgId: string): Promise<SqliteOrgSession> {
    assertSqliteStorage('Org data', orgId);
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
    assertSqliteStorage('The identity store');
    const handle = identitySqliteHandle(this.layout);
    return {
      dialect: 'sqlite',
      kysely: handle.kysely,
    };
  }

  async openMachine(): Promise<MachineSession> {
    assertSqliteStorage('The machine store');
    return machineSqliteHandle(this.layout).session;
  }
}
