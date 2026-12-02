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

export interface ClaimHostJobInput {
  orgId: string;
  id: string;
  hostId: string;
  kind: HostJobKind;
  steps: HostJobStep[];
  startedAt: string;
  resumeStepId: string;
  resumeAllowed?: (job: HostJob) => boolean;
}

export interface HostJobClaim {
  job: HostJob;
  active: boolean;
  resumed: boolean;
}

export abstract class HostJobStorePort {
  abstract claim(input: ClaimHostJobInput): Promise<HostJobClaim>;
  abstract create(orgId: string, input: CreateHostJobInput): Promise<HostJob>;
  abstract get(orgId: string, jobId: string): Promise<HostJob | null>;
  abstract update(orgId: string, jobId: string, patch: UpdateHostJobPatch): Promise<HostJob>;
  abstract appendLog(orgId: string, jobId: string, chunk: string): Promise<HostJob>;
  abstract latestForHost(orgId: string, hostId: string): Promise<HostJob | null>;
  abstract removeForHost(orgId: string, hostId: string): Promise<void>;
  abstract interruptRunning(orgId: string, error: string): Promise<void>;
}
