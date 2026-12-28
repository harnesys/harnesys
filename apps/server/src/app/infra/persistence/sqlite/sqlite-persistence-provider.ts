import type { Database } from 'bun:sqlite';
import { Injectable, type ModuleDestroyHook } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../../domain/persistence/storage-mode.ts';
import {
  closeIdentitySqlite,
  type IdentitySqliteHandle,
  identitySqliteHandle,
} from '../../identity-sqlite/identity-sqlite-session.ts';
import {
  closeMachineSqlite,
  type MachineSqliteHandle,
  machineSqliteHandle,
} from '../../machine-sqlite/machine-sqlite-session.ts';
import {
  type OrgSqliteHandle,
  orgSqliteHandle,
  teardownOrgSqlite,
} from '../../org-sqlite/org-sqlite-session.ts';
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
  implements IdentityPersistenceProvider, MachinePersistenceProvider, ModuleDestroyHook
{
  readonly dialect = 'sqlite';
  private readonly openedOrgs = new Map<string, OrgSqliteHandle>();
  private identityHandle: IdentitySqliteHandle | null = null;
  private machineHandle: MachineSqliteHandle | null = null;

  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async openOrg(orgId: string): Promise<SqliteOrgSession> {
    assertSqliteStorage('The org.db file', orgId);
    const handle = orgSqliteHandle(this.layout, orgId);
    this.openedOrgs.set(orgId, handle);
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
    assertSqliteStorage('The identity.db file');
    const handle = identitySqliteHandle(this.layout);
    this.identityHandle = handle;
    return {
      dialect: 'sqlite',
      kysely: handle.kysely,
      get kyselyReader() {
        return handle.kyselyReader;
      },
    };
  }

  async openMachine(): Promise<MachineSession> {
    assertSqliteStorage('The machine.db file');
    const handle = machineSqliteHandle(this.layout);
    this.machineHandle = handle;
    return handle.session;
  }

  async onModuleDestroy(): Promise<void> {
    const orgEntries = [...this.openedOrgs.entries()];
    this.openedOrgs.clear();
    const identity = this.identityHandle;
    this.identityHandle = null;
    const machine = this.machineHandle;
    this.machineHandle = null;

    const errors: unknown[] = [];

    for (const [orgId, handle] of orgEntries) {
      this.checkpointWal(handle.sqlite);
      try {
        await teardownOrgSqlite(this.layout, orgId);
      } catch (error) {
        errors.push(error);
      }
    }

    if (identity !== null) {
      this.checkpointWal(identity.sqlite);
    }
    if (typeof this.layout.identityDbPath === 'function') {
      try {
        await closeIdentitySqlite(this.layout);
      } catch (error) {
        errors.push(error);
      }
    }

    if (machine !== null) {
      this.checkpointWal(machine.sqlite);
    }
    if (typeof this.layout.machineDbPath === 'function') {
      try {
        await closeMachineSqlite(this.layout);
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, 'failed to close sqlite persistence handles');
    }
  }

  private checkpointWal(sqlite: Database): void {
    try {
      sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore already-closed handles or busy checkpoints; close() handles remaining cleanup.
    }
  }
}
