import { Injectable } from '@harnesys/brix';
import {
  type HostJob,
  HostJobKindSchema,
  HostJobStateSchema,
  type HostJobStep,
  HostJobStepSchema,
} from '@harnesys/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { HostJobNotFoundException } from '../../domain/host/host.error.ts';
import {
  type CreateHostJobInput,
  HOST_JOB_SEQ_START,
  HostJobStorePort,
  type UpdateHostJobPatch,
} from '../../domain/host/host-job-store.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type OrgSqliteDb, withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { type HostJobRow, hostJobsTable } from '../org-sqlite/schema/hosts.ts';

const LOG_TAIL_MAX_BYTES = 64 * 1024;
const STEPS_SCHEMA = z.array(HostJobStepSchema);

@Injectable()
export class HostJobStoreAdapter extends HostJobStorePort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  create(orgId: string, input: CreateHostJobInput): HostJob {
    return this.withDb(orgId, (db) => {
      db.insert(hostJobsTable)
        .values({
          id: input.id,
          orgId,
          hostId: input.hostId,
          kind: input.kind,
          state: 'running',
          stepsJson: JSON.stringify(input.steps),
          logText: '',
          seq: 0,
          error: null,
          startedAt: input.startedAt,
          finishedAt: null,
        })
        .run();
      return this.readRequired(db, orgId, input.id);
    });
  }

  get(orgId: string, jobId: string): HostJob | null {
    return this.withDb(orgId, (db) => {
      const row = this.findRow(db, orgId, jobId);
      return row === undefined ? null : toJob(row);
    });
  }

  update(orgId: string, jobId: string, patch: UpdateHostJobPatch): HostJob {
    return this.withDb(orgId, (db) => {
      this.readRequired(db, orgId, jobId);
      const updates: Partial<HostJobRow> = {};
      if (patch.state !== undefined) {
        updates.state = patch.state;
      }
      if (patch.steps !== undefined) {
        updates.stepsJson = JSON.stringify(patch.steps);
      }
      if (patch.error !== undefined) {
        updates.error = patch.error;
      }
      if (patch.startedAt !== undefined) {
        updates.startedAt = patch.startedAt;
      }
      if (patch.finishedAt !== undefined) {
        updates.finishedAt = patch.finishedAt;
      }
      if (Object.keys(updates).length > 0) {
        db.update(hostJobsTable)
          .set(updates)
          .where(and(eq(hostJobsTable.orgId, orgId), eq(hostJobsTable.id, jobId)))
          .run();
      }
      return this.readRequired(db, orgId, jobId);
    });
  }

  appendLog(orgId: string, jobId: string, chunk: string): HostJob {
    return this.withDb(orgId, (db) => {
      const row = this.readRequiredRow(db, orgId, jobId);
      const logText = capLogTail(row.logText + chunk, LOG_TAIL_MAX_BYTES);
      const seq = Math.max(row.seq + 1, HOST_JOB_SEQ_START);
      db.update(hostJobsTable)
        .set({ logText, seq })
        .where(and(eq(hostJobsTable.orgId, orgId), eq(hostJobsTable.id, jobId)))
        .run();
      return this.readRequired(db, orgId, jobId);
    });
  }

  latestForHost(orgId: string, hostId: string): HostJob | null {
    return this.withDb(orgId, (db) => {
      const row = db
        .select()
        .from(hostJobsTable)
        .where(and(eq(hostJobsTable.orgId, orgId), eq(hostJobsTable.hostId, hostId)))
        .orderBy(desc(hostJobsTable.startedAt))
        .limit(1)
        .get();
      return row === undefined ? null : toJob(row);
    });
  }

  removeForHost(orgId: string, hostId: string): void {
    this.withDb(orgId, (db) => {
      db.delete(hostJobsTable)
        .where(and(eq(hostJobsTable.orgId, orgId), eq(hostJobsTable.hostId, hostId)))
        .run();
      return null;
    });
  }

  interruptRunning(orgId: string, error: string): void {
    this.withDb(orgId, (db) => {
      db.update(hostJobsTable)
        .set({ state: 'failed', error, finishedAt: new Date().toISOString() })
        .where(and(eq(hostJobsTable.orgId, orgId), eq(hostJobsTable.state, 'running')))
        .run();
      return null;
    });
  }

  private findRow(db: OrgSqliteDb, orgId: string, jobId: string): HostJobRow | undefined {
    return db
      .select()
      .from(hostJobsTable)
      .where(and(eq(hostJobsTable.orgId, orgId), eq(hostJobsTable.id, jobId)))
      .get();
  }

  private readRequiredRow(db: OrgSqliteDb, orgId: string, jobId: string): HostJobRow {
    const row = this.findRow(db, orgId, jobId);
    if (row === undefined) {
      throw new HostJobNotFoundException(jobId);
    }
    return row;
  }

  private readRequired(db: OrgSqliteDb, orgId: string, jobId: string): HostJob {
    return toJob(this.readRequiredRow(db, orgId, jobId));
  }

  private withDb<T>(orgId: string, fn: (db: OrgSqliteDb) => T): T {
    return withOrgSqlite(this.layout, orgId, fn);
  }
}

function toJob(row: HostJobRow): HostJob {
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
    hostId: row.hostId,
    kind: kind.data,
    state: state.data,
    steps: parseSteps(row.stepsJson),
    logTail: row.logText,
    seq: row.seq,
    ...(row.error === null ? {} : { error: row.error }),
    startedAt: row.startedAt,
    ...(row.finishedAt === null ? {} : { finishedAt: row.finishedAt }),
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
