import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import { sql } from 'kysely';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { HostConfig } from '../../domain/machine/machine-config.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { rebindImportedRelayNodes } from '../org-snapshot/org-artifact-host-rebind.ts';
import { clearPostgresOrg, readOrgArtifact } from '../org-snapshot/org-artifact-reader.ts';
import { assertSqliteArtifactMatchesOrg } from '../org-snapshot/org-artifact-validation.ts';
import {
  beginRepeatableReadExport,
  writeOrgArtifact,
} from '../org-snapshot/org-artifact-writer.ts';
import { type OrgExecutor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import {
  kyselyExecutorFor,
  teardownOrgSqlite,
  withOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from './persistence-provider.ts';
import { PersistenceProvider } from './persistence-provider.ts';
import { sqliteClient } from './sqlite/sqlite-client.ts';

@Injectable()
export class OrgDbAdapter extends OrgDbPort {
  private readonly logger: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly persistence: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    private readonly nodes: NodeRepository,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('org-db');
  }

  async bootstrap(orgId: string, name: string): Promise<void> {
    await this.runBootstrap(orgId, name, false);
  }

  async bootstrapForImport(orgId: string, name: string): Promise<void> {
    await this.runBootstrap(orgId, name, true);
  }

  private async runBootstrap(orgId: string, name: string, forImport: boolean): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.persistence.openOrg(orgId);
      const executor = writeExecutorFor(orgId, session);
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
      if (forImport) {
        await rebindImportedRelayNodes({
          executor,
          orgId,
          targetHostId: host.id,
          targetHostName: host.name,
          dialect: session.dialect,
          logger: this.logger,
        });
      }
      const selfNode = await this.nodes.findById(orgId, host.id);
      if (selfNode) {
        return;
      }
      const nodeName = await this.selfNodeName(executor, session, orgId, host);
      await this.nodes.insert(orgId, {
        id: host.id,
        name: nodeName,
        role: 'relay',
        tokenHash: null,
        lastSeenAt: now,
        status: 'online',
        enrolledAt: now,
      });
    });
  }

  private async selfNodeName(
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    host: HostConfig,
  ): Promise<string> {
    const suffixed = `${host.name} (${host.id.slice(0, 8)})`;
    for (let attempt = 0; ; attempt += 1) {
      let candidate = suffixed;
      if (attempt === 0) {
        candidate = host.name;
      } else if (attempt > 1) {
        candidate = `${suffixed} ${attempt}`;
      }
      if (!(await this.nodeNameTaken(executor, session, orgId, candidate, host.id))) {
        if (candidate !== host.name) {
          this.logger.warn(
            { orgId, hostId: host.id, hostName: host.name, nodeName: candidate },
            'self-node name is taken; using a suffixed node name',
          );
        }
        return candidate;
      }
    }
  }

  private async nodeNameTaken(
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    name: string,
    exceptId: string,
  ): Promise<boolean> {
    if (session.dialect === 'postgres') {
      const row = await executor
        .selectFrom('nodes')
        .select('id')
        .where('org_id', '=', orgId)
        .where('name', '=', name)
        .executeTakeFirst();
      return row !== undefined && row.id !== exceptId;
    }
    const result = await sql<{ id: string }>`
      SELECT id FROM nodes WHERE name = ${name}
    `.execute(executor);
    const row = result.rows[0];
    return row !== undefined && row.id !== exceptId;
  }

  async rename(orgId: string, name: string): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.persistence.openOrg(orgId);
      const executor = writeExecutorFor(orgId, session);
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
      const executor = writeExecutorFor(orgId, session);
      if (this.persistence.dialect === 'postgres') {
        await clearPostgresOrg(executor, orgId);
        return;
      }
      for (const node of await this.nodes.list(orgId)) {
        await this.nodes.remove(orgId, node.id);
      }
      await executor.deleteFrom('orgs').where('id', '=', orgId).execute();
    });
  }

  async exists(orgId: string): Promise<boolean> {
    if (this.persistence.dialect === 'sqlite') {
      return existsSync(this.layout.orgDbPath(orgId));
    }
    const session = await this.persistence.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('orgs')
      .select('id')
      .where('id', '=', orgId)
      .executeTakeFirst();
    return row !== undefined;
  }

  async snapshot(orgId: string, outPath: string): Promise<void> {
    if (this.persistence.dialect === 'postgres') {
      await this.transactions.runInTransaction(orgId, async () => {
        const session = await this.persistence.openOrg(orgId);
        const executor = writeExecutorFor(orgId, session);
        await beginRepeatableReadExport(executor);
        await writeOrgArtifact(executor, orgId, outPath);
      });
      return;
    }
    withOrgSqlite(this.layout, orgId, (db) => {
      sqliteClient(db).exec(`VACUUM INTO '${outPath.replaceAll("'", "''")}'`);
    });
  }

  async restore(orgId: string, artifactPath: string): Promise<void> {
    if (this.persistence.dialect === 'sqlite') {
      await this.teardown(orgId, () => {
        this.layout.ensureOrgDir(orgId);
        const target = this.layout.orgDbPath(orgId);
        const staged = `${target}.restore-tmp`;
        rmSync(staged, { force: true });
        copyFileSync(artifactPath, staged);
        try {
          assertSqliteArtifactMatchesOrg(staged, orgId);
        } catch (error) {
          rmSync(staged, { force: true });
          throw error;
        }
        renameSync(staged, target);
      });
      return;
    }
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.persistence.openOrg(orgId);
      const executor = writeExecutorFor(orgId, session);
      await readOrgArtifact(executor, orgId, artifactPath);
    });
  }

  teardown<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    if (this.persistence.dialect === 'postgres') {
      return Promise.resolve().then(() => work());
    }
    return teardownOrgSqlite(this.layout, orgId, work);
  }
}
