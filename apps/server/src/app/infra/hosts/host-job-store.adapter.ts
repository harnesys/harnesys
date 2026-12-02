import { Injectable } from '@harnesys/brix';
import {
  type HostJob,
  HostJobKindSchema,
  HostJobStateSchema,
  type HostJobStep,
  HostJobStepSchema,
} from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import { z } from 'zod';
import { HostJobNotFoundException } from '../../domain/host/host.error.ts';
import {
  type ClaimHostJobInput,
  type CreateHostJobInput,
  HOST_JOB_SEQ_START,
  type HostJobClaim,
  HostJobStorePort,
  type UpdateHostJobPatch,
} from '../../domain/host/host-job-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';
import type { HostJobsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

const LOG_TAIL_MAX_BYTES = 64 * 1024;
const STEPS_SCHEMA = z.array(HostJobStepSchema);

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

@Injectable()
export class HostJobStoreAdapter extends HostJobStorePort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  async claim(input: ClaimHostJobInput): Promise<HostJobClaim> {
    const session = await this.provider.openOrg(input.orgId);
    return this.transactions.runInTransaction(input.orgId, async () => {
      const executor = transactionExecutorOf(input.orgId) ?? session.kysely;
      const latest = await rowLocked(
        executor
          .selectFrom('host_jobs')
          .selectAll()
          .where('org_id', '=', input.orgId)
          .where('host_id', '=', input.hostId)
          .orderBy('started_at', 'desc'),
        session.dialect,
      ).executeTakeFirst();
      if (latest !== undefined && latest.state === 'running') {
        return { job: toJob(latest), active: true, resumed: false };
      }
      const resumed = await resumeFailedJob(executor, latest, input);
      if (resumed !== undefined) {
        return { job: toJob(resumed), active: false, resumed: true };
      }
      return this.insertRunningJob(executor, input);
    });
  }

  private async insertRunningJob(
    executor: OrgExecutor,
    input: ClaimHostJobInput,
  ): Promise<HostJobClaim> {
    try {
      await executor
        .insertInto('host_jobs')
        .values({
          id: input.id,
          org_id: input.orgId,
          host_id: input.hostId,
          kind: input.kind,
          state: 'running',
          steps_json: JSON.stringify(input.steps),
          log_text: '',
          seq: 0,
          error: null,
          started_at: input.startedAt,
          finished_at: null,
        })
        .execute();
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      const running = await executor
        .selectFrom('host_jobs')
        .selectAll()
        .where('org_id', '=', input.orgId)
        .where('host_id', '=', input.hostId)
        .where('state', '=', 'running')
        .executeTakeFirst();
      if (running === undefined) {
        throw error;
      }
      return { job: toJob(running), active: true, resumed: false };
    }
    return {
      job: toJob(await this.readRequiredRow(executor, input.orgId, input.id)),
      active: false,
      resumed: false,
    };
  }

  async create(orgId: string, input: CreateHostJobInput): Promise<HostJob> {
    const session = await this.provider.openOrg(orgId);
    const executor = transactionExecutorOf(orgId) ?? session.kysely;
    await executor
      .insertInto('host_jobs')
      .values({
        id: input.id,
        org_id: orgId,
        host_id: input.hostId,
        kind: input.kind,
        state: 'running',
        steps_json: JSON.stringify(input.steps),
        log_text: '',
        seq: 0,
        error: null,
        started_at: input.startedAt,
        finished_at: null,
      })
      .execute();
    return toJob(await this.readRequiredRow(executor, orgId, input.id));
  }

  async get(orgId: string, jobId: string): Promise<HostJob | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('host_jobs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', jobId)
      .executeTakeFirst();
    return row === undefined ? null : toJob(row);
  }

  async update(orgId: string, jobId: string, patch: UpdateHostJobPatch): Promise<HostJob> {
    const session = await this.provider.openOrg(orgId);
    const executor = transactionExecutorOf(orgId) ?? session.kysely;
    const updates: Partial<HostJobsTable> = {};
    if (patch.state !== undefined) {
      updates.state = patch.state;
    }
    if (patch.steps !== undefined) {
      updates.steps_json = JSON.stringify(patch.steps);
    }
    if (patch.error !== undefined) {
      updates.error = patch.error;
    }
    if (patch.startedAt !== undefined) {
      updates.started_at = patch.startedAt;
    }
    if (patch.finishedAt !== undefined) {
      updates.finished_at = patch.finishedAt;
    }
    if (Object.keys(updates).length > 0) {
      const row = await executor
        .updateTable('host_jobs')
        .set(updates)
        .where('org_id', '=', orgId)
        .where('id', '=', jobId)
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new HostJobNotFoundException(jobId);
      }
      return toJob(row);
    }
    return toJob(await this.readRequiredRow(executor, orgId, jobId));
  }

  async appendLog(orgId: string, jobId: string, chunk: string): Promise<HostJob> {
    const session = await this.provider.openOrg(orgId);
    return this.transactions.runInTransaction(orgId, async () => {
      const executor = transactionExecutorOf(orgId) ?? session.kysely;
      const current = await rowLocked(
        executor
          .selectFrom('host_jobs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', jobId),
        session.dialect,
      ).executeTakeFirst();
      if (current === undefined) {
        throw new HostJobNotFoundException(jobId);
      }
      const logText = capLogTail(current.log_text + chunk, LOG_TAIL_MAX_BYTES);
      const seq = Math.max(current.seq + 1, HOST_JOB_SEQ_START);
      const row = await executor
        .updateTable('host_jobs')
        .set({ log_text: logText, seq })
        .where('org_id', '=', orgId)
        .where('id', '=', jobId)
        .returningAll()
        .executeTakeFirst();
      if (row === undefined) {
        throw new HostJobNotFoundException(jobId);
      }
      return toJob(row);
    });
  }

  async latestForHost(orgId: string, hostId: string): Promise<HostJob | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('host_jobs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('host_id', '=', hostId)
      .orderBy('started_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : toJob(row);
  }

  async removeForHost(orgId: string, hostId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .deleteFrom('host_jobs')
      .where('org_id', '=', orgId)
      .where('host_id', '=', hostId)
      .execute();
  }

  async interruptRunning(orgId: string, error: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writer(orgId, session)
      .updateTable('host_jobs')
      .set({ state: 'failed', error, finished_at: new Date().toISOString() })
      .where('org_id', '=', orgId)
      .where('state', '=', 'running')
      .execute();
  }

  private async readRequiredRow(
    db: OrgExecutor,
    orgId: string,
    jobId: string,
  ): Promise<HostJobsTable> {
    const row = await db
      .selectFrom('host_jobs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', jobId)
      .executeTakeFirst();
    if (row === undefined) {
      throw new HostJobNotFoundException(jobId);
    }
    return row;
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writer(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
  }
}

async function resumeFailedJob(
  executor: OrgExecutor,
  latest: HostJobsTable | undefined,
  input: ClaimHostJobInput,
): Promise<HostJobsTable | undefined> {
  if (latest === undefined || latest.state !== 'failed' || latest.kind !== input.kind) {
    return undefined;
  }
  if (!parseSteps(latest.steps_json).some((step) => step.id === input.resumeStepId)) {
    return undefined;
  }
  if (!(input.resumeAllowed?.(toJob(latest)) ?? true)) {
    return undefined;
  }
  return executor
    .updateTable('host_jobs')
    .set({
      state: 'running',
      error: null,
      started_at: input.startedAt,
      finished_at: null,
    })
    .where('org_id', '=', input.orgId)
    .where('id', '=', latest.id)
    .where('state', '=', 'failed')
    .returningAll()
    .executeTakeFirst();
}

function toJob(row: HostJobsTable): HostJob {
  const kind = HostJobKindSchema.safeParse(row.kind);
  if (!kind.success) {
    throw new Error(`host job has an invalid kind: ${row.id}`);
  }
  const state = HostJobStateSchema.safeParse(row.state);
  if (!state.success) {
    throw new Error(`host job has an invalid state: ${row.id}`);
  }
  return {
    id: row.id,
    hostId: row.host_id,
    kind: kind.data,
    state: state.data,
    steps: parseSteps(row.steps_json),
    logTail: row.log_text,
    seq: row.seq,
    ...(row.error === null ? {} : { error: row.error }),
    startedAt: row.started_at,
    ...(row.finished_at === null ? {} : { finishedAt: row.finished_at }),
  };
}

function parseSteps(raw: string): HostJobStep[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const steps = STEPS_SCHEMA.safeParse(parsed);
    return steps.success ? steps.data : [];
  } catch {
    return [];
  }
}

function capLogTail(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= maxBytes) {
    return text;
  }
  const tail = buffer.subarray(buffer.length - maxBytes);
  let start = 0;
  while (start < tail.length && ((tail[start] ?? 0) & 0xc0) === 0x80) {
    start += 1;
  }
  return tail.subarray(start).toString('utf8');
}
