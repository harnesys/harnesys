import type { Selectable } from 'kysely';
import type { JobStateRow } from '../../domain/addons/ports/job-state-repository.port.ts';
import type { AddonJobStateTable } from '../persistence/schema/org-db.addons.ts';
import type { OrgExecutor } from './org-executor.ts';

type JobStateRecord = Selectable<AddonJobStateTable>;

export class AddonJobStateStore {
  constructor(private readonly db: OrgExecutor) {}

  async list(orgId: string, addonId?: string): Promise<JobStateRow[]> {
    let query = this.db.selectFrom('addon_job_state').selectAll().where('org_id', '=', orgId);
    if (addonId !== undefined) {
      query = query.where('addon_id', '=', addonId);
    }
    const records = await query.orderBy('addon_id').orderBy('job_id').execute();
    return records.map(toRow);
  }

  async listAll(orgId: string): Promise<JobStateRow[]> {
    const records = await this.db
      .selectFrom('addon_job_state')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('addon_id')
      .orderBy('job_id')
      .execute();
    return records.map(toRow);
  }

  async find(orgId: string, addonId: string, jobId: string): Promise<JobStateRow | null> {
    const record = await this.db
      .selectFrom('addon_job_state')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('job_id', '=', jobId)
      .executeTakeFirst();
    return record === undefined ? null : toRow(record);
  }

  async upsert(row: JobStateRow): Promise<void> {
    await this.db
      .insertInto('addon_job_state')
      .values({
        org_id: row.orgId,
        addon_id: row.addonId,
        job_id: row.jobId,
        next_run_at: row.nextRunAt,
        last_run_at: row.lastRunAt,
        last_status: row.lastStatus,
        enabled: row.enabled ? 1 : 0,
      })
      .onConflict((oc) =>
        oc.columns(['org_id', 'addon_id', 'job_id']).doUpdateSet((eb) => ({
          next_run_at: eb.ref('excluded.next_run_at'),
        })),
      )
      .execute();
  }

  async recordRun(
    orgId: string,
    addonId: string,
    jobId: string,
    ranAt: number,
    status: string | null,
  ): Promise<void> {
    await this.db
      .updateTable('addon_job_state')
      .set({ last_run_at: ranAt, last_status: status, next_run_at: null })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('job_id', '=', jobId)
      .execute();
  }

  async setEnabled(orgId: string, addonId: string, jobId: string, enabled: boolean): Promise<void> {
    await this.db
      .updateTable('addon_job_state')
      .set({ enabled: enabled ? 1 : 0 })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('job_id', '=', jobId)
      .execute();
  }

  async setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void> {
    await this.db
      .updateTable('addon_job_state')
      .set({ next_run_at: nextRunAt })
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('job_id', '=', jobId)
      .execute();
  }

  async removeAddon(orgId: string, addonId: string): Promise<void> {
    await this.db
      .deleteFrom('addon_job_state')
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .execute();
  }
}

function toRow(record: JobStateRecord): JobStateRow {
  return {
    orgId: record.org_id,
    addonId: record.addon_id,
    jobId: record.job_id,
    nextRunAt: record.next_run_at,
    lastRunAt: record.last_run_at,
    lastStatus: record.last_status,
    enabled: record.enabled === 1,
  };
}
