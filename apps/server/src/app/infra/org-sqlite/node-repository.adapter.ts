import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ConflictException, Injectable } from '@harnesys/brix';
import type { NodeStatus } from '@harnesys/contracts';
import { type Selectable, sql } from 'kysely';
import {
  type InsertNodeInput,
  type NodeRecord,
  NodeRepository,
} from '../../domain/fleet/node-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertSqliteStorage } from '../../domain/persistence/storage-mode.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { assertSqliteArtifactMatchesOrg } from '../org-snapshot/org-artifact-validation.ts';
import {
  invalidateOrgSqliteCache,
  kyselyExecutorFor,
  vacuumOrgSqliteInto,
} from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { scopeByOrg } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { NodesTable } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';

@Injectable()
export class NodeRepositoryAdapter extends NodeRepository {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly provider: PersistenceProvider,
  ) {
    super();
  }

  async insert(orgId: string, node: InsertNodeInput): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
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
                os_sandbox_available: null,
              })
              .execute();
          } else {
            await sql`INSERT INTO nodes (
              id, name, role, token_hash, last_seen_at, status, enrolled_at,
              disk_free_bytes, disk_total_bytes, docker_available, os_sandbox_available
            ) VALUES (
              ${node.id}, ${node.name}, ${node.role}, ${node.tokenHash},
              ${node.lastSeenAt ?? null}, ${node.status ?? 'offline'}, ${node.enrolledAt},
              NULL, NULL, NULL, NULL
            )`.execute(executor);
          }
        } catch (err) {
          if (isUniqueViolation(err) || isSqliteConstraint(err)) {
            throw new ConflictException('node already enrolled or name taken');
          }
          throw err;
        }
      },
      'node insert',
    );
  }

  async findById(orgId: string, nodeId: string): Promise<NodeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const row = await scopeByOrg(
      executor.selectFrom('nodes').selectAll().where('id', '=', nodeId),
      session,
      orgId,
    ).executeTakeFirst();
    return row === undefined ? null : mapNode(row);
  }

  async findByName(orgId: string, name: string): Promise<NodeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const row = await scopeByOrg(
      executor.selectFrom('nodes').selectAll().where('name', '=', name),
      session,
      orgId,
    ).executeTakeFirst();
    return row === undefined ? null : mapNode(row);
  }

  async findByTokenHash(orgId: string, tokenHash: string): Promise<NodeRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const row = await scopeByOrg(
      executor.selectFrom('nodes').selectAll().where('token_hash', '=', tokenHash),
      session,
      orgId,
    ).executeTakeFirst();
    return row === undefined ? null : mapNode(row);
  }

  async list(orgId: string): Promise<NodeRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const rows = await scopeByOrg(
      executor.selectFrom('nodes').selectAll(),
      session,
      orgId,
    ).execute();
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
      osSandboxAvailable?: boolean | null;
    },
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const values: {
          last_seen_at: string;
          status: string;
          disk_free_bytes?: number | null;
          disk_total_bytes?: number | null;
          docker_available?: boolean | null;
          os_sandbox_available?: boolean | null;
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
        if (patch.osSandboxAvailable !== undefined) {
          values.os_sandbox_available = patch.osSandboxAvailable;
        }
        await scopeByOrg(
          executor.updateTable('nodes').set(values).where('id', '=', nodeId),
          session,
          orgId,
        ).execute();
      },
      'node presence update',
    );
  }

  async setStatus(orgId: string, nodeId: string, status: NodeStatus): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await scopeByOrg(
          executor.updateTable('nodes').set({ status }).where('id', '=', nodeId),
          session,
          orgId,
        ).execute();
      },
      'node status update',
    );
  }

  async updateRoleAndToken(
    orgId: string,
    nodeId: string,
    patch: { role: 'relay' | 'worker'; tokenHash: string | null },
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await scopeByOrg(
          executor
            .updateTable('nodes')
            .set({ role: patch.role, token_hash: patch.tokenHash })
            .where('id', '=', nodeId),
          session,
          orgId,
        ).execute();
      },
      'node role update',
    );
  }

  async remove(orgId: string, nodeId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await scopeByOrg(
          executor.deleteFrom('nodes').where('id', '=', nodeId),
          session,
          orgId,
        ).execute();
      },
      'node remove',
    );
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
    if (!existsSync(path)) {
      throw new ConflictException(`org.db missing for ${orgId}`);
    }
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-promote-snapshot-'));
    const snapshotPath = join(dir, 'org.db');
    try {
      vacuumOrgSqliteInto(this.layout, orgId, snapshotPath);
      return new Uint8Array(readFileSync(snapshotPath));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async importDbBytes(orgId: string, bytes: Uint8Array): Promise<void> {
    assertSqliteStorage('The org.db relay transfer', orgId);
    this.layout.ensureOrgDir(orgId);
    const path = this.layout.orgDbPath(orgId);
    const tmp = `${path}.promote-tmp`;
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(tmp, bytes);
    try {
      assertSqliteArtifactMatchesOrg(tmp, orgId);
    } catch (error) {
      rmSync(tmp, { force: true });
      throw error;
    }
    invalidateOrgSqliteCache(this.layout, orgId);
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
    osSandboxAvailable: row.os_sandbox_available == null ? null : Boolean(row.os_sandbox_available),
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
