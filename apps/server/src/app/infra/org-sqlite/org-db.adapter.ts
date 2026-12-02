import { Injectable } from '@harnesys/brix';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { sqliteClient } from '../knowledge/sqlite-client.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { teardownOrgSqlite, withOrgSqlite } from './org-sqlite-session.ts';

@Injectable()
export class OrgDbAdapter extends OrgDbPort {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly persistence: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly nodes: NodeRepository,
  ) {
    super();
  }

  async bootstrap(orgId: string, name: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.persistence.openOrg(orgId);
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const now = new Date().toISOString();
      const existing = await executor
        .selectFrom('orgs')
        .select('id')
        .where('id', '=', orgId)
        .executeTakeFirst();
      if (!existing) {
        await executor
          .insertInto('orgs')
          .values({ id: orgId, name, created_at: now, updated_at: now })
          .execute();
      }
      const host = this.machineConfig.get();
      const selfNode = await this.nodes.findById(orgId, host.id);
      if (selfNode) {
        return;
      }
      await this.nodes.insert(orgId, {
        id: host.id,
        name: host.name,
        role: 'relay',
        tokenHash: null,
        lastSeenAt: now,
        status: 'online',
        enrolledAt: now,
      });
    });
  }

  async rename(orgId: string, name: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.persistence.openOrg(orgId);
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      await executor
        .updateTable('orgs')
        .set({ name, updated_at: new Date().toISOString() })
        .where('id', '=', orgId)
        .execute();
    });
  }

  async remove(orgId: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.persistence.openOrg(orgId);
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      for (const node of await this.nodes.list(orgId)) {
        await this.nodes.remove(orgId, node.id);
      }
      await executor.deleteFrom('orgs').where('id', '=', orgId).execute();
    });
  }

  snapshot(orgId: string, outPath: string): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      sqliteClient(db).exec(`VACUUM INTO '${outPath.replaceAll("'", "''")}'`);
    });
  }

  teardown<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    return teardownOrgSqlite(this.layout, orgId, work);
  }
}
