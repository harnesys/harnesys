import { sql } from 'kysely';
import type {
  WorkerLeaseClaim,
  WorkerLeaseRelease,
  WorkerLeaseState,
} from '../../domain/addons/ports/worker-lease.port.ts';
import type { OrgExecutor } from './org-executor.ts';

interface LeaseRecord {
  holder_id: string;
  epoch: number;
  expires_at: string;
}

export class AddonWorkerLeaseStore {
  constructor(private readonly db: OrgExecutor) {}

  async claim(input: WorkerLeaseClaim): Promise<WorkerLeaseState> {
    const nowIso = new Date(input.nowMs).toISOString();
    const expiresAt = new Date(input.nowMs + input.ttlMs).toISOString();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const claimed = await sql<LeaseRecord>`
        insert into addon_worker_leases
          (org_id, addon_id, worker_id, holder_id, epoch, expires_at, updated_at)
        values
          (${input.orgId}, ${input.addonId}, ${input.workerId}, ${input.holderId}, 1, ${expiresAt}, ${nowIso})
        on conflict (org_id, addon_id, worker_id) do update set
          holder_id = excluded.holder_id,
          epoch = addon_worker_leases.epoch + 1,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at
        where addon_worker_leases.holder_id = excluded.holder_id
           or addon_worker_leases.expires_at <= excluded.updated_at
        returning holder_id, epoch, expires_at
      `.execute(this.db);
      const row = claimed.rows[0];
      if (row !== undefined) {
        return { held: true, epoch: row.epoch, expiresAt: row.expires_at };
      }
      const existing = await this.find(input.orgId, input.addonId, input.workerId);
      if (existing !== null) {
        return { held: false, epoch: existing.epoch, expiresAt: existing.expires_at };
      }
    }
    throw new Error(
      `worker lease ${input.orgId}/${input.addonId}/${input.workerId} is neither claimed nor present`,
    );
  }

  async release(input: WorkerLeaseRelease): Promise<boolean> {
    const released = await sql<{ holder_id: string }>`
      delete from addon_worker_leases
      where org_id = ${input.orgId}
        and addon_id = ${input.addonId}
        and worker_id = ${input.workerId}
        and holder_id = ${input.holderId}
      returning holder_id
    `.execute(this.db);
    return released.rows.length > 0;
  }

  private async find(
    orgId: string,
    addonId: string,
    workerId: string,
  ): Promise<LeaseRecord | null> {
    const row = await this.db
      .selectFrom('addon_worker_leases')
      .select(['holder_id', 'epoch', 'expires_at'])
      .where('org_id', '=', orgId)
      .where('addon_id', '=', addonId)
      .where('worker_id', '=', workerId)
      .executeTakeFirst();
    return row === undefined ? null : row;
  }
}
