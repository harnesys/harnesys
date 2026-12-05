import {
  type HostJob,
  HostJobKindSchema,
  HostJobStateSchema,
  type HostJobStep,
  HostJobStepSchema,
} from '@harnesys/contracts';
import type { Insertable } from 'kysely';
import { z } from 'zod';
import type { HostJobsTable } from '../persistence/schema/org-db.ts';

export const LOG_TAIL_MAX_BYTES = 64 * 1024;

const STEPS_SCHEMA = z.array(HostJobStepSchema);

export interface HostJobRowInput {
  readonly id: string;
  readonly orgId: string;
  readonly hostId: string;
  readonly kind: string;
  readonly steps: readonly HostJobStep[];
  readonly startedAt: string;
}

export function toHostJobRow(input: HostJobRowInput): Insertable<HostJobsTable> {
  return {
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
  };
}

export function toJob(row: HostJobsTable): HostJob {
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

export function parseSteps(raw: string): HostJobStep[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const steps = STEPS_SCHEMA.safeParse(parsed);
    return steps.success ? steps.data : [];
  } catch {
    return [];
  }
}

export function capLogTail(text: string, maxBytes: number): string {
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
