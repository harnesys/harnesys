import {
  JobStateRepositoryPort,
  type JobStateRow,
} from '../../domain/addons/ports/job-state-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';

export class FakeTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

export class InMemoryJobs extends JobStateRepositoryPort {
  rows = new Map<string, JobStateRow>();
  runs: Array<{ key: string; ranAt: number; status: string | null }> = [];
  async list(orgId: string, addonId?: string): Promise<JobStateRow[]> {
    return [...this.rows.values()].filter(
      (row) => row.orgId === orgId && (addonId === undefined || row.addonId === addonId),
    );
  }
  async listAll(): Promise<JobStateRow[]> {
    return [...this.rows.values()];
  }
  async find(orgId: string, addonId: string, jobId: string): Promise<JobStateRow | null> {
    return this.rows.get(`${orgId}/${addonId}/${jobId}`) ?? null;
  }
  async upsert(row: JobStateRow): Promise<void> {
    this.rows.set(`${row.orgId}/${row.addonId}/${row.jobId}`, { ...row });
  }
  async recordRun(
    orgId: string,
    addonId: string,
    jobId: string,
    ranAt: number,
    status: string | null,
  ): Promise<void> {
    this.runs.push({ key: `${orgId}/${addonId}/${jobId}`, ranAt, status });
    const row = this.rows.get(`${orgId}/${addonId}/${jobId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}/${jobId}`, {
        ...row,
        lastRunAt: ranAt,
        lastStatus: status,
      });
    }
  }
  async setEnabled(orgId: string, addonId: string, jobId: string, enabled: boolean): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}/${jobId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}/${jobId}`, { ...row, enabled });
    }
  }
  async setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}/${jobId}`);
    if (row) {
      this.rows.set(`${orgId}/${addonId}/${jobId}`, { ...row, nextRunAt });
    }
  }
  async removeAddon(orgId: string, addonId: string): Promise<void> {
    for (const [key, row] of [...this.rows]) {
      if (row.orgId === orgId && row.addonId === addonId) {
        this.rows.delete(key);
      }
    }
  }
}
