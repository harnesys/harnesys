import { Injectable, Logger } from '@harnesys/brix';
import type {
  SourceAvailability,
  SourceDistribution,
  SourceVcs,
  UiVisibility,
} from '@harnesys/contracts';
import { and, eq } from 'drizzle-orm';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  type InsertSourceInput,
  type SourceRecord,
  SourceRegistryPort,
} from '../../domain/source/source-registry.port.ts';
import { sources } from '../org-sqlite/org.schema.ts';
import { withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import {
  asVisibility,
  parseAvailability,
  parseDistribution,
  parseVcs,
} from './source-row-parse.ts';

@Injectable()
export class SourceRegistryAdapter extends SourceRegistryPort {
  private readonly sourceOrgs = new Map<string, string>();
  private readonly log: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly orgs: OrgMachineStore,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('source-registry');
  }

  list(orgId: string): SourceRecord[] {
    return withOrgSqlite(this.layout, orgId, (db) =>
      db
        .select()
        .from(sources)
        .where(eq(sources.orgId, orgId))
        .all()
        .map((row) => mapSource(row, this.log)),
    );
  }

  findById(orgId: string, sourceId: string): SourceRecord | null {
    return withOrgSqlite(this.layout, orgId, (db) => {
      const row = db
        .select()
        .from(sources)
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .get();
      if (!row) {
        return null;
      }
      const source = mapSource(row, this.log);
      this.sourceOrgs.set(source.id, source.orgId);
      return source;
    });
  }

  findBySourceId(sourceId: string): SourceRecord | null {
    const cachedOrgId = this.sourceOrgs.get(sourceId);
    if (cachedOrgId) {
      const cached = this.findById(cachedOrgId, sourceId);
      if (cached) {
        return cached;
      }
      this.sourceOrgs.delete(sourceId);
    }
    for (const entry of this.orgs.list()) {
      const source = this.findById(entry.orgId, sourceId);
      if (source) {
        return source;
      }
    }
    return null;
  }

  findManagedWorkspace(orgId: string): SourceRecord | null {
    return withOrgSqlite(this.layout, orgId, (db) => {
      const rows = db
        .select()
        .from(sources)
        .where(and(eq(sources.orgId, orgId), eq(sources.managed, true)))
        .all();
      for (const row of rows) {
        const mapped = mapSource(row, this.log);
        if (mapped.distribution.kind === 'host-bound' && mapped.name === 'Workspace') {
          return mapped;
        }
      }
      return rows[0] ? mapSource(rows[0], this.log) : null;
    });
  }

  insert(input: InsertSourceInput): void {
    withOrgSqlite(this.layout, input.orgId, (db) => {
      db.insert(sources)
        .values({
          id: input.id,
          orgId: input.orgId,
          name: input.name,
          description: input.description ?? null,
          distributionJson: JSON.stringify(input.distribution),
          uiVisibility: input.uiVisibility,
          managed: input.managed,
          vcsJson: input.vcs === undefined ? null : JSON.stringify(input.vcs),
          availabilityJson: JSON.stringify(input.availability ?? { hostIds: [] }),
          createdAt: input.createdAt,
          updatedAt: input.updatedAt,
        })
        .run();
      this.sourceOrgs.set(input.id, input.orgId);
    });
  }

  updateVisibility(orgId: string, sourceId: string, uiVisibility: UiVisibility): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.update(sources)
        .set({ uiVisibility, updatedAt: new Date().toISOString() })
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
    });
  }

  updateName(orgId: string, sourceId: string, name: string): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.update(sources)
        .set({ name, updatedAt: new Date().toISOString() })
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
    });
  }

  updateDistribution(orgId: string, sourceId: string, distribution: SourceDistribution): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.update(sources)
        .set({
          distributionJson: JSON.stringify(distribution),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
    });
  }

  updateVcs(orgId: string, sourceId: string, vcs: SourceVcs | null): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.update(sources)
        .set({
          vcsJson: vcs === null ? null : JSON.stringify(vcs),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
    });
  }

  updateAvailability(orgId: string, sourceId: string, availability: SourceAvailability): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.update(sources)
        .set({
          availabilityJson: JSON.stringify(availability),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
    });
  }

  updateLspJson(orgId: string, sourceId: string, lspJson: string | null): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.update(sources)
        .set({ lspJson, updatedAt: new Date().toISOString() })
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
    });
  }

  remove(orgId: string, sourceId: string): void {
    withOrgSqlite(this.layout, orgId, (db) => {
      db.delete(sources)
        .where(and(eq(sources.orgId, orgId), eq(sources.id, sourceId)))
        .run();
      this.sourceOrgs.delete(sourceId);
    });
  }
}

interface SourceRow {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  distributionJson: string;
  uiVisibility: string;
  managed: boolean;
  lspJson: string | null;
  vcsJson: string | null;
  availabilityJson: string;
  createdAt: string;
  updatedAt: string;
}

function mapSource(row: SourceRow, logger: Logger): SourceRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name || 'Source',
    description: row.description ?? null,
    distribution: parseDistribution(row.distributionJson, logger),
    uiVisibility: asVisibility(row.uiVisibility),
    managed: Boolean(row.managed),
    vcs: parseVcs(row.vcsJson),
    availability: parseAvailability(row.availabilityJson),
    lspJson: row.lspJson ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
