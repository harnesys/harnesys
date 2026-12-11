import { Injectable, Logger } from '@harnesys/brix';
import type {
  SourceAvailability,
  SourceDistribution,
  SourceVcs,
  UiVisibility,
} from '@harnesys/contracts';
import { type Kysely, type Transaction, type UpdateObject } from 'kysely';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { SourceAlreadyExistsException } from '../../domain/source/source.error.ts';
import {
  type InsertSourceInput,
  type SourceRecord,
  SourceRegistryPort,
} from '../../domain/source/source-registry.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  asVisibility,
  parseAvailability,
  parseDistribution,
  parseVcs,
} from './source-row-parse.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type SourceUpdate = UpdateObject<OrgDB, 'sources'>;

@Injectable()
export class SourceRegistryAdapter extends SourceRegistryPort {
  private readonly sourceOrgs = new Map<string, string>();
  private readonly log: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgs: OrgMachineStore,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('source-registry');
  }

  async list(orgId: string): Promise<SourceRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('sources')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map((row) => this.mapSource(row));
  }

  async findById(orgId: string, sourceId: string): Promise<SourceRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('sources')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    const source = this.mapSource(row);
    this.sourceOrgs.set(source.id, source.orgId);
    return source;
  }

  async findBySourceId(sourceId: string): Promise<SourceRecord | null> {
    const cachedOrgId = this.sourceOrgs.get(sourceId);
    if (cachedOrgId) {
      const cached = await this.findById(cachedOrgId, sourceId);
      if (cached) {
        return cached;
      }
      this.sourceOrgs.delete(sourceId);
    }
    for (const entry of this.orgs.list()) {
      const source = await this.findById(entry.orgId, sourceId);
      if (source) {
        return source;
      }
    }
    return null;
  }

  async findDefaultSource(orgId: string): Promise<SourceRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('sources')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('is_default', '=', 1)
      .executeTakeFirst();
    return row === undefined ? null : this.mapSource(row);
  }

  async insert(input: InsertSourceInput): Promise<void> {
    await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        try {
          await writeExecutorFor(input.orgId)
            .insertInto('sources')
            .values({
              id: input.id,
              org_id: input.orgId,
              name: input.name,
              description: input.description ?? null,
              distribution_json: JSON.stringify(input.distribution),
              ui_visibility: input.uiVisibility,
              is_default: input.isDefault ? 1 : 0,
              vcs_json: input.vcs === undefined ? null : JSON.stringify(input.vcs),
              availability_json: JSON.stringify(input.availability ?? { hostIds: [] }),
              fingerprint_json: input.fingerprintJson ?? null,
              created_at: input.createdAt,
              updated_at: input.updatedAt,
            })
            .execute();
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new SourceAlreadyExistsException(`Source already exists: ${input.id}`);
          }
          throw error;
        }
      },
      'source insert',
    );
    this.sourceOrgs.set(input.id, input.orgId);
  }

  async updateVisibility(
    orgId: string,
    sourceId: string,
    uiVisibility: UiVisibility,
  ): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source visibility update', {
      ui_visibility: uiVisibility,
    });
  }

  async updateName(orgId: string, sourceId: string, name: string): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source name update', { name });
  }

  async setDefaultSource(orgId: string, sourceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('sources')
          .set({ is_default: 0 })
          .where('org_id', '=', orgId)
          .where('id', '!=', sourceId)
          .execute();
        await writeExecutorFor(orgId)
          .updateTable('sources')
          .set({ is_default: 1 })
          .where('org_id', '=', orgId)
          .where('id', '=', sourceId)
          .execute();
      },
      'source default update',
    );
  }

  async updateDistribution(
    orgId: string,
    sourceId: string,
    distribution: SourceDistribution,
  ): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source distribution update', {
      distribution_json: JSON.stringify(distribution),
    });
  }

  async updateVcs(orgId: string, sourceId: string, vcs: SourceVcs | null): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source vcs update', {
      vcs_json: vcs === null ? null : JSON.stringify(vcs),
    });
  }

  async updateAvailability(
    orgId: string,
    sourceId: string,
    availability: SourceAvailability,
  ): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source availability update', {
      availability_json: JSON.stringify(availability),
    });
  }

  async updateLspJson(orgId: string, sourceId: string, lspJson: string | null): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source lsp update', { lsp_json: lspJson });
  }

  async updateFingerprint(
    orgId: string,
    sourceId: string,
    fingerprintJson: string | null,
  ): Promise<void> {
    await this.updateColumns(orgId, sourceId, 'source fingerprint update', {
      fingerprint_json: fingerprintJson,
    });
  }

  async remove(orgId: string, sourceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('sources')
          .where('org_id', '=', orgId)
          .where('id', '=', sourceId)
          .execute();
      },
      'source remove',
    );
    this.sourceOrgs.delete(sourceId);
  }

  private async updateColumns(
    orgId: string,
    sourceId: string,
    label: string,
    columns: SourceUpdate,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('sources')
          .set({ ...columns, updated_at: new Date().toISOString() })
          .where('org_id', '=', orgId)
          .where('id', '=', sourceId)
          .execute();
      },
      label,
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private mapSource(row: {
    id: string;
    org_id: string;
    name: string;
    description: string | null;
    distribution_json: string;
    ui_visibility: string;
    is_default: number;
    lsp_json: string | null;
    vcs_json: string | null;
    availability_json: string;
    fingerprint_json: string | null;
    created_at: string;
    updated_at: string;
  }): SourceRecord {
    return {
      id: row.id,
      orgId: row.org_id,
      name: row.name || 'Source',
      description: row.description ?? null,
      distribution: parseDistribution(row.distribution_json, this.log),
      uiVisibility: asVisibility(row.ui_visibility),
      isDefault: Boolean(row.is_default),
      vcs: parseVcs(row.vcs_json),
      availability: parseAvailability(row.availability_json),
      lspJson: row.lsp_json ?? null,
      fingerprintJson: row.fingerprint_json ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
