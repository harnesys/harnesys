import { Injectable, Logger } from '@harnesys/brix';
import type {
  SourceAvailability,
  SourceDistribution,
  SourceVcs,
  UiVisibility,
} from '@harnesys/contracts';
import { type Kysely, type Transaction } from 'kysely';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { SourceAlreadyExistsException } from '../../domain/source/source.error.ts';
import {
  type InsertSourceInput,
  type SourceRecord,
  SourceRegistryPort,
} from '../../domain/source/source-registry.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import {
  asVisibility,
  parseAvailability,
  parseDistribution,
  parseVcs,
} from './source-row-parse.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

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

  async findManagedWorkspace(orgId: string): Promise<SourceRecord | null> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('sources')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('managed', '=', 1)
      .execute();
    for (const row of rows) {
      const mapped = this.mapSource(row);
      if (mapped.distribution.kind === 'host-bound' && mapped.name === 'Workspace') {
        return mapped;
      }
    }
    return rows[0] ? this.mapSource(rows[0]) : null;
  }

  async insert(input: InsertSourceInput): Promise<void> {
    const session = await this.provider.openOrg(input.orgId);
    try {
      await this.writer(input.orgId, session)
        .insertInto('sources')
        .values({
          id: input.id,
          org_id: input.orgId,
          name: input.name,
          description: input.description ?? null,
          distribution_json: JSON.stringify(input.distribution),
          ui_visibility: input.uiVisibility,
          managed: input.managed ? 1 : 0,
          vcs_json: input.vcs === undefined ? null : JSON.stringify(input.vcs),
          availability_json: JSON.stringify(input.availability ?? { hostIds: [] }),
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
    this.sourceOrgs.set(input.id, input.orgId);
  }

  async updateVisibility(
    orgId: string,
    sourceId: string,
    uiVisibility: UiVisibility,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('sources')
      .set({ ui_visibility: uiVisibility, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
  }

  async updateName(orgId: string, sourceId: string, name: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('sources')
      .set({ name, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
  }

  async updateDistribution(
    orgId: string,
    sourceId: string,
    distribution: SourceDistribution,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('sources')
      .set({
        distribution_json: JSON.stringify(distribution),
        updated_at: new Date().toISOString(),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
  }

  async updateVcs(orgId: string, sourceId: string, vcs: SourceVcs | null): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('sources')
      .set({
        vcs_json: vcs === null ? null : JSON.stringify(vcs),
        updated_at: new Date().toISOString(),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
  }

  async updateAvailability(
    orgId: string,
    sourceId: string,
    availability: SourceAvailability,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('sources')
      .set({
        availability_json: JSON.stringify(availability),
        updated_at: new Date().toISOString(),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
  }

  async updateLspJson(orgId: string, sourceId: string, lspJson: string | null): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('sources')
      .set({ lsp_json: lspJson, updated_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
  }

  async remove(orgId: string, sourceId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .deleteFrom('sources')
      .where('org_id', '=', orgId)
      .where('id', '=', sourceId)
      .execute();
    this.sourceOrgs.delete(sourceId);
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writer(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }

  private mapSource(row: {
    id: string;
    org_id: string;
    name: string;
    description: string | null;
    distribution_json: string;
    ui_visibility: string;
    managed: number;
    lsp_json: string | null;
    vcs_json: string | null;
    availability_json: string;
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
      managed: Boolean(row.managed),
      vcs: parseVcs(row.vcs_json),
      availability: parseAvailability(row.availability_json),
      lspJson: row.lsp_json ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
