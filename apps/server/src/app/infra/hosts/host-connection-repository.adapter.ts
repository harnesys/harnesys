import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  HostConnectionStatus,
  HostFacts,
  HostFleetConfig,
  HostKeyEntry,
} from '@harnesys/contracts';
import {
  HostConnectionStatusSchema,
  HostFactsSchema,
  HostFleetConfigSchema,
  HostKeyEntrySchema,
  HostTransportSchema,
} from '@harnesys/contracts';
import { and, eq, ne } from 'drizzle-orm';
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
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type OrgSqliteDb, withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { type HostConnectionRow, hostConnectionsTable } from '../org-sqlite/schema/hosts.ts';

const DEFAULT_STATUS: HostConnectionStatus = { state: 'idle' };

@Injectable()
export class HostConnectionRepositoryAdapter extends HostConnectionRepositoryPort {
  constructor(
    private readonly layout: HostFsLayoutPort,
    @Inject(Logger) private readonly logger: Logger,
  ) {
    super();
  }

  list(orgId: string): HostConnectionRecord[] {
    return this.withDb(orgId, (db) => {
      const records: HostConnectionRecord[] = [];
      for (const row of db
        .select()
        .from(hostConnectionsTable)
        .where(eq(hostConnectionsTable.orgId, orgId))
        .all()) {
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
    });
  }

  findById(orgId: string, connectionId: string): HostConnectionRecord | null {
    return this.withDb(orgId, (db) => {
      const row = db
        .select()
        .from(hostConnectionsTable)
        .where(
          and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.id, connectionId)),
        )
        .get();
      return row === undefined ? null : this.toRecord(row);
    });
  }

  findByName(orgId: string, name: string): HostConnectionRecord | null {
    return this.withDb(orgId, (db) => {
      const row = db
        .select()
        .from(hostConnectionsTable)
        .where(and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.name, name)))
        .get();
      return row === undefined ? null : this.toRecord(row);
    });
  }

  insert(orgId: string, input: InsertHostConnectionInput): HostConnectionRecord {
    return this.withDb(orgId, (db) => {
      const clash = db
        .select({ id: hostConnectionsTable.id })
        .from(hostConnectionsTable)
        .where(
          and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.name, input.name)),
        )
        .get();
      if (clash !== undefined) {
        throw new HostNameTakenException(input.name);
      }
      db.insert(hostConnectionsTable)
        .values({
          id: input.id,
          orgId,
          name: input.name,
          description: input.description,
          transport: input.transport.kind,
          configJson: JSON.stringify(input.transport),
          hostKeysJson: JSON.stringify(input.hostKeys),
          nodeId: input.nodeId,
          fleetJson: null,
          factsJson: null,
          statusJson: JSON.stringify(DEFAULT_STATUS),
          createdAt: input.createdAt,
          updatedAt: input.updatedAt,
        })
        .run();
      return this.readRequired(db, orgId, input.id);
    });
  }

  update(
    orgId: string,
    connectionId: string,
    patch: UpdateHostConnectionPatch,
  ): HostConnectionRecord {
    return this.withDb(orgId, (db) => {
      const existing = this.readRequired(db, orgId, connectionId);
      if (patch.name !== undefined && patch.name !== existing.name) {
        const clash = db
          .select({ id: hostConnectionsTable.id })
          .from(hostConnectionsTable)
          .where(
            and(
              eq(hostConnectionsTable.orgId, orgId),
              eq(hostConnectionsTable.name, patch.name),
              ne(hostConnectionsTable.id, connectionId),
            ),
          )
          .get();
        if (clash !== undefined) {
          throw new HostNameTakenException(patch.name);
        }
      }
      const updates: Partial<HostConnectionRow> = { updatedAt: patch.updatedAt };
      if (patch.name !== undefined) {
        updates.name = patch.name;
      }
      if (patch.description !== undefined) {
        updates.description = patch.description;
      }
      if (patch.transport !== undefined) {
        updates.transport = patch.transport.kind;
        updates.configJson = JSON.stringify(patch.transport);
      }
      db.update(hostConnectionsTable)
        .set(updates)
        .where(
          and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.id, connectionId)),
        )
        .run();
      return this.readRequired(db, orgId, connectionId);
    });
  }

  remove(orgId: string, connectionId: string): void {
    this.withDb(orgId, (db) => {
      db.delete(hostConnectionsTable)
        .where(
          and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.id, connectionId)),
        )
        .run();
      return null;
    });
  }

  setNodeId(orgId: string, connectionId: string, nodeId: string | null): void {
    this.setColumns(orgId, connectionId, { nodeId });
  }

  setStatus(orgId: string, connectionId: string, status: HostConnectionStatus): void {
    this.setColumns(orgId, connectionId, { statusJson: JSON.stringify(status) });
  }

  setFacts(orgId: string, connectionId: string, facts: HostFacts | null): void {
    this.setColumns(orgId, connectionId, {
      factsJson: facts === null ? null : JSON.stringify(facts),
    });
  }

  setFleet(orgId: string, connectionId: string, fleet: HostFleetConfig | null): void {
    this.setColumns(orgId, connectionId, {
      fleetJson: fleet === null ? null : JSON.stringify(fleet),
    });
  }

  setHostKeys(orgId: string, connectionId: string, hostKeys: HostKeyEntry[]): void {
    this.setColumns(orgId, connectionId, { hostKeysJson: JSON.stringify(hostKeys) });
  }

  private setColumns(
    orgId: string,
    connectionId: string,
    columns: Partial<HostConnectionRow>,
  ): void {
    this.withDb(orgId, (db) => {
      this.readRequired(db, orgId, connectionId);
      const updatedAt = new Date().toISOString();
      db.update(hostConnectionsTable)
        .set({ ...columns, updatedAt })
        .where(
          and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.id, connectionId)),
        )
        .run();
      return null;
    });
  }

  private readRequired(db: OrgSqliteDb, orgId: string, connectionId: string): HostConnectionRecord {
    const row = db
      .select()
      .from(hostConnectionsTable)
      .where(and(eq(hostConnectionsTable.orgId, orgId), eq(hostConnectionsTable.id, connectionId)))
      .get();
    if (row === undefined) {
      throw new HostNotFoundException(connectionId);
    }
    return this.toRecord(row);
  }

  private toRecord(row: HostConnectionRow): HostConnectionRecord {
    const transport = HostTransportSchema.safeParse(parseJson(row.configJson));
    if (!transport.success) {
      throw new HostConnectionException(
        'UNKNOWN',
        'Host connection data is unreadable. Delete and re-add this host.',
      );
    }
    const hostKeys = HostKeyEntrySchema.array().safeParse(parseJson(row.hostKeysJson));
    if (!hostKeys.success) {
      throw new HostConnectionException(
        'UNKNOWN',
        'Trusted host keys are unreadable. Delete and re-add this host.',
      );
    }
    const fleet = parseNullable(HostFleetConfigSchema, row.fleetJson);
    const facts = parseNullable(HostFactsSchema, row.factsJson);
    const status = HostConnectionStatusSchema.safeParse(parseJson(row.statusJson));
    return {
      id: row.id,
      orgId: row.orgId,
      name: row.name,
      description: row.description,
      transport: transport.data,
      hostKeys: hostKeys.data,
      nodeId: row.nodeId,
      fleet,
      facts,
      status: status.success ? status.data : DEFAULT_STATUS,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private withDb<T>(orgId: string, fn: (db: OrgSqliteDb) => T): T {
    return withOrgSqlite(this.layout, orgId, fn);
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
