import { Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import { WorkerDescriptorSchema } from '@harnesys/sdk';
import type { z } from 'zod';
import type { FamilyModule, HandlerSpec } from '../../../../domain/addons/family-module.ts';
import { handlerSpec } from '../../../../domain/addons/family-module.ts';
import type { Disposable, OwnerKey } from '../../../../domain/addons/owner.ts';
import { ownerKeyId } from '../../../../domain/addons/owner.ts';
import { AddonCallPort } from '../../../../domain/addons/ports/addon-call.port.ts';
import type { WorkerReportInput, WorkerReportSink } from '../sinks-reference.ts';

type WorkerSchema = z.infer<typeof WorkerDescriptorSchema>;

const HANDLERS: readonly HandlerSpec[] = [handlerSpec('worker.start'), handlerSpec('worker.stop')];
const WORKER_CALL_TIMEOUT_MS = 15_000;
export const WORKER_RESTART_INITIAL_MS = 5_000;
export const WORKER_RESTART_MAX_MS = 60_000;
export const WORKER_MAX_RESTART_ATTEMPTS = 5;

export function workerRestartDelayMs(attempt: number): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(WORKER_RESTART_INITIAL_MS * 2 ** exponent, WORKER_RESTART_MAX_MS);
}

@Injectable()
export class WorkerDescriptorStore {
  private readonly entries = new Map<string, Map<string, WorkerSchema>>();

  add(owner: OwnerKey, d: WorkerSchema): void {
    const byWorker = this.entries.get(ownerKeyId(owner)) ?? new Map<string, WorkerSchema>();
    byWorker.set(d.id, d);
    this.entries.set(ownerKeyId(owner), byWorker);
  }

  removeOwner(owner: OwnerKey): void {
    this.entries.delete(ownerKeyId(owner));
  }

  find(orgId: string, addonId: string, workerId: string): WorkerSchema | undefined {
    for (const [key, byWorker] of this.entries.entries()) {
      if (!key.startsWith(`${orgId}/${addonId}@`)) {
        continue;
      }
      return byWorker.get(workerId);
    }
    return undefined;
  }

  autostartOf(orgId: string, addonId: string): WorkerSchema[] {
    const result: WorkerSchema[] = [];
    for (const [key, byWorker] of this.entries.entries()) {
      if (!key.startsWith(`${orgId}/${addonId}@`)) {
        continue;
      }
      for (const descriptor of byWorker.values()) {
        if (descriptor.autostart) {
          result.push(descriptor);
        }
      }
    }
    return result;
  }

  allOf(orgId: string, addonId: string): WorkerSchema[] {
    const result: WorkerSchema[] = [];
    for (const [key, byWorker] of this.entries.entries()) {
      if (!key.startsWith(`${orgId}/${addonId}@`)) {
        continue;
      }
      result.push(...byWorker.values());
    }
    return result;
  }
}

@Injectable()
export class WorkerReportService implements WorkerReportSink, ModuleDestroyHook {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly attempts = new Map<string, number>();
  private destroyed = false;

  constructor(
    private readonly descriptors: WorkerDescriptorStore,
    private readonly calls: AddonCallPort,
    private readonly logger: Logger,
  ) {}

  async report(input: WorkerReportInput): Promise<void> {
    if (this.destroyed) {
      return;
    }
    const timerKey = `${input.orgId}/${input.addonId}/${input.workerId}`;
    if (input.state === 'running' || input.state === 'stopped') {
      this.attempts.delete(timerKey);
      if (input.state === 'stopped') {
        const existing = this.timers.get(timerKey);
        if (existing !== undefined) {
          clearTimeout(existing);
          this.timers.delete(timerKey);
        }
      }
      return;
    }
    const descriptor = this.descriptors.find(input.orgId, input.addonId, input.workerId);
    if (descriptor === undefined || descriptor.restart !== 'on-failure') {
      return;
    }
    const attempt = (this.attempts.get(timerKey) ?? 0) + 1;
    if (attempt > WORKER_MAX_RESTART_ATTEMPTS) {
      this.logger.warn(
        {
          orgId: input.orgId,
          addonId: input.addonId,
          workerId: input.workerId,
          attempts: WORKER_MAX_RESTART_ATTEMPTS,
        },
        'worker restart limit reached; not restarting',
      );
      return;
    }
    this.attempts.set(timerKey, attempt);
    const existing = this.timers.get(timerKey);
    if (existing !== undefined) {
      clearTimeout(existing);
    }
    const delayMs = workerRestartDelayMs(attempt);
    const timer = setTimeout(() => {
      this.timers.delete(timerKey);
      if (
        this.destroyed ||
        this.descriptors.find(input.orgId, input.addonId, input.workerId) === undefined
      ) {
        return;
      }
      void this.calls
        .workerStart(
          input.orgId,
          input.addonId,
          { workerId: input.workerId },
          { timeoutMs: WORKER_CALL_TIMEOUT_MS },
        )
        .catch((error: unknown) => {
          this.logger.warn({ err: error, workerId: input.workerId }, 'worker restart failed');
        });
    }, delayMs);
    this.timers.set(timerKey, timer);
  }

  disposeOwner(owner: OwnerKey): void {
    const prefix = `${owner.orgId}/${owner.addonId}/`;
    for (const [key, timer] of this.timers.entries()) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.timers.delete(key);
      }
    }
    for (const key of this.attempts.keys()) {
      if (key.startsWith(prefix)) {
        this.attempts.delete(key);
      }
    }
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.attempts.clear();
  }
}

@Injectable()
export class WorkerFamilyModule implements FamilyModule<WorkerSchema> {
  readonly family = 'worker';
  readonly versions = [1] as const;
  readonly handlers = HANDLERS;
  readonly permissions: readonly string[] = [];

  constructor(
    private readonly store: WorkerDescriptorStore,
    private readonly reports: WorkerReportService,
    private readonly calls: AddonCallPort,
  ) {}

  schema(_v: number): z.ZodType<WorkerSchema> {
    return WorkerDescriptorSchema as z.ZodType<WorkerSchema>;
  }

  register(owner: OwnerKey, d: WorkerSchema): Disposable {
    this.store.add(owner, d);
    return {
      dispose: () => {
        for (const worker of this.store.allOf(owner.orgId, owner.addonId)) {
          void this.calls
            .workerStop(
              owner.orgId,
              owner.addonId,
              { workerId: worker.id },
              { timeoutMs: WORKER_CALL_TIMEOUT_MS },
            )
            .catch(() => undefined);
        }
        this.reports.disposeOwner(owner);
        this.store.removeOwner(owner);
      },
    };
  }

  async startAutostartWorkers(orgId: string, addonId: string): Promise<void> {
    for (const worker of this.store.autostartOf(orgId, addonId)) {
      await this.calls.workerStart(
        orgId,
        addonId,
        { workerId: worker.id },
        { timeoutMs: WORKER_CALL_TIMEOUT_MS },
      );
    }
  }

  async stopWorkers(orgId: string, addonId: string): Promise<void> {
    for (const worker of this.store.allOf(orgId, addonId)) {
      await this.calls.workerStop(
        orgId,
        addonId,
        { workerId: worker.id },
        { timeoutMs: WORKER_CALL_TIMEOUT_MS },
      );
    }
  }
}
