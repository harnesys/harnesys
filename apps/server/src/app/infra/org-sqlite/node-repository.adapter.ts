import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ConflictException, Injectable } from '@harnesys/brix';
import type { NodeStatus } from '@harnesys/contracts';
import { type Kysely, type Selectable, sql, type Transaction } from 'kysely';
import {
  type InsertNodeInput,
  type NodeRecord,
  NodeRepository,
} from '../../domain/fleet/node-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import { invalidateOrgSqliteCache, kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { NodesTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class NodeRepositoryAdapter extends NodeRepository {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly provider: PersistenceProvider,
  ) {
    super();
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  async insert(orgId: string, node: InsertNodeInput): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    try {
      if (session.dialect === 'postgres') {
        await executor
          .insertInto('nodes')
          .values({
            org_id: orgId,
            id: node.id,
            name: node.name,
            role: node.role,
            token_hash: node.tokenHash,
            last_seen_at: node.lastSeenAt ?? null,
            status: node.status ?? 'offline',
            enrolled_at: node.enrolledAt,
            disk_free_bytes: null,
            disk_total_bytes: null,
            docker_available: null,
          })
          .execute();
      } else {
        await sql`INSERT INTO nodes (
          id, name, role, token_hash, last_seen_at, status, enrolled_at,
          disk_free_bytes, disk_total_bytes, docker_available
        ) VALUES (
          ${node.id}, ${node.name}, ${node.role}, ${node.tokenHash},
          ${node.lastSeenAt ?? null}, ${node.status ?? 'offline'}, ${node.enrolledAt},
          NULL, NULL, NULL
        )`.execute(executor);
      }
    } catch (err) {
      if (isUniqueViolation(err) || isSqliteConstraint(err)) {
        throw new ConflictException('node already enrolled or name taken');
      }
      throw err;
    }
  }

  async findById(orgId: string, nodeId: string): Promise<NodeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const row =
      session.dialect === 'postgres'
        ? await executor
            .selectFrom('nodes')
            .selectAll()
            .where('org_id', '=', orgId)
            .where('id', '=', nodeId)
            .executeTakeFirst()
        : await executor
            .selectFrom('nodes')
            .selectAll()
            .where('id', '=', nodeId)
            .executeTakeFirst();
    return row === undefined ? null : mapNode(row);
  }

  async findByName(orgId: string, name: string): Promise<NodeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const row =
      session.dialect === 'postgres'
        ? await executor
            .selectFrom('nodes')
            .selectAll()
            .where('org_id', '=', orgId)
            .where('name', '=', name)
            .executeTakeFirst()
        : await executor
            .selectFrom('nodes')
            .selectAll()
            .where('name', '=', name)
            .executeTakeFirst();
    return row === undefined ? null : mapNode(row);
  }

  async findByTokenHash(orgId: string, tokenHash: string): Promise<NodeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const row =
      session.dialect === 'postgres'
        ? await executor
            .selectFrom('nodes')
            .selectAll()
            .where('org_id', '=', orgId)
            .where('token_hash', '=', tokenHash)
            .executeTakeFirst()
        : await executor
            .selectFrom('nodes')
            .selectAll()
            .where('token_hash', '=', tokenHash)
            .executeTakeFirst();
    return row === undefined ? null : mapNode(row);
  }

  async list(orgId: string): Promise<NodeRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const rows =
      session.dialect === 'postgres'
        ? await executor.selectFrom('nodes').selectAll().where('org_id', '=', orgId).execute()
        : await executor.selectFrom('nodes').selectAll().execute();
    return rows.map(mapNode);
  }

  async updatePresence(
    orgId: string,
    nodeId: string,
    patch: {
      lastSeenAt: string;
      status: NodeStatus;
      diskFreeBytes?: number | null;
      diskTotalBytes?: number | null;
      dockerAvailable?: boolean | null;
    },
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const values: {
      last_seen_at: string;
      status: string;
      disk_free_bytes?: number | null;
      disk_total_bytes?: number | null;
      docker_available?: boolean | null;
    } = {
      last_seen_at: patch.lastSeenAt,
      status: patch.status,
    };
    if (patch.diskFreeBytes !== undefined) {
      values.disk_free_bytes = patch.diskFreeBytes;
    }
    if (patch.diskTotalBytes !== undefined) {
      values.disk_total_bytes = patch.diskTotalBytes;
    }
    if (patch.dockerAvailable !== undefined) {
      values.docker_available = patch.dockerAvailable;
    }
    const query = executor.updateTable('nodes').set(values);
    if (session.dialect === 'postgres') {
      await query.where('org_id', '=', orgId).where('id', '=', nodeId).execute();
      return;
    }
    await query.where('id', '=', nodeId).execute();
  }

  async setStatus(orgId: string, nodeId: string, status: NodeStatus): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const query = executor.updateTable('nodes').set({ status });
    if (session.dialect === 'postgres') {
      await query.where('org_id', '=', orgId).where('id', '=', nodeId).execute();
      return;
    }
    await query.where('id', '=', nodeId).execute();
  }

  async updateRoleAndToken(
    orgId: string,
    nodeId: string,
    patch: { role: 'relay' | 'worker'; tokenHash: string | null },
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const query = executor
      .updateTable('nodes')
      .set({ role: patch.role, token_hash: patch.tokenHash });
    if (session.dialect === 'postgres') {
      await query.where('org_id', '=', orgId).where('id', '=', nodeId).execute();
      return;
    }
    await query.where('id', '=', nodeId).execute();
  }

  async remove(orgId: string, nodeId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.writeExecutor(orgId, session);
    const query = executor.deleteFrom('nodes');
    if (session.dialect === 'postgres') {
      await query.where('org_id', '=', orgId).where('id', '=', nodeId).execute();
      return;
    }
    await query.where('id', '=', nodeId).execute();
  }

  async readOrgName(orgId: string): Promise<string | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('orgs')
      .select('name')
      .where('id', '=', orgId)
      .executeTakeFirst();
    return row?.name ?? null;
  }

  async exportDbBytes(orgId: string): Promise<Uint8Array> {
    assertSqliteStorage('The org.db relay transfer', orgId);
    const path = this.layout.orgDbPath(orgId);
    try {
      return new Uint8Array(readFileSync(path));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new ConflictException(`org.db missing for ${orgId}`);
      }
      throw error;
    }
  }

  async importDbBytes(orgId: string, bytes: Uint8Array): Promise<void> {
    assertSqliteStorage('The org.db relay transfer', orgId);
    this.layout.ensureOrgDir(orgId);
    const path = this.layout.orgDbPath(orgId);
    const tmp = `${path}.promote-tmp`;
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    invalidateOrgSqliteCache(this.layout, orgId);
    writeFileSync(tmp, bytes);
    renameSync(tmp, path);
  }
}

function mapNode(row: Selectable<NodesTable>): NodeRecord {
  return {
    id: row.id,
    name: row.name,
    role: row.role === 'relay' ? 'relay' : 'worker',
    tokenHash: row.token_hash,
    lastSeenAt: row.last_seen_at,
    status: asStatus(row.status),
    enrolledAt: row.enrolled_at,
    diskFreeBytes: row.disk_free_bytes,
    diskTotalBytes: row.disk_total_bytes,
    dockerAvailable: row.docker_available === null ? null : Boolean(row.docker_available),
  };
}

function asStatus(value: string): NodeStatus {
  if (value === 'online' || value === 'draining' || value === 'offline') {
    return value;
  }
  return 'offline';
}

function isSqliteConstraint(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string' &&
    (err as { code: string }).code.includes('CONSTRAINT')
  );
}
