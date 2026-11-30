import type { HostJob, HostJobKind, HostJobState, HostJobStep } from '@harnesys/contracts';

export const HOST_JOB_SEQ_START = 1;

export interface CreateHostJobInput {
  id: string;
  hostId: string;
  kind: HostJobKind;
  steps: HostJobStep[];
  startedAt: string;
}

export interface UpdateHostJobPatch {
  state?: HostJobState;
  steps?: HostJobStep[];
  error?: string | null;
  startedAt?: string;
  finishedAt?: string | null;
}

export abstract class HostJobStorePort {
  abstract create(orgId: string, input: CreateHostJobInput): HostJob;
  abstract get(orgId: string, jobId: string): HostJob | null;
  abstract update(orgId: string, jobId: string, patch: UpdateHostJobPatch): HostJob;
  abstract appendLog(orgId: string, jobId: string, chunk: string): HostJob;
  abstract latestForHost(orgId: string, hostId: string): HostJob | null;
  abstract removeForHost(orgId: string, hostId: string): void;
  abstract interruptRunning(orgId: string, error: string): void;
}
