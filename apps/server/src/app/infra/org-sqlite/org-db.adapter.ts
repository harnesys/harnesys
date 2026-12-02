import { Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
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
      const selfNode = await (session.dialect === 'postgres'
        ? executor
            .selectFrom('nodes')
            .select('id')
            .where('org_id', '=', orgId)
            .where('id', '=', host.id)
        : executor.selectFrom('nodes').select('id').where('id', '=', host.id)
      ).executeTakeFirst();
      if (selfNode) {
        return;
      }
      if (session.dialect === 'postgres') {
        await executor
          .insertInto('nodes')
          .values({
            org_id: orgId,
            id: host.id,
            name: host.name,
            role: 'relay',
            token_hash: null,
            last_seen_at: now,
            status: 'online',
            enrolled_at: now,
            disk_free_bytes: null,
            disk_total_bytes: null,
            docker_available: null,
          })
          .execute();
        return;
      }
      await sql`
        INSERT INTO nodes (
          id, name, role, token_hash, last_seen_at, status, enrolled_at,
          disk_free_bytes, disk_total_bytes, docker_available
        )
        VALUES (
          ${host.id}, ${host.name}, 'relay', NULL, ${now}, 'online', ${now},
          NULL, NULL, NULL
        )
      `.execute(executor);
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
      if (session.dialect === 'postgres') {
        await executor.deleteFrom('nodes').where('org_id', '=', orgId).execute();
      } else {
        await executor.deleteFrom('nodes').execute();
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
