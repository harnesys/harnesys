import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  type HostConnectionStatus,
  HostConnectionStatusSchema,
  type HostFacts,
  HostFactsSchema,
  type HostFleetConfig,
  HostFleetConfigSchema,
  type HostKeyEntry,
  HostKeyEntrySchema,
  HostTransportSchema,
} from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import { z } from 'zod';
import {
  HostConnectionException,
  HostNameTakenException,
  HostNotFoundException,
} from '../../domain/host/host.error.ts';
import {
  type HostConnectionRecord,
  HostConnectionRepositoryPort,
  type InsertHostConnectionInput,
  type UpdateHostConnectionPatch,
} from '../../domain/host/host-connection-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { HostConnectionsTable, OrgDB } from '../persistence/schema/org-db.ts';

const DEFAULT_STATUS: HostConnectionStatus = { state: 'idle' };

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class HostConnectionRepositoryAdapter extends HostConnectionRepositoryPort {
  private readonly logger: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('host-connections');
  }

  async list(orgId: string): Promise<HostConnectionRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('host_connections')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    const records: HostConnectionRecord[] = [];
    for (const row of rows) {
      try {
        records.push(this.toRecord(row));
      } catch (err) {
        this.logger.error(
          { connectionId: row.id, orgId, err: err instanceof Error ? err.message : String(err) },
          'host connection row is unreadable and was skipped',
        );
      }
    }
    return records;
  }

  async findById(orgId: string, connectionId: string): Promise<HostConnectionRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('host_connections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', connectionId)
      .executeTakeFirst();
    return row === undefined ? null : this.toRecord(row);
  }

  async findByName(orgId: string, name: string): Promise<HostConnectionRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('host_connections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('name', '=', name)
      .executeTakeFirst();
    return row === undefined ? null : this.toRecord(row);
  }

  async insert(orgId: string, input: InsertHostConnectionInput): Promise<HostConnectionRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const writer = writeExecutorFor(orgId);
        const clash = await writer
          .selectFrom('host_connections')
          .select('id')
          .where('org_id', '=', orgId)
          .where('name', '=', input.name)
          .executeTakeFirst();
        if (clash !== undefined) {
          throw new HostNameTakenException(input.name);
        }
        try {
          await writer
            .insertInto('host_connections')
            .values({
              id: input.id,
              org_id: orgId,
              name: input.name,
              description: input.description,
              transport: input.transport.kind,
              config_json: JSON.stringify(input.transport),
              host_keys_json: JSON.stringify(input.hostKeys),
              node_id: input.nodeId,
              fleet_json: null,
              facts_json: null,
              status_json: JSON.stringify(DEFAULT_STATUS),
              created_at: input.createdAt,
              updated_at: input.updatedAt,
            })
            .execute();
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new HostNameTakenException(input.name);
          }
          throw error;
        }
        return this.readRequired(writer, orgId, input.id);
      },
      'host connection insert',
    );
  }

  async update(
    orgId: string,
    connectionId: string,
    patch: UpdateHostConnectionPatch,
  ): Promise<HostConnectionRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await this.updateWithin(writeExecutorFor(orgId), orgId, connectionId, patch);
      },
      'host connection update',
    );
  }

  private async updateWithin(
    writer: OrgExecutor,
    orgId: string,
    connectionId: string,
    patch: UpdateHostConnectionPatch,
  ): Promise<HostConnectionRecord> {
    const existing = await this.readRequired(writer, orgId, connectionId);
    if (patch.name !== undefined && patch.name !== existing.name) {
      const clash = await writer
        .selectFrom('host_connections')
        .select('id')
        .where('org_id', '=', orgId)
        .where('name', '=', patch.name)
        .where('id', '!=', connectionId)
        .executeTakeFirst();
      if (clash !== undefined) {
        throw new HostNameTakenException(patch.name);
      }
    }
    const updates: Partial<HostConnectionsTable> = { updated_at: patch.updatedAt };
    if (patch.name !== undefined) {
      updates.name = patch.name;
    }
    if (patch.description !== undefined) {
      updates.description = patch.description;
    }
    if (patch.transport !== undefined) {
      updates.transport = patch.transport.kind;
      updates.config_json = JSON.stringify(patch.transport);
    }
    try {
      const row = await writer
        .updateTable('host_connections')
        .set(updates)
        .where('org_id', '=', orgId)
        .where('id', '=', connectionId)
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new HostNotFoundException(connectionId);
      }
      return this.toRecord(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HostNameTakenException(patch.name ?? existing.name);
      }
      throw error;
    }
  }

  async remove(orgId: string, connectionId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('host_connections')
          .where('org_id', '=', orgId)
          .where('id', '=', connectionId)
          .execute();
      },
      'host connection remove',
    );
  }

  async setNodeId(orgId: string, connectionId: string, nodeId: string | null): Promise<void> {
    await this.setColumns(orgId, connectionId, { node_id: nodeId });
  }

  async setStatus(
    orgId: string,
    connectionId: string,
    status: HostConnectionStatus,
  ): Promise<void> {
    await this.setColumns(orgId, connectionId, { status_json: JSON.stringify(status) });
  }

  async setFacts(orgId: string, connectionId: string, facts: HostFacts | null): Promise<void> {
    await this.setColumns(orgId, connectionId, {
      facts_json: facts === null ? null : JSON.stringify(facts),
    });
  }

  async setFleet(
    orgId: string,
    connectionId: string,
    fleet: HostFleetConfig | null,
  ): Promise<void> {
    await this.setColumns(orgId, connectionId, {
      fleet_json: fleet === null ? null : JSON.stringify(fleet),
    });
  }

  async setHostKeys(orgId: string, connectionId: string, hostKeys: HostKeyEntry[]): Promise<void> {
    await this.setColumns(orgId, connectionId, { host_keys_json: JSON.stringify(hostKeys) });
  }

  private async setColumns(
    orgId: string,
    connectionId: string,
    columns: Partial<HostConnectionsTable>,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('host_connections')
          .set({ ...columns, updated_at: new Date().toISOString() })
          .where('org_id', '=', orgId)
          .where('id', '=', connectionId)
          .returning('id')
          .executeTakeFirst();
        if (row === undefined) {
          throw new HostNotFoundException(connectionId);
        }
      },
      'host connection columns set',
    );
  }

  private async readRequired(
    db: OrgExecutor,
    orgId: string,
    connectionId: string,
  ): Promise<HostConnectionRecord> {
    const row = await db
      .selectFrom('host_connections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', connectionId)
      .executeTakeFirst();
    if (row === undefined) {
      throw new HostNotFoundException(connectionId);
    }
    return this.toRecord(row);
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private toRecord(row: HostConnectionsTable): HostConnectionRecord {
    const transport = HostTransportSchema.safeParse(parseJson(row.config_json));
    if (!transport.success) {
      throw new HostConnectionException(
        'UNKNOWN',
        'Host connection data is unreadable. Delete and re-add this host.',
      );
    }
    const hostKeys = HostKeyEntrySchema.array().safeParse(parseJson(row.host_keys_json));
    if (!hostKeys.success) {
      throw new HostConnectionException(
        'UNKNOWN',
        'Trusted host keys are unreadable. Delete and re-add this host.',
      );
    }
    const fleet = parseNullable(HostFleetConfigSchema, row.fleet_json);
    const facts = parseNullable(HostFactsSchema, row.facts_json);
    const status = HostConnectionStatusSchema.safeParse(parseJson(row.status_json));
    return {
      id: row.id,
      orgId: row.org_id,
      name: row.name,
      description: row.description,
      transport: transport.data,
      hostKeys: hostKeys.data,
      nodeId: row.node_id,
      fleet,
      facts,
      status: status.success ? status.data : DEFAULT_STATUS,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function parseNullable<T>(schema: z.ZodType<T>, raw: string | null): T | null {
  if (raw === null) {
    return null;
  }
  const parsed = schema.safeParse(parseJson(raw));
  return parsed.success ? parsed.data : null;
}
