import { randomUUID } from 'node:crypto';
import { DomainException, ForbiddenException, Injectable } from '@harnesys/brix';
import type { HostJob, HostJobKind, HostJobStep, HostJobStepState } from '@harnesys/contracts';
import { HostJobNotFoundException } from '../../domain/host/host.error.ts';
import type { HostConnectionRecord } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
import type { ProvisionWizardChoices } from '../../domain/host/provision-plan.ts';
import { sanitizeSshText } from '../../domain/host/ssh-error.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';

export const HOST_JOB_ERROR_LIMIT = 500;
export const HOST_JOB_LOG_BATCH_LIMIT = 16 * 1024;

export class HostJobActiveException extends DomainException {
  constructor(hostId: string, jobId: string) {
    super('HOST_JOB_ACTIVE', `A host job is already running for ${hostId}`, { hostId, jobId }, 409);
  }
}

export class HostNotFleetNodeException extends DomainException {
  constructor(hostId: string) {
    super('HOST_NOT_FLEET_NODE', `Host ${hostId} is not a fleet node`, { hostId }, 409);
  }
}

export interface HostJobRunControl {
  readonly orgId: string;
  readonly hostId: string;
  readonly jobId: string;
  steps(): HostJobStep[];
  setStep(id: string, state: HostJobStepState, detail?: string): void;
  replaceSteps(steps: HostJobStep[]): void;
  log(text: string): void;
}

export interface ProvisionEngineInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  jobId: string;
  connection: HostConnectionRecord;
  choices: ProvisionWizardChoices;
  control: HostJobRunControl;
}

export interface FleetJobEngineInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  jobId: string;
  connection: HostConnectionRecord;
  control: HostJobRunControl;
}

export interface UninstallEngineInput extends FleetJobEngineInput {
  removeData: boolean;
}

export abstract class HostProvisionEnginePort {
  abstract runProvision(input: ProvisionEngineInput): Promise<void>;
  abstract runUpdate(input: FleetJobEngineInput): Promise<void>;
  abstract runRestart(input: FleetJobEngineInput): Promise<void>;
  abstract runUninstall(input: UninstallEngineInput): Promise<void>;
}

export interface InstallerCommandInput {
  env: Record<string, string>;
  flags: readonly string[];
}

export interface InstallerCommand {
  argv: readonly string[];
  stdin: string;
}

export abstract class HostProvisionInstallerPort {
  abstract installer(input: InstallerCommandInput): InstallerCommand;
}

export interface StartHostJobInput {
  orgId: string;
  hostId: string;
  kind: HostJobKind;
  steps: HostJobStep[];
  resumeStepId: string;
  resumeAllowed?(job: HostJob): boolean;
  execute(control: HostJobRunControl): Promise<void>;
  onSettled?(job: HostJob): void;
}

export interface GetHostJobInput {
  principal: Principal;
  orgId: string;
  hostId: string;
  jobId: string;
  since?: number;
}

interface LogBatch {
  seq: number;
  text: string;
}

const LOG_BATCH_HISTORY = 200;

@Injectable()
export class HostJobRunner {
  private readonly batches = new Map<string, LogBatch[]>();

  constructor(
    private readonly jobs: HostJobStorePort,
    private readonly events: HostEventsPort,
  ) {}

  start(input: StartHostJobInput): HostJob {
    const latest = this.jobs.latestForHost(input.orgId, input.hostId);
    if (latest?.state === 'running') {
      throw new HostJobActiveException(input.hostId, latest.id);
    }
    const resume =
      latest !== null &&
      latest.state === 'failed' &&
      latest.kind === input.kind &&
      latest.steps.some((step) => step.id === input.resumeStepId) &&
      (input.resumeAllowed?.(latest) ?? true);
    const job = resume
      ? this.jobs.update(input.orgId, latest.id, {
          state: 'running',
          error: null,
          startedAt: new Date().toISOString(),
          finishedAt: null,
        })
      : this.jobs.create(input.orgId, {
          id: randomUUID(),
          hostId: input.hostId,
          kind: input.kind,
          steps: input.steps,
          startedAt: new Date().toISOString(),
        });
    this.events.emitJobChanged(input.orgId, input.hostId, job.id, job.seq);
    const control = new JobControl(
      this.jobs,
      this.events,
      input.orgId,
      input.hostId,
      job.id,
      job.steps,
      (seq, text) => this.recordBatch(job.id, seq, text),
    );
    void this.run(input, control);
    return job;
  }

  getJob(input: GetHostJobInput): HostJob {
    if (!authorize(input.principal, 'fleet.read', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.read capability is required');
    }
    const job = this.jobs.get(input.orgId, input.jobId);
    if (job === null || job.hostId !== input.hostId) {
      throw new HostJobNotFoundException(input.jobId);
    }
    if (input.since === undefined) {
      return job;
    }
    return { ...job, logTail: this.logSince(job, input.since) };
  }

  private async run(input: StartHostJobInput, control: JobControl): Promise<void> {
    try {
      await input.execute(control);
      const job = this.jobs.update(input.orgId, control.jobId, {
        state: 'succeeded',
        finishedAt: new Date().toISOString(),
        error: null,
      });
      this.events.emitJobChanged(input.orgId, input.hostId, job.id, job.seq);
      this.settle(input, job);
    } catch (error) {
      const message = sanitizeSshText(errorMessage(error)).slice(0, HOST_JOB_ERROR_LIMIT);
      control.log(`Job failed: ${message}`);
      const job = this.jobs.update(input.orgId, control.jobId, {
        state: 'failed',
        steps: control.failRunning(),
        error: message,
        finishedAt: new Date().toISOString(),
      });
      this.events.emitJobChanged(input.orgId, input.hostId, job.id, job.seq);
      this.settle(input, job);
    }
  }

  private settle(input: StartHostJobInput, job: HostJob): void {
    this.batches.delete(job.id);
    try {
      input.onSettled?.(job);
    } catch {}
  }

  private recordBatch(jobId: string, seq: number, text: string): void {
    const batches = this.batches.get(jobId) ?? [];
    batches.push({ seq, text });
    if (batches.length > LOG_BATCH_HISTORY) {
      batches.splice(0, batches.length - LOG_BATCH_HISTORY);
    }
    this.batches.set(jobId, batches);
  }

  private logSince(job: HostJob, since: number): string {
    if (since >= job.seq) {
      return '';
    }
    const batches = this.batches.get(job.id);
    if (batches === undefined) {
      return job.logTail;
    }
    const recent = batches.filter((batch) => batch.seq > since);
    if (recent.length === 0 || recent[0]?.seq !== since + 1) {
      return job.logTail;
    }
    return recent.map((batch) => batch.text).join('');
  }
}

class JobControl implements HostJobRunControl {
  private stepsValue: HostJobStep[];

  constructor(
    private readonly jobs: HostJobStorePort,
    private readonly events: HostEventsPort,
    readonly orgId: string,
    readonly hostId: string,
    readonly jobId: string,
    steps: HostJobStep[],
    private readonly record: (seq: number, text: string) => void,
  ) {
    this.stepsValue = steps;
  }

  steps(): HostJobStep[] {
    return [...this.stepsValue];
  }

  setStep(id: string, state: HostJobStepState, detail?: string): void {
    const next = this.stepsValue.map((step) =>
      step.id === id
        ? {
            ...step,
            state,
            ...(detail === undefined ? {} : { detail }),
          }
        : step,
    );
    this.replaceSteps(next);
  }

  replaceSteps(steps: HostJobStep[]): void {
    this.stepsValue = steps;
    const job = this.jobs.update(this.orgId, this.jobId, { steps });
    this.events.emitJobChanged(this.orgId, this.hostId, job.id, job.seq);
  }

  log(text: string): void {
    const chunk = normalizeLogChunk(text);
    if (chunk === '') {
      return;
    }
    const job = this.jobs.appendLog(this.orgId, this.jobId, chunk);
    this.record(job.seq, chunk);
    this.events.emitJobChanged(this.orgId, this.hostId, job.id, job.seq);
  }

  failRunning(): HostJobStep[] {
    return this.stepsValue.map((step) =>
      step.state === 'running' ? { ...step, state: 'failed' } : step,
    );
  }
}

function normalizeLogChunk(text: string): string {
  const normalized = text.endsWith('\n') ? text : `${text}\n`;
  if (normalized.length <= HOST_JOB_LOG_BATCH_LIMIT) {
    return normalized;
  }
  return normalized.slice(-HOST_JOB_LOG_BATCH_LIMIT);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message;
  }
  return 'The host job failed.';
}
