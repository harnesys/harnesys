import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { JobStateRow } from '../../domain/addons/ports/job-state-repository.port.ts';
import { JobStateRepositoryPort } from '../../domain/addons/ports/job-state-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonJobStateStore } from './addon-job-state.store.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';

@Injectable()
export class AddonJobStateRepositoryAdapter extends JobStateRepositoryPort {
  private readonly log: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgs: OrgMachineStore,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('addon-job-state');
  }

  override async list(orgId: string, addonId?: string): Promise<JobStateRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonJobStateStore(readExecutorFor(orgId, session)).list(orgId, addonId);
  }

  override async listAll(): Promise<JobStateRow[]> {
    const rows: JobStateRow[] = [];
    for (const org of this.orgs.list()) {
      try {
        const session = await this.provider.openOrg(org.orgId);
        rows.push(
          ...(await new AddonJobStateStore(readExecutorFor(org.orgId, session)).listAll(org.orgId)),
        );
      } catch (error) {
        this.log.warn({ orgId: org.orgId, error }, 'addon job org skipped; org open failed');
      }
    }
    return rows;
  }

  override async find(orgId: string, addonId: string, jobId: string): Promise<JobStateRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonJobStateStore(readExecutorFor(orgId, session)).find(orgId, addonId, jobId);
  }

  override async upsert(row: JobStateRow): Promise<void> {
    await orgTransactions().runInTransaction(
      row.orgId,
      async () => {
        await this.provider.openOrg(row.orgId);
        await new AddonJobStateStore(writeExecutorFor(row.orgId)).upsert(row);
      },
      'addon job upsert',
    );
  }

  override async recordRun(
    orgId: string,
    addonId: string,
    jobId: string,
    ranAt: number,
    status: string | null,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonJobStateStore(writeExecutorFor(orgId)).recordRun(
          orgId,
          addonId,
          jobId,
          ranAt,
          status,
        );
      },
      'addon job record run',
    );
  }

  override async setEnabled(
    orgId: string,
    addonId: string,
    jobId: string,
    enabled: boolean,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonJobStateStore(writeExecutorFor(orgId)).setEnabled(
          orgId,
          addonId,
          jobId,
          enabled,
        );
      },
      'addon job set enabled',
    );
  }

  override async setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonJobStateStore(writeExecutorFor(orgId)).setNextRunAt(
          orgId,
          addonId,
          jobId,
          nextRunAt,
        );
      },
      'addon job set next run',
    );
  }

  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonJobStateStore(writeExecutorFor(orgId)).removeAddon(orgId, addonId);
      },
      'addon job remove addon',
    );
  }
}
